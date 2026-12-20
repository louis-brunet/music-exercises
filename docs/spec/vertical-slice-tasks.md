# BrassLab — Vertical Slice Task Breakdown

**Purpose:** Split the POC scope into small, independently testable increments so the app can be played and reviewed after every step instead of being rebuilt as one large slice.

**Source of truth:** `docs/spec/initial-poc.md`. The existing POC is a starting point and bug reference, not a design to preserve.

---

## 1. Context

The current POC is semi-working but hard to iterate on:

- `src/App.tsx` mixes musical domain, score rendering, audio capture, exercise control, evaluation, and persistence in one component.
- The score renders 15 quarter notes into a single 15-beat voice (`numBeats: 15`) with strictness disabled, so it has no real 4/4 bar structure. Scrolling is a `translateX` offset per note.
- The count-in is visual only; there are no metronome clicks.
- Onsets are the first detected pitch inside a beat window, which is sensitive to trumpet attack time and note bleed between windows.
- Pitch evaluation averages all samples in a window, including attack and transition samples.
- Results merge pitch and rhythm into one colour on the score, use a fixed `/15` denominator, and represent missing measurements with `null`/`999` sentinels.
- The tuner labels notes with sharps (`A♯`) even when the trumpet convention is flats (`B♭`).
- Personal best is saved whenever `allGreen` is true, without a dedicated qualification step.

These issues cross module boundaries, so fixing them one by one in the current component causes regressions. Each task below extracts the module it touches and ends with a runnable app.

**Baseline note (checked during test-runner setup):** `npm run build` currently fails on two pre-existing TypeScript errors: `useRef<Blob | undefined>()` without an initial value in `App.tsx`, and the `./style.css` side-effect import missing Vite client types. Fix these as part of Slice 1 preparation so `npm run build` is a useful check again.

---

## 2. Slicing rules

- Every task ends with a running app and a short manual test script.
- Do not start the next task until the current one has been played and accepted.
- Extract domain, notation, audio, evaluation, and storage modules as tasks touch them. Do not keep growing `App.tsx`.
- Capture timestamped detections during a take, then evaluate afterwards with a pure function. Do not compute scores inside UI callbacks.
- One clock source for musical timing: `AudioContext.currentTime`. Use `requestAnimationFrame` only for painting.
- Tests cover pure logic (domain, timing math, evaluation). Microphone and real-time audio are validated with manual test scripts.

---

## 3. Overview

| #   | Task                                                   | What you can test                                          | Size | Depends on |
| --- | ------------------------------------------------------ | ---------------------------------------------------------- | ---- | ---------- |
| 1   | Correct static score + shared exercise model           | 15 notes, spelling, written/concert toggle, highlight      | M    | —          |
| 2   | Metronome, count-in, exercise clock, score progression | Clicks, 1-bar count-in, moving highlight, finish           | M    | 1          |
| 3   | Live tuner                                             | Mic, pitch, cents, written/concert display, confidence     | L    | —          |
| 4   | Rhythm capture + evaluation                            | Early/late/missing notes, onset ms, green/orange/red       | L    | 2, 3       |
| 5   | Pitch capture + evaluation                             | In-tune/sharp/flat/wrong/silent, cents, independent status | M    | 3, 4       |
| 6   | Results, personal best, local history                  | Annotated score, KPIs, PB, reload, clear data              | M    | 4, 5       |

Tasks 1 and 3 are independent. Swap them if attacking the riskiest audio work first is preferred; otherwise keep the order above.

---

## 4. Task details

### Task 1 — Correct static score + shared exercise model

**Outcome:** A musically correct static score driven by one event array. Written/concert toggle proves display and data are separate.

**Scope**

- `domain.ts`: 15 note events with concert MIDI, written spelling, duration, and expected onset. Store written spelling explicitly (letter + accidental + octave); do not derive it from pitch class.
- Exercise configuration: tempo, time signature, tuning reference.
- `notation.tsx`: real VexFlow staff, 4/4, barlines, C major written / B♭ major concert, correct octaves and spelling.
- Decide the layout for the leftover beat: 15 quarter notes do not fill four 4/4 bars. Recommended: a final quarter rest, so the score is four complete measures.
- Temporary active-note slider to verify highlighting and scroll positioning before the runner exists.
- Separate styling hooks for played / current / upcoming notes.
- Fix the two baseline build errors so `npm run build` passes.

**Not in this task:** timing, microphone, evaluation, results.

**Test script**

