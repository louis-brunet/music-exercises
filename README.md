# BrassLab — Trumpet Practice Lab (POC)

A local-first trumpet practice app. The current slice contains:

- B-flat trumpet C-major one-octave scale (15 quarter-note events, up and down).
- Written/concert score toggle. Exercise events remain stored as concert-pitch MIDI; the display transposes written notation up a major second.
- 50–180 BPM tempo slider, two-bar count-in, manual finish and automatic completion.
- Microphone tuner using a YIN-style autocorrelation pitch estimator and A4=440 Hz.
- Per-note pitch and onset evaluation with the agreed green/amber/red thresholds.
- IndexedDB storage for session results, personal bests and recorded audio blobs.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

Open the localhost URL printed by Vite and allow microphone access. Use headphones or a quiet room; disable system audio enhancements where possible. Microphone access is available on localhost because browsers treat it as a secure context.

Build for later deployment:

```bash
npm run build
npm run preview
```

The `dist/` output is static and can be deployed to any static host. No account or backend is required. Exercise results and recordings remain in this browser's IndexedDB unless the user clears site data.

## Important POC limitations

- The pitch estimator currently runs on the main thread at a throttled analysis rate. An AudioWorklet implementation is the next latency/performance hardening step.
- Onset timing is estimated from the first detected pitch in each beat window. It is not yet a full polyphonic/transient-aware onset detector.
- The notation renderer lays out the 15-event exercise on a horizontally moving stave; formal barline grouping and engraved spacing need refinement.
- Pitch accuracy is most reliable with a clean, close microphone signal and a stable tone. Trumpet room acoustics, vibrato and strong upper harmonics require calibration against real recordings.
- Restart-on-mistake is shown as an experimental setting; its full automatic reset workflow is not complete in this POC.
- The result panel displays the note-by-note pitch and rhythm status; more detailed score annotations and playback review are planned for the next iteration.

## Stack

React, TypeScript, Vite, VexFlow 5, Web Audio API, MediaRecorder and `idb` (IndexedDB wrapper).
