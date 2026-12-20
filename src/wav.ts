export interface DecodedWav {
  sampleRate: number;
  samples: Float32Array;
}

const WAV_FORMAT_PCM = 1;
const WAV_HEADER_BYTES = 12;
const WAV_CHUNK_HEADER_BYTES = 8;

const ascii = (bytes: Uint8Array, offset: number): string => {
  let text = '';
  for (let i = 0; i < 4; i++) text += String.fromCharCode(bytes[offset + i]);
  return text;
};

const uint16 = (bytes: Uint8Array, offset: number): number =>
  bytes[offset] | (bytes[offset + 1] << 8);

const uint32 = (bytes: Uint8Array, offset: number): number =>
  (bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)) >>>
  0;

interface FmtChunk {
  audioFormat: number;
  channels: number;
  sampleRate: number;
  bitsPerSample: number;
}

// Minimal parser for the mono 16-bit PCM RIFF/WAVE fixtures; rejects other encodings.
export function decodeWav(bytes: Uint8Array): DecodedWav {
  if (bytes.length < WAV_HEADER_BYTES) throw new Error('Invalid WAV: header is too short.');
  if (ascii(bytes, 0) !== 'RIFF' || ascii(bytes, 8) !== 'WAVE') {
    throw new Error('Invalid WAV: expected RIFF/WAVE header.');
  }

  let fmt: FmtChunk | null = null;
  let dataOffset: number | null = null;
  let dataSize = 0;
  let offset = WAV_HEADER_BYTES;

  while (offset < bytes.length) {
    if (offset + WAV_CHUNK_HEADER_BYTES > bytes.length) {
      throw new Error('Invalid WAV: truncated chunk header.');
    }
    const id = ascii(bytes, offset);
    const size = uint32(bytes, offset + 4);
    const payloadStart = offset + WAV_CHUNK_HEADER_BYTES;
    if (size > bytes.length - payloadStart) {
      throw new Error(`Invalid WAV: truncated ${id.trim() || 'chunk'} chunk.`);
    }

    if (id === 'fmt ') {
      if (size < 16) throw new Error('Invalid WAV: fmt chunk is too short.');
      fmt = {
        audioFormat: uint16(bytes, payloadStart),
        channels: uint16(bytes, payloadStart + 2),
        sampleRate: uint32(bytes, payloadStart + 4),
        bitsPerSample: uint16(bytes, payloadStart + 14),
      };
    } else if (id === 'data' && dataOffset === null) {
      dataOffset = payloadStart;
      dataSize = size;
    }

    offset = payloadStart + size + (size % 2);
  }

  if (!fmt) throw new Error('Invalid WAV: missing fmt chunk.');
  if (!dataOffset) throw new Error('Invalid WAV: missing data chunk.');
  if (fmt.audioFormat !== WAV_FORMAT_PCM)
    throw new Error('Invalid WAV: only PCM format 1 is supported.');
  if (fmt.channels !== 1) throw new Error('Invalid WAV: only mono audio is supported.');
  if (fmt.bitsPerSample !== 16) throw new Error('Invalid WAV: only 16-bit PCM is supported.');
  if (fmt.sampleRate <= 0) throw new Error('Invalid WAV: sample rate must be positive.');
  if (dataSize % 2 !== 0) throw new Error('Invalid WAV: 16-bit data chunk has an odd byte count.');

  const samples = new Float32Array(dataSize / 2);
  for (let i = 0; i < samples.length; i++) {
    const lo = bytes[dataOffset + i * 2];
    const hi = bytes[dataOffset + i * 2 + 1];
    const signed = (((hi << 8) | lo) << 16) >> 16;
    samples[i] = signed / 32768;
  }
  return { sampleRate: fmt.sampleRate, samples };
}