1. Count 15 note events, ascending then descending.
2. Written mode shows C major with no key-signature accidentals and correct octaves.
3. Concert mode shows B♭ major with two flats and correct spelling (B♭, E♭, not A♯, D♯).
4. Toggle modes repeatedly; the event data and ordering do not change.
5. Move the debug slider; the current note is clearly highlighted and stays visible.
6. `npm test` and `npm run build` pass.

**Done when:** the score and the evaluator's event data cannot disagree.

---

### Task 2 — Metronome, count-in, exercise clock, runner

**Outcome:** Press Start, hear one bar of clicks (when the metronome is on), watch the score track the beat, finish manually or automatically.

**Scope**

- Web Audio lookahead click scheduler: schedule ahead on `AudioContext.currentTime`; accent beat 1. Do not schedule one `setTimeout` per click.
- State machine: `idle → countin → playing → done`.
- One-bar count-in in 4/4 = 4 beats, synchronised with the configured tempo.
- Expected onset = exercise start + index × beat duration. One clock drives clicks, highlight, and auto-finish.
- Smooth score scroll that keeps the current note visible.
- Tempo slider disabled during count-in and playing.
- Metronome clicks configurable (on by default); click every beat of the count-in and every beat through the final measure (including the trailing rest beat), accent beat 1. The setting can be changed before starting or during a run.
- Manual finish control and automatic finish at the end of the final measure (after the final note and trailing rest beat have elapsed).

**Not in this task:** microphone, pitch, scoring, results.

**Known limitation to revisit:** the runner clock assumes every event is a one-beat quarter note at its index (`activeIndex` from `floor(elapsed / beat)`, finish at the final measure boundary from `totalBeats`). Revisit for rests, varied durations, or pickups.

**Test script**

1. Start at 100 BPM; count 4 audible clicks before the first note.
2. Tap along; the highlighted note advances on the beat.
3. Change tempo before starting; clicks and highlight follow the new tempo.
4. Turn the metronome off; start and confirm no clicks are heard while the highlight still advances on the beat. Turn it back on mid-run and confirm clicks resume in time.
5. Finish manually mid-exercise; the run stops cleanly.
6. Let it run to the end; the metronome clicks through the trailing rest beat and the exercise finishes automatically at the end of the final measure.
7. Run for two minutes and check for audible drift against a separate metronome.

**Done when:** clicks, highlight, count-in, and finish never disagree.

---

### Task 3 — Live tuner

**Outcome:** Microphone permission, stable real-time pitch, note/octave/frequency/cents, written and concert display.

**Scope**

- Audio engine: permission states, `getUserMedia`, `AudioContext`, cleanup, A4 = 440 Hz.
- Pitch estimator with confidence gate, smoothing, and octave-jump suppression.
- Show “—” when the estimate is unreliable; do not present it as a confident note.
- Tuner UI: note, octave, frequency, cents, sharp/flat indicator, needle.
- Written mode transposes the display only; frequency analysis is unchanged.
- Trumpet-friendly spelling: a written C sounds B♭, not A♯.

**Not in this task:** scoring, onsets, recording.

**Test script**

1. Deny microphone access; verify a clear explanation and recovery path.
2. Grant access; play long tones and compare note, octave, frequency, and cents against a reference tuner.
3. Check low and high register notes.
4. Play with vibrato and in a noisy room; verify the reading is stable and unreliable frames show “—”.
5. Toggle written/concert; the displayed note changes by a major second while the measured frequency stays the same.

**Done when:** no wild octave jumping; unreliable is visibly different from out of tune; display mode does not change the measured frequency.

This is the calibration-heavy task. Budget iteration time.

**Calibration follow-up (deferred):** the current detection constants (`ANALYSIS_GAIN`, `MIN_RMS`, `YIN_CMND_THRESHOLD`, `PITCH_CLARITY_THRESHOLD`, `STALE_TIMEOUT_MS`, smoothing and octave-suppression values) are manually tuned defaults. Revisit fine-tuning them later for better detection — especially quiet low notes, headset/set-back microphones, and noisy rooms — once more real trumpet recordings are available. The constants are named, documented, and exported in `src/audio.ts`, `src/audioEngine.ts`, and `src/tuner.ts` for easy adjustment.

---

### Task 4 — Rhythm capture + evaluation

**Outcome:** Every expected note gets an onset deviation and a rhythm classification. Missing notes are visible.

**Scope**

- Onset detection from energy/spectral flux, confirmed by pitch. Timestamp with the audio clock. Do not use “first detected pitch” as the onset; trumpet attacks take time to stabilise.
- Capture the timestamped detection stream during the take. Evaluate after finish with a pure function.
- Assign onsets to expected beat windows; handle missing and extra notes.
- Rhythm thresholds: ≤ 40 ms green, > 40 and ≤ 100 ms orange, > 100 ms red.
- Reference is the count-in clock.
- Replay fixtures for the pure evaluator: on time, early, late, missing, extra.
- Tests for exact threshold boundaries.

