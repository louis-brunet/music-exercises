# BrassLab — Trumpet Practice Lab (POC)

A local-first trumpet practice app. The current slice contains:

- B-flat trumpet C-major one-octave scale (15 quarter-note events, up and down), four complete 4/4 measures with a final quarter rest.
- Written/concert score toggle. Exercise events remain stored as concert-pitch MIDI; the display transposes written notation up a major second.
- 50–180 BPM tempo slider, one-bar (4-beat) count-in with configurable metronome, manual finish and automatic completion at the end of the final measure.
- Live microphone tuner using `@audio/pitch-pyin` single-frame pYIN with confidence gating, smoothing and octave-jump suppression; A4 = 440 Hz.
- Offline exercise analysis: raw mono PCM captured via AudioWorklet during the take, pYIN note detection in a Web Worker after finish, and custom assignment/evaluation with the agreed green/amber/red thresholds, missing/extra note handling, and an explicit latency-offset option (default 0). Pitch is scored as the median cents of each note's stable middle pYIN frames (attack and transition edges skipped).
- Results screen: annotated score with one merged colour per note (green only when both dimensions are green); hover or click any note in the staff for its individual pitch and rhythm results, plus a note table with separate cents/onset/status columns, per-dimension green/amber/red KPI counts, personal-best eligibility badge, and a recent-sessions history.
- IndexedDB storage for session results, personal bests and recorded audio blobs. A personal best requires every note green in both pitch and rhythm at a tempo higher than the existing best; quota-exceeded saves retry without the recording, and a clear-data action removes all local practice data.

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

## Tests

```bash
npm test          # Vitest: pure logic + real recording fixtures (data/recordings/)
npm run lint
npm run format:check
```

End-to-end browser tests are optional and run headless Chromium with a fake microphone:

```bash
npx playwright install chromium   # one-time browser download (~200 MB)
npx playwright install-deps chromium  # if system libraries are missing
npm run e2e
```

`npm run e2e` builds and serves the production preview, generates silence-aligned WAV derivatives from the committed fixtures into ignored `e2e/.generated/`, and exercises the live tuner, manual finish/results persistence, missing-notes flow and slurred scale flow with real recording audio. E2E is not run on pre-commit.

See `data/recordings/README.md` for what each recording fixture contains.

## Important POC limitations

- Input latency is not yet calibrated: onset deviations are reported truthfully against the count-in clock (no hidden shift), so 40 ms rhythm thresholds can be tight on some hardware. An explicit latency-offset option exists but has no calibration UI yet.
- Exercise analysis is offline after Finish; there is no live note feedback or restart-on-mistake mode in this version. Score progression is tempo-driven.
- `@audio/pitch-pyin` is a young dependency pinned exactly to `2.1.0`; its detection constants and output on arbitrary/legato material may need tuning. Tuner pYIN clarity gate (0.4) is provisional.
- pYIN output is intentionally permissive: arbitrary notes can produce short fragments/extras, and soft/quiet/slurred notes depend on microphone and room calibration (see the deferred calibration backlog in the implementation log).
- The result panel shows the annotated score, a note-by-note table, per-dimension KPI counts and missing/extra summaries; recorded-audio playback/review is planned.
- Desktop only for now.

## Stack

React, TypeScript, Vite, VexFlow 5, Web Audio API (AudioWorklet, Worker, MediaRecorder), `idb` (IndexedDB wrapper), `@audio/pitch-pyin`, Vitest and Playwright.
