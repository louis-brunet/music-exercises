# BrassLab — Implementation Log

Durable state for the vertical-slice work. Updated by the orchestrator after each phase.

## Working agreements

- Solo developer, one task at a time. Work directly on `main`; no task branches for future tasks (Task 1's `task/1-score-domain` was merged and deleted).
- POC does not mean minified style. New code is formatted for readability; files touched get boy-scout formatting/architecture cleanup where it stays within scope.
- Tests for pure logic; microphone and real-time audio verified with manual scripts (plus browser checks). For browser checks, subagents should use the `browse` MCP tools (via Code Mode when available; load the `browse:browse` skill first), falling back to the `browse` CLI only if the MCP is not exposed. The localhost microphone permission may be enabled by the agent when a live audio check is needed, or the agent should stop and ask the user to grant it.
- No new dependencies; no simulated audio in product code.

## Baseline (main @ d475d54)

- `npm test`: 6/6 pass (`src/audio.test.ts`).
- `npm run build`: fails on two pre-existing errors:
  - `src/App.tsx:29` — `useRef<Blob | undefined>()` missing initial value.
  - `src/main.tsx:1` — `./style.css` side-effect import lacks Vite client types (`src/vite-env.d.ts` missing).

## Task 1 — Correct static score + shared exercise model

**Status:** accepted by user and merged into `main` at `28dde12` (`--no-ff`); branch `task/1-score-domain` deleted.
**Branch:** `task/1-score-domain` (from `d475d54`).
**Commits:**

- `220ae0e` task 1: fix pre-existing build errors (`src/App.tsx`, `src/vite-env.d.ts`)
- `970e483` task 1: add exercise domain model (`src/domain.ts`, `src/domain.test.ts`)
- `e31b036` task 1: render 4/4 score from exercise events (`src/notation.tsx`, `src/App.tsx`, `src/style.css`)
- `e6f9f59` task 1: add implementation log
- `5bf50c1` task 1: clear debug active-note override when exercise starts (`src/App.tsx`)

Incidental: `af9d38a chore: ignore graphify-out` (`.gitignore`) landed on the branch from the graphify tooling during the session; not Task 1 work, left in place. `main` is still `d475d54`.

**Files changed:** new `src/domain.ts`, `src/domain.test.ts`, `src/notation.tsx`, `src/vite-env.d.ts`; modified `src/App.tsx`, `src/style.css`; new `docs/spec/implementation-log.md`.

**Verification (on `5bf50c1`):**

- `npm test`: 2 files, 14 tests pass (8 new domain tests + 6 existing audio tests).
- `npm run build`: passes, 0 TS errors (only Vite's >500 kB chunk warning, pre-existing due to VexFlow bundle).
- `git diff --check`: clean.
- Implementer + orchestrator checked in browser via `browse` (real Chrome): written mode has treble clef, 4/4, 4 measures with barlines, 15 notes + final quarter rest; concert mode shows B♭ major (2 flats), header switches; toggle keeps active/played counts; debug slider at index 7 gives 7 played, 1 current, 7 upcoming, current note inside viewport with real `scrollLeft`; concert→written toggle keeps state. Console clean.

**Review:** fresh reviewer found one major: debug slider override not cleared on `start()` — fixed in `5bf50c1` and re-reviewed/approved. Remaining minor findings (non-blocking, deferred): renderer re-derives beat/rest math instead of `totalBeats`; `NoteEvent.duration` typed `'q'`-only; App still hardcodes `15`/`14` and `i * beatMs` (Task 2 rewrites timing); timing test covers only 100 BPM 4/4; `.vf-note--upcoming{opacity:1}` is a no-op class hook; `marks`/`STATUS` loosely typed as `string`.

**Decisions taken:**

- Both written (C major) and concert (B♭ major) spellings stored explicitly per event; `concertMidi` canonical, written spelling validated as +2 semitones in tests.
- Final quarter rest fills the 16th beat (four complete 4/4 measures).
- CSS class hooks `.vf-note--played/--current/--upcoming` plus inline VexFlow styles; status marks from a finished take remain for non-current notes.
- Scroll uses real formatted note x (`getAbsoluteX`) scaled by SVG width; no fixed px-per-note guess.
- Staff ink is light gray on the dark theme so clef/key/time/rest are visible; `.score-viewport svg text` font override repaired to `inherit` so VexFlow music font renders (fixes tofu glyphs).
- `start()` clears the debug override so live highlight takes over.
- Scratch files only in `/tmp/opencode`; no new dependencies; no Task 2+ behavior changed.

**User feedback:** accepted after browser check — staff rendering, concert-mode spelling, and highlight/scroll confirmed working; debug slider resets to "—" on Start as intended.

**Open questions:**

- None blocking. Minor items above can be cleaned up if desired; `15`/`14` timing constants are expected to be replaced in Task 2.
- Task 2 not started; awaiting user go-ahead.

### Plan

**Files**

- Create `src/domain.ts` — exercise model and pure helpers.
- Create `src/domain.test.ts` — Vitest coverage.
- Create `src/notation.tsx` — VexFlow 5 renderer component.
- Create `src/vite-env.d.ts` — Vite client types (build fix).
- Modify `src/App.tsx` — use the exercise array, new renderer, debug slider; `useRef` fix.
- Modify `src/style.css` — note-state styling hooks.
- This log.

**Exercise event shape**

- `Spelling = { letter: 'C'..'B'; accidental: -1|0|1; octave: number }` — stored explicitly, never derived from pitch class.
- `NoteEvent = { index; concertMidi; written: Spelling; concert: Spelling; duration: 'q'; onsetBeats }`.
- Concert MIDI is the canonical sounding pitch; written pitch = concert + 2 semitones (B♭ trumpet). Both spellings are stored so notation and data cannot disagree.
- `Exercise = { id: 'c-major'; name; tempoBpm: 100; timeSignature: 4/4; tuningHz: 440; events; trailingRestBeats: 1 }`.
- Helpers: `spellingToMidi`, `spellingToVexKey` (`bb/3`), `spellingLabel` (`B♭3`), `displaySpelling(event, mode)`, `beatDurationMs`, `expectedOnsetMs`.

**Notation**

- Real VexFlow staff: one system of four 4/4 measures, treble clef, key C (written) / B♭ (concert), time signature 4/4, barlines, final barline.
- 15 quarter notes + a final quarter rest fill the four measures exactly (16 beats).
- Written/concert toggle re-renders from the same `events` array; `displaySpelling` is a pure read, no mutation.
- Highlight/scroll use the active note's real formatted x position (not a fixed px-per-note guess).
- Separate styling hooks: played / current / upcoming (CSS classes plus VexFlow inline styles).
- Temporary debug slider moves the active note (index -1 = none).

**Tests**

- 15 events; ascending then descending; concert MIDI sequence.
- Written spelling C major (no accidentals), octaves C4–C5; concert spelling B♭ major (B♭, E♭), octaves B♭3–B♭4.
- Written MIDI = concert MIDI + 2 for every event.
- Expected onsets at 100 BPM (0…8400 ms), 16-beat total with the rest.
- Display-mode helper returns the stored spelling without mutating the exercise.

**Build fixes**

- `useRef<Blob | undefined>(undefined)`.
- `src/vite-env.d.ts` with `/// <reference types="vite/client" />`.

**Risks / decisions**

- Final quarter rest: documented default; four complete measures.
- Debug slider: documented default, temporary until the runner (Task 2).
- Desktop only; no responsive work.
- Existing POC microphone/evaluation code stays working off the new event array; not improved (Task 2+).
- No new dependencies (VexFlow 5.12, Vitest already installed).

## Task 2 — Metronome, count-in, exercise clock, runner

**Status:** accepted by user after manual test run; post-acceptance follow-up implemented (see below).
**Commits (on `main`):**

- `218ccfc` docs: task 2 scope — one-bar count-in and configurable metronome
- `caf3e23` chore: add strict eslint, prettier, and pre-commit hook (tooling)
- `615c6f6` task 2: add audio clock runner, metronome, and count-in
- `948d03e` chore: format codebase and fix strict lint baseline (22 files; behavior-neutral, 0 disables)
- `docs` record commit (this log update)

**Files changed:**

- New: `src/runner.ts`, `src/runner.test.ts`, `src/metronome.ts`, `src/metronome.test.ts`
- Modified: `src/App.tsx`, `src/notation.tsx`, `src/domain.ts`, `src/domain.test.ts`, `src/style.css`
- Tooling (separate commits): `.prettierrc.json`, `.prettierignore`, `.editorconfig`, `eslint.config.js`, `.lintstagedrc.json`, `.husky/pre-commit`, `package.json`, `package-lock.json`, `.gitignore`
- Cleanup (separate commit): Prettier formatting across repo plus strict-lint fixes in `src/*`, `index.html`, `tsconfig*.json`, `vite.config.ts`, docs.

**Scope change requested by user:** one-bar (4-beat) count-in instead of two bars; metronome clicks configurable on/off (default on), changeable before and during a run. Reflected in `docs/spec/initial-poc.md` and `docs/spec/vertical-slice-tasks.md`.

**Verification:**

- `npm test`: 4 files, 28 tests pass (domain, audio, runner, metronome).
- `npm run build`: pass (only VexFlow >500 kB chunk warning).
- `npm run lint`: 0 errors, 0 warnings (strictTypeChecked + stylisticTypeChecked, no rule weakening).
- `npm run format:check`: pass.
- `git diff --check`: clean.
- Pre-commit hook (husky + lint-staged) verified on `caf3e23` and `948d03e`.
- Browser (`browse`, real Chrome): Metronome checkbox present, default checked, toggles; 2-bar copy gone; 1-bar count-in copy present; 15 notes render; layout fits controls; console clean. Live Start/click run not triggered in the subagent because microphone permission is `prompt` in Chrome — needs user manual check.
- Graphify graph updated (`graphify update .`).

**Tooling note (TS 7 + typescript-eslint):** `typescript-eslint@8` cannot parse TypeScript 7 (no JS API). Side-by-side setup applied: `devDependencies.typescript` → `npm:@typescript/typescript6@^6.0.2` (for ESLint parser), `devDependencies["@typescript/native"]` → `npm:typescript@^7.1.2` (supplies `tsc` 7.1.2 for build/typecheck). `npx tsc --version` → 7.1.2.

**User feedback:** accepted after playing the manual test script — clicks, count-in, highlight, manual/auto finish all worked as intended. One surprise: metronome stopped after the final note although a beat remained in the final measure.

**Post-acceptance adjustment (`26f5742`):**

- Runner now finishes at the end of the final measure: `finishMs = exerciseStartMs + totalBeats(exercise) × beatMs` (16 beats; 12000 ms at 100 BPM, 10000 ms at 120 BPM), `FINISH_TAIL_MS` tail removed.
- Metronome clicks every beat through the final measure including the trailing rest beat (20 clicks total: 4 count-in + 16 exercise; accents absolute beats 0, 4, 8, 12, 16).
- Phase stays `playing` through the trailing rest (last note remains highlighted), then `done`.
- Added `notesEndMs` (end of last note: 11400 ms at 100 BPM, 9500 ms at 120 BPM) and guarded pitch sampling / restart-on-mistake in `App.tsx` so evaluation still stops at the final note, not during the rest.
- Docs updated: `vertical-slice-tasks.md` (Task 2 scope, test script, product decisions: exercise finish at end of final measure; metronome clicks through final measure) and `initial-poc.md` (lifecycle wording + acceptance checkbox).
- Quarter-note runner limitation documented for future reference in `vertical-slice-tasks.md` Task 2 ("Known limitation to revisit") and in the review notes below.
- Verification: `npm test` 29/29 pass, `npm run build` pass, `npm run lint` clean, `npm run format:check` pass, `git diff --check` clean.

**Review:** no blockers or majors. Minor/nit findings (non-blocking):

- `src/runner.ts`: activeIndex/finish assume every event is a one-beat quarter note at its index — exact for current exercise; documented in `vertical-slice-tasks.md` Task 2 for future reference; revisit for varied durations/rests.
- Pre-existing `App.tsx` `start()` lacks re-entrancy guard while awaiting `enableMic()` (double-click during permission prompt).
- Pre-existing `App.tsx` `finish()`: if `saveResult()` rejects, UI can get stuck because `setPhase('done')` is not reached.
- Nit: `load` logic duplicated inline in mount effect; disabled metronome still creates silent gain nodes; `PitchFrame.time` mixes clocks (unused); one runner test repeats an assertion.

### Plan

**Files**

- Create `src/runner.ts` — pure runner model: beat/onset math for the selected tempo, count-in beats, click schedule (with accents), absolute times, phase/active-index/count-in state at any elapsed time.
- Create `src/runner.test.ts` — Vitest coverage for the pure runner.
- Create `src/metronome.ts` — Web Audio lookahead click scheduler on `AudioContext.currentTime` (oscillator + gain clicks to `ctx.destination`), accent on beat 1, master gain gate for on/off mid-run, idempotent start/stop.
- Modify `src/domain.ts` — allow a selected tempo override in `beatDurationMs` / `expectedOnsetMs` (defaults to `exercise.tempoBpm`, existing tests unchanged).
- Modify `src/App.tsx` — single one-bar count-in, runner state from one `AudioContext.currentTime` clock (clicks, highlight, auto-finish), metronome toggle, readable formatting for the touched file (boy-scout), replace hardcoded 8/15/14 timing constants with runner/event values.
- Modify `src/notation.tsx` — smooth scroll (`scrollTo` smooth) while keeping active note visible; instant reset when idle.
- Modify `src/style.css` — metronome control styling only if the existing checkbox/control styles cannot be reused.

**Design**

- Runner timeline from `t = 0` at count-in start: count-in = `timeSignature.beats` (4) beats; exercise start = 4 beats; click on each count-in beat and each exercise note beat (not the trailing rest); beat 0 of each bar accented.
- Auto-finish = exercise start + (last event onset + 1 beat) + short tail (`FINISH_TAIL_MS`, ~180 ms), driven by the same audio clock.
- rAF only derives `phase`, `active`, `count` from `(ctx.currentTime - origin) * 1000` via pure runner functions; it does not schedule clicks or own timing.
- Metronome uses a lookahead interval (25 ms, 100 ms horizon); on/off toggles a master gain so clicks stop/resume mid-run without disturbing timing.
- Start still requires the microphone context from the POC (Task 3 owns audio engine/mic UX); clicks use that running `AudioContext`.
- Recording/evaluation/tuner/results/storage behavior stays as-is, only rewired to the new clock and event counts.

**Tests**

- Beat duration at selected tempos (100 → 600 ms, 120 → 500 ms); count-in = 4 beats; onsets at count-in end + index × beat; finish time after final note + tail.
- Click schedule: 4 count-in clicks + 15 note clicks, accents on count-in beat 1 and exercise beats 0/4/8/12.
- Phase/active/count transitions at exact boundaries (0, 1 beat, 4 beats, each note beat, finish).

**Risks / decisions**

- 1-bar count-in and metronome on/off are user decisions recorded in the task doc.
- `AudioContext` is still created by mic enable (POC). If microphone is denied, Start remains blocked until Task 3; noted as known limitation.
- Boy-scout: `App.tsx` will be reformatted for readability, no behavior change outside Task 2.

## Task 3 — Live tuner

**Status:** accepted by user after manual trumpet/headset testing (see final calibration below).
**Commits (on `main`):**

- `e99dd51` task 3: add audio engine and live tuner
- `44caa3d` task 3: keep tuner live during count-in and trailing rest
- docs commit recording this log update

**Files changed:**

- New: `src/audioEngine.ts`, `src/audioEngine.test.ts`, `src/tuner.ts`, `src/tuner.test.ts`
- Modified: `src/App.tsx`, `src/audio.ts`, `src/audio.test.ts`, `src/domain.ts`, `src/domain.test.ts`, `src/style.css`

**Verification:**

- `npm test`: 6 files, 50 tests pass (domain 14, audio 8, runner, metronome, audioEngine 3, tuner 15).
- `npm run build`: pass (only VexFlow >500 kB chunk warning).
- `npm run lint`: 0 errors/warnings.
- `git diff --check`: clean.
- `graphify update .` run after code changes.
- Browser (`browse` CLI by implementer, Chrome): tuner panel renders; off state; requesting state (`REQUESTING…`, disabled button); unreliable `—` note/cents, `— Hz`, `LISTENING…`, hidden needle; footer `A4 = 440 Hz`; Written/Concert toggle updates score and tuner view; console clean. Live `LIVE` audio readout, denied/unavailable recovery UI, and full Start/finish take not browser-verified (mic permission stayed `prompt`); covered by unit tests/classification logic and manual test script.

**Decisions:**

- Engine: `AudioEngine` owns mic state, duplicate in-flight request reuse, `AudioContext`/analyser, partial-failure cleanup, recording, idempotent `dispose()`. `classifyMicError`: `NotAllowedError`/`SecurityError` → denied; `NotFoundError`/`OverconstrainedError`/`DevicesNotFoundError` → unavailable; else error.
- Permission states `off | requesting | on | denied | unavailable | error`; separate mic message state from exercise/restart error; denied gets browser site-settings instructions + retry button; unavailable gets connect-a-device message.
- Tuner tracker: clarity gate 0.8, frequency bounds 60–2000 Hz, 5-sample / 250 ms median window, 300 ms stale timeout, octave-related jumps (±10–14 semitones) suppressed until 3 confirmed frames; stale/absent signal → unreliable `—` (needle hidden, muted styling, distinct from out-of-tune).
- Display: `tunerDisplay` transposes note spelling only in written mode using `midiToSpelling` + `concertToWrittenMidi`; frequency (Hz) and cents stay concert/measured; indicator ±5 cents (`in-tune`/`sharp`/`flat`). Results `midiLabel` unified to flat-friendly domain helper.
- A4 = 440 Hz fixed v1 reference, `hzToPitch(hz, a4Hz = 440)` parameterized.
- Tuner stays live during count-in, note play, trailing rest, and between/after takes; evaluation sampling/restart checks remain restricted to the note window (`playing` && `elapsedMs < notesEndMs`).

**Review:** first review found one major: tuner frozen during count-in and trailing rest (idle loop disabled, run loop returned early/guarded tracker update). Fixed in `44caa3d` (extracted `analyse(now)` in run loop, tracker updates in all phases; evaluation restricted to note window) and re-review approved with no blockers/majors. Remaining minor/nit findings (non-blocking):

- `audioEngine.test.ts` only covers `classifyMicError`; duplicate-request guard, partial cleanup, dispose race, recording lifecycle are inspection/manual-tested only.
- `stopRecording()` returns empty Blob if MediaRecorder is already inactive, and skips stopped recorder on `paused` state (low-probability edge).
- Start button lacks requesting visual feedback (mic retry button is disabled while requesting; double-click guarded by `startPendingRef`).
- Unreliable/off/denied states all show `LISTENING…` wording with muted `IN TUNE` label.
- Needle green zone (~±3.3¢) does not match ±5¢ in-tune indicator threshold.
- Octave-jump tolerance also catches 10th/11th-semitone jumps (delayed ~45 ms, conservative).
- `writtenToConcertMidi` is only used by tests (symmetric domain helper).
- Pre-existing duplicated load logic in mount effect; pre-existing tuner freeze between phase `done` and `finish()` completing `saveResult()`.

### Plan

**Files**

- Create `src/audioEngine.ts` — audio engine owning microphone permission states, `getUserMedia`, `AudioContext`/analyser creation, cleanup/dispose, and the existing take recording (start/stop Blob) so Task 2 runner and evaluation keep working on the same context.
- Create `src/tuner.ts` — pure tuner logic: confidence gate, smoothing window with median, octave-jump suppression (median + sustained change), stale/unreliable timeout, display derivation for written/concert.
- Create `src/tuner.test.ts` — tests for smoothing, confidence gate, octave-jump suppression, unreliable timeout, written/concert transposition and spelling.
- Modify `src/audio.ts` — parameterize A4 reference (`hzToPitch(hz, a4Hz = 440)`), flat-friendly naming, keep existing tests passing.
- Modify `src/domain.ts` / `src/domain.test.ts` — add `midiToSpelling(midi)` (trumpet flat convention) and written/concert MIDI transposition helper if not already present; reuse `spellingLabel`.
- Modify `src/App.tsx` — use `AudioEngine` for mic/permission/recording; tuner display from tuner tracker; explicit unreliable "—" state distinct from out-of-tune; note/octave, frequency, cents, sharp/flat indicator, needle; mic status + denial/unavailable explanation + retry path; separate mic error channel from exercise error.
- Modify `src/style.css` — tuner reliability/indicator/mic-help styles (desktop only).
- Possibly update `src/audio.test.ts` for A4 parameter and spelling.

**Design**

- Permission states: `off | requesting | on | denied | unavailable | error`; denied (`NotAllowedError`/`SecurityError`) gets an explanation + recovery instructions (browser site settings) and retry button; unavailable (`NotFoundError`) explains no mic found; engine guards against duplicate in-flight requests and cleans up partial resources; unmount disposes tracks/context.
- Tuner accuracy: `detectPitch` stays YIN with clarity/RMS gates; tuner tracker requires clarity above threshold, smooths over recent confident samples (~5-frame median / ~250 ms), rejects brief octave glitches, and goes to unreliable ("—") when no confident sample within ~300 ms. Vibrato remains readable; unreliable is visually distinct from out-of-tune (no centered needle, muted styling, "—").
- Display: measured frequency always concert Hz; cents from one measurement; written mode shows concert MIDI + 2 semitones with flat-friendly spelling (concert B♭3 → written C4), same cents and frequency; footer keeps A4 = 440 Hz.
- Tuner stays live whenever mic is on, including between/after takes; during a take the existing running loop feeds the same tracker (evaluation sampling/onsets/clock left untouched).
- Mic errors live in their own state/message, not the exercise/restart error string.
- Written/concert toggle remains disabled during count-in/playing as today.

**Tests**

- A4 parameter: 440/442 reference, cents unchanged by display mode; spelling all 12 pitch classes in flat convention; written = concert + 2 semitones.
- Tracker: low-clarity sample rejected; median smoothing reduces jitter; single/double octave glitch does not change displayed note; sustained new note switches; stale -> unreliable; reliable out-of-tune remains reliable.
- Existing audio/domain/runner/metronome tests stay green.

**Risks / decisions**

- Real microphone/pitch behaviour is manual (test script), synthetic signals in tests only.
- Keep Task 2 metronome/runner untouched on the shared AudioContext; engine rework must preserve `start`/`finish`/recording behavior.
- A4 = 440 Hz is the fixed reference for v1 (`hzToPitch` accepts an optional override for tests/future config).
- IN TUNE indicator uses ±5 cents; exercise scoring thresholds (15/35) are separate and untouched.
- No new deps; no Task 4+ onset/evaluation changes; formatting handled by pre-commit hook per AGENTS.md.

**User feedback round 2 (real trumpet):** mic denied detection + Try again worked well. Tuner works but is unstable — especially lower notes get displayed briefly then revert to "Listening…" while a note is clearly held (not systematic; sometimes holds). Also struggles unless the trumpet is held right up to the mic; headset mic at normal distance should pick up the trumpet. User agreed to fix most reviewer nit/minors too.

**Fix (`3b91ee4`):**

- Root causes: YIN CMND threshold 0.16 required clarity ≥ ~0.84 before the tracker's separate 0.8 gate; 300 ms stale timeout + no confidence refresh on octave-suppressed frames; `fftSize` 2048, RMS gate 0.008, and no pre-analysis gain for quiet set-back/headset mics.
- `src/audio.ts`: YIN CMND threshold 0.3, shared `PITCH_CLARITY_THRESHOLD = 0.7`, exported frequency range 130–1100 Hz, RMS gate 0.003, loop-boundary fix.
- `src/audioEngine.ts`: fixed 3× `GainNode` between source and analyser (raw stream still feeds MediaRecorder), `fftSize = 4096`, gain cleanup in dispose; `stopRecording()` handles `inactive` (null) and `paused`.
- `src/tuner.ts`: clarity/frequency gates aligned with detector (no double stricter gate), stale timeout 600 ms, octave tolerance ±0.75 semitones (major 7th leap not delayed), stale-gap reset, confident octave-suppressed frames refresh confidence time, confirmed octave change resets window/candidate.
- `src/App.tsx` / `src/style.css`: Start button disabled `REQUESTING MIC…` while requesting; tuner caption state-specific (`MIC OFF/DENIED/UNAVAILABLE/ERROR`, `REQUESTING MIC…`, `WAITING FOR SIGNAL`); needle green band aligned to ±5 cents (45.5–54.5%).
- `src/domain.ts`: removed unused `writtenToConcertMidi`.
- Tests: lower-register 165/233 Hz, harmonic-rich tones, quiet low-frequency acceptance, noise rejection; tracker intermittent frames / 600 ms stale boundary / octave confidence refresh / major-7th leap; audioEngine fakes for duplicate requests, graph/gain/fft setup, partial cleanup, permission rejection, dispose idempotency, dispose-while-pending, stopRecording edges. Total 65 tests.
- Verification: `npm test` 65/65 pass, `npm run build` pass, `npm run lint` clean, `git diff --check` clean. `graphify update .` rebuilt (322 nodes, 503 edges).
- Still manual: live trumpet/headset calibration; fixed 3× gain and 0.3 YIN threshold may need small real-device tuning for unusually quiet/noisy headsets. Pre-existing duplicated App load logic and save-time freeze left untouched.

**Sensitivity follow-up (`3b91ee4` → next commit):** user asked for a further ~50–75% sensitivity step after real testing. Calibration: `ANALYSIS_GAIN` 3 → 4.5, `MIN_RMS` 0.003 → 0.0018 (combined pre-gain threshold 0.001 → 0.0004), `YIN_CMND_THRESHOLD` 0.3 → 0.35, `PITCH_CLARITY_THRESHOLD` 0.7 → 0.65 (aligned), `ANALYSER_FFT_SIZE` named 4096. Tracker constants exported with tradeoff comments. Noise rejection still has margin in synthetic tests (white-noise CMND ~0.95, noise-dominated tone ~0.77 vs 0.35 threshold). 65 tests pass, build/lint clean. Calibration knobs now exported/documented at `src/audio.ts` (YIN_CMND_THRESHOLD, PITCH_CLARITY_THRESHOLD, MIN_RMS, MIN/MAX_PITCH_FREQUENCY_HZ), `src/audioEngine.ts` (ANALYSIS_GAIN, ANALYSER_FFT_SIZE), `src/tuner.ts` (SMOOTHING_WINDOW, WINDOW_MAX_AGE_MS, STALE_TIMEOUT_MS, OCTAVE_JUMP_TOLERANCE_SEMITONES, OCTAVE_JUMP_CONFIRM_FRAMES, IN_TUNE_CENTS).

**Final manual calibration & acceptance (`9189d9f`):** user tuned the detection constants directly during manual testing — final values: `YIN_CMND_THRESHOLD = 0.45`, `PITCH_CLARITY_THRESHOLD = 0.55`, `MIN_RMS = 0.0010` (`src/audio.ts`), `ANALYSIS_GAIN = 9.0` (`src/audioEngine.ts`). Tuner detection accepted as good enough for now; quiet low notes can still occasionally cut off when the player gets very quiet. Committed the constants (65 tests, build, lint, `git diff --check` pass; `graphify update .` run). Task 3 accepted by user. Documented deferred calibration follow-up in `docs/spec/vertical-slice-tasks.md` (Task 3 section and Deferred scope): revisit fine-tuning `ANALYSIS_GAIN`, `MIN_RMS`, `YIN_CMND_THRESHOLD`, `PITCH_CLARITY_THRESHOLD`, `STALE_TIMEOUT_MS`, smoothing and octave-suppression constants later with more real trumpet/headset/room data.