**Test script**

1. Play deliberately early, late, and on time; verify the sign and size of onset deviations.
2. Skip a note; it is marked missing and remains in the evaluated count.
3. Add an extra note; it is flagged as extra.
4. Verify a missing note is not replaced by a later note's onset.
5. Run the replay fixtures with `npm test`.

**Done when:** rhythm is independent of pitch, there is no fixed `/15` assumption, and missing notes cannot silently disappear.

**Decisions to lock here**

- Missing-note grace period. Recommended: half a beat past the expected onset, then missing.
- Input-latency handling. Input latency alone can exceed 40 ms on desktop. Plan a calibration step or explicitly widen the threshold. Do not silently shift timings.

**Calibration/fine-tuning follow-up (deferred until after Tasks 5–6):** the pYIN adoption (Pre-Task 5) replaced the custom onset detector. User quick-test feedback: the new flow works, but input latency needs calibration and the 40/100 ms rhythm thresholds may need loosening. After the remaining planned tasks, revisit explicit latency calibration (offset flow/UI), rhythm-threshold review, pYIN onset timing/tuner clarity gate `PITCH_CLARITY_THRESHOLD` (provisional 0.4), and fine-tuning against `data/recordings/` plus more real trumpet/headset/room recordings. Live in-exercise analysis/restart-on-mistake remains removed.

---

### Task 5 — Pitch capture + evaluation

**Outcome:** Every expected note gets a cents deviation and a pitch classification, independent of rhythm.

**Scope**

- For each note window, use the stable middle portion (skip the attack), compute median cents against the expected concert pitch.
- Pitch thresholds: ≤ 15 cents green, > 15 and ≤ 35 cents orange, > 35 cents red.
- Insufficient confident samples = missing/red, not a silent omission.
- Guard transitions so one note's tail does not score the next note.
- Replay fixtures: in tune, sharp, flat, wrong note, silence, vibrato.
- Tests for exact threshold boundaries.

**Test script**

1. Play in tune, sharp, flat, a wrong note, and leave a note silent.
2. Compare reported cents with the live tuner for the same notes.
3. Confirm a wrong note is red rather than “missing”.
4. Confirm pitch results do not depend on rhythm results.

**Done when:** attack and transition samples do not contaminate results; pitch and rhythm results remain independent.

**Decisions to lock here**

- Sampling window and statistic. Recommended: skip the first 100 ms (or 25% of the note, whichever is smaller) and use the median of the middle 50%.
- Missing note handling: a note with no stable pitch is missing and red for pitch; it is not excluded from the denominator.

---

### Task 6 — Results, personal best, local history

**Outcome:** After a take, see an annotated score with separate pitch and rhythm marks, KPIs, and PB eligibility. Reload and see history.

**Scope**

