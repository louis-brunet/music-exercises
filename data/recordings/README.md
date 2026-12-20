# Real recording fixtures

Four raw first takes recorded with a headset mic, used as automated pYIN fixture tests (`src/pyin.test.ts`). They are real takes with natural pitch/rhythm deviations, not ground truth; test assertions stay tolerant on timing and intonation.

**Files**

- `*.m4a`: original exports, AAC 48 kHz stereo dual-mono (identical channels).
- `*.wav`: derived test fixtures, standard RIFF PCM mono 16-bit 48 kHz at native level (no gain/normalisation, metadata stripped).
- Shared native level is quiet: peak ~-34 to -37 dBFS, RMS ~-52 to -57 dBFS.
- Windows `*:Zone.Identifier` sidecars are ignored and never committed.

**Shared musical content**

Written C major scale on a B♭ trumpet, so the sounding concert pitches are B♭ major: MIDI `58, 60, 62, 63, 65, 67, 69, 70, 69, 67, 65, 63, 62, 60, 58` (15 quarter notes, nominally ~100 BPM), except `mismatched_rhythm` which is not the scale exercise.

**Per-file contents and pYIN facts** (canonical opts `{ fs: 48000, minFreq: 130, maxFreq: 1100, frameSize: 2048 }`, library-default hop/lag, `minDuration` 0.1 s; see the spike section in `docs/spec/implementation-log.md`)

- `c_major_tongued` (11.84 s): 15/15 pYIN notes, no fragments/extras/misses, all expected concert B♭ major pitch classes. Real intonation deviations (e.g. concert D4 -44¢, concert A4 -50¢); inferred beat 0.604 s (~99.3 BPM), residuals within ~±72 ms except the final note +206 ms late.
- `c_major_slurred` (11.90 s): 15/15 notes, legato segmentation correct with the canonical opts; soft slurred concert C4 (written D4, 14th note, #14) has mean clarity ~0.49 (no hard >0.5 clarity cutoff). Inferred beat 0.595 s (~100.8 BPM), residuals within ±86 ms.
- `c_major_missing_notes` (11.78 s): 9 notes detected (expected indices 0–4 and 11–14); expected missing concert-pitch indices 5–10 (G4, A4, B♭4, A4, G4, F4), no invented notes. The ~4.4 s span is onset-to-onset (3.58 s → 8.00 s), with ~3.9 s of actual unvoiced silence; inferred beat 0.603 s (~99.5 BPM).
- `mismatched_rhythm` (9.96 s): 15 arbitrary notes across ~1.23–8.08 s (end ~8.43 s), random pitches/timing, ~3.09 s onset-to-onset between notes 6–7 (2.84 s → 5.93 s, ~2.80 s actual silence), no C-major grid fit; source of note-fragment cases under permissive pYIN output.

**Derivation** (from repo root; any ffmpeg with PCM support works, this used ffmpeg-static 7.0.2):

```sh
ffmpeg -y -i data/recordings/<clip>.m4a -ac 1 -ar 48000 -c:a pcm_s16le \
  -map_metadata -1 -fflags +bitexact -flags:a +bitexact data/recordings/<clip>.wav
```
