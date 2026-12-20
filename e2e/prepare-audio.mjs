// Builds aligned e2e microphone WAVs from the committed mono 16-bit 48 kHz fixtures.
// The fake microphone starts playing when getUserMedia opens the stream; each clip is
// shifted by leading digital silence so its fitted note grid starts near the app's
// exercise start (RUN_LEAD_SEC + 4-beat count-in at 100 BPM after Start is clicked).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.join(rootDir, 'data/recordings');
const outputDir = path.join(rootDir, 'e2e/.generated');

const SAMPLE_RATE = 48000;
const BYTES_PER_SAMPLE = 2;
// Mirrors src/App.tsx RUN_LEAD_SEC and 4 count-in beats at 100 BPM.
const EXERCISE_START_AFTER_START_SEC = 0.06 + 4 * 0.6;
// Extra delay from getUserMedia (fake playback starts) to the app's origin clock on a
// cold start; measured near zero in e2e runs, so keep the nominal alignment.
const COLD_START_LATENCY_SEC = 0.0;

// Anchor times are the fitted 100 BPM grid starts from the pYIN spike (README), not the
// first note times, so the recordings' natural timing residuals stay centred. The
// mismatched clip has no grid fit; anchor on its first note only to exercise extras.
const CLIPS = {
  c_major_tongued: { anchorSec: 0.893 },
  c_major_slurred: { anchorSec: 1.239 },
  c_major_missing_notes: { anchorSec: 1.251 },
  mismatched_rhythm: { anchorSec: 1.226 },
};

const ascii = (bytes, offset) => String.fromCharCode(...bytes.subarray(offset, offset + 4));

const parseWav = (bytes) => {
  if (ascii(bytes, 0) !== 'RIFF' || ascii(bytes, 8) !== 'WAVE') {
    throw new Error('Expected a RIFF/WAVE fixture.');
  }
  let fmt = null;
  let data = null;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const id = ascii(bytes, offset);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > bytes.length) throw new Error(`Truncated ${id.trim()} chunk.`);
    if (id === 'fmt ') {
      fmt = {
        format: bytes.readUInt16LE(start),
        channels: bytes.readUInt16LE(start + 2),
        sampleRate: bytes.readUInt32LE(start + 4),
        bits: bytes.readUInt16LE(start + 14),
      };
    } else if (id === 'data' && data === null) {
      data = bytes.subarray(start, start + size);
    }
    offset = start + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('Missing fmt or data chunk.');
  if (
    fmt.format !== 1 ||
    fmt.channels !== 1 ||
    fmt.bits !== 16 ||
    fmt.sampleRate !== SAMPLE_RATE ||
    data.length % BYTES_PER_SAMPLE !== 0
  ) {
    throw new Error('Expected mono 16-bit 48 kHz PCM WAV.');
  }
  return data;
};

const encodeWav = (pcm) => {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * BYTES_PER_SAMPLE, 28);
  header.writeUInt16LE(BYTES_PER_SAMPLE, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
};

mkdirSync(outputDir, { recursive: true });
for (const [name, { anchorSec }] of Object.entries(CLIPS)) {
  const source = readFileSync(path.join(sourceDir, `${name}.wav`));
  const pcm = parseWav(source);
  const silentSamples = Math.max(
    0,
    Math.round((EXERCISE_START_AFTER_START_SEC + COLD_START_LATENCY_SEC - anchorSec) * SAMPLE_RATE),
  );
  const alignedPcm = Buffer.concat([Buffer.alloc(silentSamples * BYTES_PER_SAMPLE), pcm]);
  const outputPath = path.join(outputDir, `${name}-aligned.wav`);
  writeFileSync(outputPath, encodeWav(alignedPcm));
  const durationSec = silentSamples / SAMPLE_RATE + pcm.length / BYTES_PER_SAMPLE / SAMPLE_RATE;
  console.log(
    `${path.relative(rootDir, outputPath)}: +${(silentSamples / SAMPLE_RATE).toFixed(3)} s silence, ${durationSec.toFixed(2)} s`,
  );
}