- Annotated score with two independent marks per note, not one merged colour. (Amended 2026-12-20 by user decision: merged colour per note restored; individual pitch/rhythm results are shown on note hover/click — see the implementation log's "Task 6 feedback round 1" section.)
- Note table: target, played, cents, onset ms, pitch status, rhythm status.
- Counts of green/orange/red per dimension, total evaluated, tempo.
- Personal best rule: every expected note is green in both pitch and rhythm, and tempo is higher than the existing best, per exercise and configuration.
- IndexedDB: results with per-note measurements, optional audio blob, quota handling, history list, clear-data action.
- No network.

**Not in this task:** recorded-audio playback/review, analytics dashboard, sync.

**Test script**

1. Complete a clean take; all notes are green and the attempt qualifies for a PB.
2. Complete a take with one orange or red note; the attempt does not qualify.
3. Complete a take with a missing note; the attempt does not qualify.
4. Verify KPIs reconcile with the per-note rows.
5. Reload the page; history and PB remain.
6. Clear local data; history and PB are removed.

**Done when:** KPIs reconcile with per-note rows, the PB rule is exact, and storage errors are surfaced.

If this task grows, split it into 6a (results + PB) and 6b (persistence + history).

---

## 5. Cross-cutting engineering rules

- **One clock.** `AudioContext.currentTime` for musical timing; `performance.now`/rAF only for painting.
- **Capture, then evaluate.** Record timestamped detections during the take and run a pure evaluator afterwards. This makes scoring testable and re-runnable.
- **Replay fixtures.** Every scoring bug found during real playing becomes a fixture. Fixtures are timestamped detections plus an exercise and expected per-note results.
- **Module boundaries.** Domain, score renderer, audio engine, exercise controller, evaluation engine, and persistence follow the spec. Extract as tasks touch them.
- **Debug panel.** A toggle showing raw pitch, confidence, detected onset, and assigned note makes feedback specific.
- **Tests for pure logic.** Domain, timing math, and evaluation get automated tests. Microphone and real-time audio get manual test scripts.
- **No simulated audio in the product.** Synthetic signals are allowed in tests only.

---

## 6. Product decisions

| Topic              | Decision for v1                                                                                                             | Rationale                                                          | Revisit when                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------- |
| Score progression  | Tempo-driven                                                                                                                | Matches the metronome and “continue on mistake” default            | Onset-adaptive mode is designed              |
| Count-in           | One bar (4 beats in 4/4), synchronised with tempo                                                                           | Shorter wait before playing; one bar is enough to feel the pulse   | Longer lead-in is requested                  |
| Metronome audio    | On by default, configurable on/off; click every beat through the final measure (including the trailing rest), accent beat 1 | Some users practise silently or record; default matches POC intent | Per-beat mute or volume control is requested |
| Exercise finish    | At the end of the final measure (after the trailing rest), not at the end of the final note                                 | Keeps the pulse and score aligned with the written measure         | Exercises end mid-measure or add a pickup    |
| Missing note       | Half-beat grace after expected onset, then missing                                                                          | Avoids stealing the next note's slot                               | Real trumpet timing data is collected        |
| Pitch sampling     | Skip attack, median of middle 50%                                                                                           | Robust to vibrato and unstable attacks                             | Short notes or different exercises are added |
| Rhythm reference   | Count-in clock                                                                                                              | Simple and deterministic                                           | Latency calibration is added                 |
| Input latency      | Measure and expose; optional calibration offset                                                                             | 40 ms green threshold is tight with real hardware                  | Calibration flow is built                    |
| Extra notes        | Flag in results; do not affect PB in v1                                                                                     | Avoids penalising grace notes and accidental sounds                | Extra-note detection is refined              |
| Recording          | On by default, optional, quota-safe; no playback UI yet                                                                     | Satisfies local recording without blocking storage                 | Playback/review is scheduled                 |
| Restart-on-mistake | Deferred; hide the experimental toggle                                                                                      | Current implementation is incomplete                               | Runner supports passage reset                |
| Responsive design  | Desktop only for v1                                                                                                         | Focus on the practice loop                                         | Mobile becomes a near-term goal              |

---

## 7. Deferred scope

- Restart-on-mistake workflow.
- Sophisticated extra-note handling.
- Vibrato-specific statistics beyond median.
- Recorded-audio playback and review.
- Multiple exercises and instruments.
- Cloud sync or accounts.
- Mobile layout.
- Full analytics dashboard.
- AudioWorklet/worker tuning beyond the current raw PCM capture + pYIN worker if profiling shows a need.
- **Post-Tasks 5–6 calibration pass (deferred):** explicit input-latency calibration flow/offset and review of the 40/100 ms rhythm thresholds against measured microphone latency (deviations currently stay truthful; `latencyOffsetMs` defaults to 0, no hidden shift). Also fine-tune pYIN onset timing, tuner clarity gate (`PITCH_CLARITY_THRESHOLD`), and fragment/extra behavior across microphones, registers, and room noise using `data/recordings/` and new real recordings.

---

## 8. Test runner and validation

Vitest is installed as a development dependency.

```bash
npm test          # run once
npm run test:watch  # watch mode during development
```

Current smoke coverage in `src/audio.test.ts`:

- `hzToPitch` maps A4 = 440 Hz to A4 with zero cents.
- Note naming for C4 and B♭3.
- Sharp A4 reports +20 cents.
- `detectPitch` detects synthetic 440 Hz and 261.63 Hz sine waves.
- Silence and very quiet input are rejected.

Tests to add as tasks progress:

- **Task 1:** exercise has 15 events; concert-to-written transposition; spelling and octaves; expected onsets at a given tempo.
- **Task 2:** beat duration, 4-beat count-in, onset schedule, finish time.
- **Task 4:** rhythm evaluator over replay fixtures; exact boundaries at 40 ms and 100 ms; missing and extra notes.
- **Task 5:** pitch evaluator over replay fixtures; exact boundaries at 15 and 35 cents; attack/transition exclusion; missing notes.
- **Task 6:** KPI aggregation, PB qualification, history ordering, storage round-trip (add a fake IndexedDB helper when needed).

Tests run in Node by default. Add a DOM environment only if UI-level tests become worthwhile. Real microphone behavior remains a manual check.
