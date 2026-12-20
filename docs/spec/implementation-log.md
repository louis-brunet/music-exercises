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

## Task 4 — Rhythm capture + evaluation

**Status:** accepted by user after manual trumpet/headset testing; fine-tuning of the custom analysis pipeline deferred for later (see calibration note in `vertical-slice-tasks.md`).

**Commits (on `main`):**

- `1f7f855` docs: add task 4 rhythm capture and evaluation plan
- `d03f75e` task 4: add take capture stream and rhythm evaluator
- `78e3e65` task 4: capture take stream and evaluate rhythm on finish
- `95b9e9b` task 4: address review nits and suppress sustained vibrato flux retriggers
- docs commit recording this update

**Files changed:**

- New: `src/take.ts`, `src/take.test.ts`, `src/rhythm.ts`, `src/rhythm.test.ts`
- Modified: `src/App.tsx`, `src/storage.ts`, `src/style.css`

**Implementation decisions / deviations:**

- `detectOnsets` adds a rising-edge condition on the combined rise test so one sustained attack cannot emit a second onset once the rolling median RMS baseline adapts past the refractory window.
- Flux baseline uses the peak previous flux within the baseline window (not the median) after a sustained vibrato flux fixture triggered 7 false extra onsets; repeated vibrato/beating spikes now suppress each other. Tradeoff: a prior loud flux transient within 300 ms can mask a very early next legato note; baseline window stays below the fastest beat (333 ms at 180 BPM). Constants exported with tradeoff comments.
- `SpectralFluxMeter` uses a reused `Float64Array` previous-magnitude buffer to avoid float32 round-trip noise; bins up to 8 kHz; first frame returns 0.
- Frame capture in App: every rAF tick reads time-domain buffer once for short RMS + frequency data for flux; pitch analysis at `PITCH_ANALYSIS_INTERVAL_MS` (45 ms) feeds the tuner tracker unchanged and attaches `PitchObservation | null` to that frame; frame `timeMs` relative to exercise start; capture starts after run origin through trailing rest; reset in `start()`.
- `finish()` runs `detectOnsets` + `evaluateRhythm` synchronously on a copy of captured frames before awaiting `stopRecording()`; rows keep Task 4 pitch semantics, rhythm from evaluator (`'missing'` status with null onset), averages over non-null measurements (`null` if none; no 999 sentinels), `allGreen` requires every expected note green both dimensions; extras stored in `Result.extraOnsetsMs` rounded.
- Results UI minimal observability: missing status styling, extra-notes summary (count + times relative to exercise start), nullable averages shown as `—`, `'missing'` maps to red score mark; debug toggle/readout (live latest confident pitch/clarity/RMS/flux at analysis cadence; post-finish onset assignments/deviations/extras).
- Idle tuner loop uses `PITCH_ANALYSIS_INTERVAL_MS` constant; live debug retains latest confident pitch between analysis ticks.

**Verification:**

- `npm test`: 8 files, 101 tests pass (65 existing + 36 new).
- `npm run build`: pass (only VexFlow >500 kB chunk warning).
- `npm run lint`: clean.
- `git diff --check`: clean.
- `graphify update .`: rebuilt.
- Browser (`browse` MCP, Chrome): app renders, debug toggle present and switches, "No capture yet." before a take, console clean; live mic/take/results/threshold calibration left for user manual test (no mic permission changes).

**Review:** fresh reviewer found no blockers or majors. Minor/nit findings:

- Confirmation accepts any confident pitch in `[candidate, candidate + 180 ms]`, including a previous sustained note still sounding, so an energy/flux bump during a held note can become an extra; isolated noise without pitch is rejected. Calibration risk to watch.
- Flux/energy detector defaults need real-trumpet calibration; vibrato spikes slower than 300 ms could still retrigger; prior loud flux transient within 300 ms can mask an early legato note.
- Legato repeated same-pitch notes at constant loudness are not reliably detected (no adjacent repeated pitch in C major scale).
- rAF cadence (~16 ms granularity) and background-tab throttling limit timing; no AudioWorklet/worker yet.
- Input latency may push accurate playing toward orange/red until explicit calibration offset (`latencyOffsetMs`, default 0) is configured; no silent shift.
- Residual minor: `extraOnsetsMs` shown in results summary only (Task 6 will expand); debug updates at pitch cadence.
- Fixed in `95b9e9b`: shared interval constant, retained debug pitch, flux-retrigger hardening + unsorted/extreme-tempo tests, detection before recording await.

### Plan

**Locked decisions**

- Missing-note grace: half a beat past the expected onset, then missing. A missing note is never replaced by a later note's onset and stays in the evaluated count.
- Rhythm thresholds: `|deviation| <= 40 ms` green, `> 40` and `<= 100` orange, `> 100` red. Inclusive boundaries exactly as specified; classify the millisecond-rounded deviation so the displayed value and status always agree.
- Input latency: do not silently shift timings. Deviations stay truthful to the count-in clock. Expose an explicit optional `latencyOffsetMs` (default `0`; positive = detected audio is late, so it is subtracted from detected onset times) in the evaluator options for a future calibration step. No calibration UI in Task 4; calibration flow is deferred.
- Rhythm is independent of pitch: classification never depends on the played pitch. Pitch confirmation only guards against noise/non-note sounds; a confident wrong pitch still confirms a rhythmic onset. Existing pitch rows (median cents, 15/35 thresholds, statuses) keep working as today for Task 4.
- Capture, then evaluate: capture timestamped frames/detections on the audio clock during the take; run pure onset detection and a pure rhythm evaluator after finish. Replay fixtures cover on-time, early, late, missing, and extra.
- Extras are flagged in results and never affect personal-best eligibility in v1. Missing notes are not green, so they already prevent PB.

**Files**

- Create `src/take.ts` — captured take stream types, frame/observation shape, named capture constants, and pure helpers for short-window RMS and normalised spectral flux.
- Create `src/take.test.ts` — synthetic-buffer tests for the capture helpers.
- Create `src/rhythm.ts` — pure onset detection over captured frames, rhythm thresholds/classification, onset-to-expected-note assignment, missing/extra handling, latency offset option.
- Create `src/rhythm.test.ts` — threshold boundary tests, replay fixtures for the evaluator, synthetic frame-stream fixtures for onset detection.
- Modify `src/App.tsx` — capture frames during the take, remove the old `noteOnsets`/`noteSeen` beat-window onset logic, run `detectOnsets` + `evaluateRhythm` in `finish()`, build rows from evaluator output, remove `999` sentinels, keep PB/allGreen sane, minimal missing/extra display and optional minimal debug readout.
- Modify `src/storage.ts` — add optional `extraOnsetsMs?: number[]` to `Result`; allow `pitchAvg`/`rhythmAvg` to be `number | null` so an all-missing dimension is not a fake number.
- Modify `src/style.css` — style `.status-text.missing` and any minimal extra/debug summary using existing results/debug styles.
- Update this log after implementation; run `graphify update .` after code changes. No new dependencies.

**Capture stream and module boundaries**

- `src/take.ts` owns the captured observation stream shared by rhythm (Task 4) and pitch (Task 5). It does not own scoring rules.
  - `PitchObservation = { frequencyHz: number; midi: number; clarity: number }` (concert domain; `midi` is the unrounded `hzToPitch` MIDI).
  - `TakeFrame = { timeMs: number; rms: number; flux: number; pitch: PitchObservation | null }`.
  - `TakeStream = { frames: TakeFrame[] }`.
  - `timeMs` is milliseconds on the `AudioContext.currentTime` clock relative to exercise start: `0` is the expected onset of beat 0 (the first exercise note), negative during the count-in, positive through notes and trailing rest. It is the same basis as `expectedOnsetMs(event, exercise, tempoBpm)` and `plan.displayOnsetsMs - plan.exerciseStartMs`, so evaluators and fixtures do not need to know the count-in length. Capture starts at run start (count-in beat 0) and runs through the trailing rest until finish; pre-origin lead frames are omitted.
  - One audio clock only: frame time is computed from `ctx.currentTime` and `originSecRef`/`plan.exerciseStartMs`; rAF timestamps are never used for timing.
- Capture helpers in `take.ts` (pure, unit-tested):
  - Short-window RMS over the tail of the analyser time-domain buffer: `ONSET_RMS_WINDOW_SAMPLES = 1024` (~21 ms at 48 kHz), so the energy sample reflects the recent audio rather than the whole 4096-sample (~85 ms) buffer. Constant named/exported with a trade-off comment.
  - Spectral flux from `analyser.getFloatFrequencyData` over bins up to `ONSET_FLUX_MAX_HZ = 8000` (trumpet harmonics; ignores ultrasonic noise and saves work). Convert dB bins to linear magnitudes, compute normalised positive change `sum(max(0, cur - prev)) / (sum(cur) + sum(prev) + epsilon)` (bounded 0..1, self-scaling with volume); first frame returns 0 and initialises the previous spectrum so no spurious onset is created. One previous-magnitude buffer reused per take, no per-frame allocations.
- Capture cadence in `App.tsx`'s existing running loop (count-in and playing, including trailing rest):
  - Every rAF tick (~16 ms): read the analyser time-domain buffer once, compute `rms`; read frequency data and compute `flux`; append a `TakeFrame` with `pitch: null` unless a pitch analysis is due this tick.
  - Pitch analysis stays throttled to the existing ~45 ms interval (`PITCH_ANALYSIS_INTERVAL_MS = 45`, named) and still runs YIN `detectPitch` over the full 4096-sample buffer, feeding the existing tuner tracker with the same inputs so tuner behaviour/cadence is unchanged. When due, store the detection in that frame's `pitch` field (or `null` when `detectPitch` returns null). Pitch is used for confirmation and later Task 5 scoring, never for the onset timestamp.
- Timing resolution and trade-offs: the ±40 ms green band is tight relative to the old 45 ms pitch cadence and 4096-sample window, so onset timing comes from the ~16 ms energy/flux frames with a ~21 ms RMS tail window, while YIN stays at 45 ms/4096 for pitch accuracy and CPU. Expected per-frame timing noise is roughly one rAF frame plus window smear; no interpolation or magic subtraction is applied. Pitch confirmation has three analysis opportunities within ~150 ms after a rise. CPU cost is one extra buffer read, a 1024-sample RMS, and a limited-band flux per tick plus the existing YIN cadence; still no AudioWorklet/worker/new dependency. Memory is ~60 frames/s × 12 s (~720 small objects); raw audio samples are not stored (the existing `MediaRecorder` Blob is unchanged).
- Pure post-take detection is intentional: frames carry raw signal features + detections; `detectOnsets` runs over them after finish, so onset behaviour is replayable/testable without synthesising microphone audio in product code. Task 5 can reuse the exact same `TakeStream` (frame pitch observations inside each note window) without changing capture.

**Onset detection (`src/rhythm.ts`, pure)**

- Signature: `detectOnsets(frames: TakeFrame[], options?: OnsetDetectionOptions): DetectedOnset[]` where `DetectedOnset = { timeMs: number }` (same exercise-start-relative audio-clock basis). Options/thresholds have exported named defaults (starting values below, tuned as needed during manual trumpet testing, mirroring Task 3's calibration style).
- Starting defaults (all exported, commented with raise/lower trade-offs):
  - `ONSET_RMS_FLOOR = MIN_RMS` (reuse the post-gain floor scale from `audio.ts`; adaptive baseline handles room noise above it).
  - `ONSET_BASELINE_WINDOW_MS = 300`, `ONSET_RMS_RISE_RATIO = 2.5`, `ONSET_FLUX_FLOOR = 0.02`, `ONSET_FLUX_RISE_RATIO = 3`.
  - `PITCH_CONFIRM_MS = 180`, `ONSET_REFRACTORY_MS = 120` (minimum gap; below the 333 ms beat at 180 BPM).
- Algorithm:
  1. For each frame, compute rolling baselines as medians of previous frames within `ONSET_BASELINE_WINDOW_MS` (exclude the current frame; if there is no history, do not trigger).
  2. Raw candidate when either:
     - energy rise: `rms >= max(ONSET_RMS_FLOOR, baselineRms * ONSET_RMS_RISE_RATIO)`; or
     - spectral-flux rise: `rms >= ONSET_RMS_FLOOR` and `flux >= max(ONSET_FLUX_FLOOR, baselineFlux * ONSET_FLUX_RISE_RATIO)`.
       Energy catches normal tongued attacks from quiet; flux catches legato/pitch transitions where total loudness stays high without a silence gap.
  3. Confirm each candidate by pitch: accept only if some frame in `[candidate.timeMs, candidate.timeMs + PITCH_CONFIRM_MS]` has a non-null `pitch` (confident YIN detection within the existing frequency/clarity gates). Do not check it against the expected note — a wrong pitch still counts as a rhythmic onset. Reject candidates with no confident pitch in the window (noise clicks, taps, room bumps).
  4. Hysteresis/refractory: sort confirmed candidates and keep the earliest, dropping any within `ONSET_REFRACTORY_MS` of the kept onset. This suppresses duplicate rising frames from one attack. Sustained note tails/bleed produce no fresh rise relative to the adapted baseline and no flux spike, so they do not create onsets.
  5. Onset timestamp is the raw candidate frame's audio-clock time of the energy/flux rise (not the later first confident pitch). No hidden fixed shift is subtracted; latency handling belongs only to the evaluator's explicit offset.
- This replaces the old "first detected pitch in the current beat window" (`floor(elapsed/beatMs)` + `noteOnsets[idx]`) behaviour entirely; detection is not tied to expected beat windows and can therefore report late, missing, and extra onsets truthfully.
- Known v1 limitations to note in comments/plan: a legato repeated same-pitch note at constant loudness (no energy rise, little flux change) is not reliably detected; the C major scale has no adjacent repeated pitch. Strong vibrato could produce flux spikes; adaptive baseline, ratio, refractory, and pitch confirmation are the guards and thresholds are calibrated manually. Background-tab rAF throttling pauses frames (existing architecture limitation; AudioWorklet is deferred).

**Rhythm evaluator (`src/rhythm.ts`, pure)**

- Signature:

  ```ts
  evaluateRhythm(
    exercise: Exercise,
    onsets: DetectedOnset[], // exercise-start-relative ms, same clock as TakeFrame.timeMs
    tempoBpm = exercise.tempoBpm,
    options?: { latencyOffsetMs?: number }, // default 0
  ): RhythmEvaluation
  ```

  `expectedOnsetMs(event, exercise, tempoBpm)` supplies every expected time (no `index * beatMs`, no fixed `/15`/note count assumptions); `beatDurationMs(exercise, tempoBpm)` supplies the beat for grace. Tests can pass a custom exercise/tempo/event onset schedule.

- Types: `RhythmStatus = 'green' | 'orange' | 'red' | 'missing'`; `RhythmNoteResult = { onsetMs: number | null; rawOnsetTimeMs: number | null; status: RhythmStatus }`; `RhythmEvaluation = { notes: RhythmNoteResult[]; extraOnsetsMs: number[] }`. `onsetMs` is the signed deviation `detected - expected` (positive = late, negative = early), rounded to whole milliseconds after applying latency offset; `rawOnsetTimeMs` is the unadjusted detected onset time relative to exercise start (null when missing) for debug/replay; `extraOnsetsMs` lists latency-adjusted onset times (relative to exercise start) not assigned to any expected note.
- Classification constants: `RHYTHM_GREEN_MS = 40`, `RHYTHM_ORANGE_MS = 100`, `MISSING_GRACE_BEATS = 0.5`; helper classifies `abs(roundedDeviation) <= 40` green, `<= 100` orange, else red.
- Assignment honoring half-beat grace:
  - `halfBeatMs = beatDurationMs(exercise, tempoBpm) * MISSING_GRACE_BEATS`.
  - Apply latency offset first: `adjusted = onset.timeMs - latencyOffsetMs`.
  - Expected note i owns the half-open window `[expected_i - halfBeatMs, expected_i + halfBeatMs)`. At exact `expected_i + halfBeatMs` the grace is over: the note cannot claim that onset. The half-open boundary keeps adjacent quarter-note windows disjoint and deterministic. If future exercises have expected notes closer than a beat, assign an onset to the nearest expected window (smallest absolute deviation, tie to the later expected note).
  - Within each note's window, pick the nearest onset to expected (tie: earliest). That onset becomes the assigned onset; any other onset inside the same window is an extra.
  - An expected note with no assigned onset is `'missing'` (`onsetMs: null`, `rawOnsetTimeMs: null`) and stays in `notes`/the evaluated count. It cannot steal a later note's onset: a skipped note's slot has no onset in its window, and the next note's on-time or slightly-early onset inside the next window goes to that next note.
  - Every onset not assigned to an expected note is in `extraOnsetsMs` sorted by time: additional onsets in one window, onsets before the first window (including count-in if any), onsets in gaps (for non-contiguous custom schedules), and onsets in/after the last note's window or trailing rest.
- No `999`/sentinel arithmetic inside evaluation; aggregates are built by callers from non-null measurements and `exercise.events.length`.

**App wiring**

- Refs/state: replace `noteOnsets`/`noteSeen` with `takeFrames = useRef<TakeFrame[]>([])`; keep `noteSamples` for Task 4 pitch rows. Keep `lastAnalysis` throttling (or named interval constant) and tuner tracker updates unchanged.
- `start()`: reset `takeFrames.current = []` alongside `noteSamples`; keep plan/origin/metronome/recording setup, count-in, tuner reset, debug reset, and `startRecording()` unchanged.
- Running rAF loop (`countin` and `playing`, including trailing rest):
  - Keep runner phase/active/count/highlight/finish logic and `ctx.currentTime` clock untouched.
  - Each tick, capture one frame: compute `timeMs = (ctx.currentTime - originSecRef.current) * 1000 - plan.exerciseStartMs` (skip if before run start), read time-domain buffer, compute short RMS; update flux meter and compute flux; on the 45 ms pitch-analysis tick call `detectPitch`, convert to `PitchObservation | null`, update the tuner tracker exactly as today (both count-in and playing/trailing rest so tuner stays live), and attach the detection to this frame. Non-pitch ticks store `pitch: null`.
  - Keep existing pitch sampling condition (`runner.phase === 'playing' && elapsedMs < plan.notesEndMs && idx in range`) and restart-on-mistake check unchanged for Task 4; only feed `noteSamples`/restart logic on analysis ticks when detected.
- `finish()`:
  - Cancel rAF / stop metronome / stop recording as today; read the captured frames synchronously (copy/reset after) and stop appending frames.
  - Run `const onsets = detectOnsets(frames); const rhythm = evaluateRhythm(C_MAJOR_SCALE, onsets, tempo)` (exercise constant is the current `C_MAJOR_SCALE`).
  - Build each note row from `events[i]`: keep target/played/cents/pitchStatus exactly as today (pitch median from `noteSamples`, `cents === null ? 'red' : status(abs(cents), 15, 35)`); replace rhythm fields with `onsetMs: rhythm.notes[i].onsetMs`, `rhythmStatus: rhythm.notes[i].status` (so missing is `'missing'` with null onset, not a numeric sentinel). `played` derivation unchanged for Task 4.
  - Remove `999` sentinels: `pitchAvg` = rounded mean of `abs(cents)` over non-null rows, else `null`; `rhythmAvg` = rounded mean of `abs(onsetMs)` over non-null rows, else `null`. `noteCount = events.length`; `pitchGreen`/`rhythmGreen` count green rows; `allGreen` requires every row green in both dimensions (missing is not green; extras do not affect `allGreen`/PB/`saveResult`).
  - Persist `extraOnsetsMs: rhythm.extraOnsetsMs.map(Math.round)` in `Result`; save/load/UI flow unchanged otherwise (`saveResult` PB rule stays allGreen + higher tempo). Passing tempo state matches the plan because tempo is disabled while running; plan built with same tempo.
- Results UI (minimal Task 4 observability, not Task 6):
  - Table keeps existing columns; missing rhythm status displays `missing` (styled `.status-text.missing`) and onset shows `—`. Fix score `marks` mapping so `rhythmStatus === 'missing'` counts as red (currently would fall through to orange) while keeping merged marks until Task 6 separates them.
  - Add a minimal extra-note summary near the note results: count `Extra notes: N` and, when present, offset times in ms relative to exercise start (`extraOnsetsMs`), so the manual test can observe flagged extras. Do not build Task 6 KPIs/annotated-score redesign.
  - Handle nullable averages in the existing KPI tiles by showing `—` when null (legacy stored numeric records still render).
- Debug panel recommendation: add a minimal toggle (plain existing debug styles, no new polish) because Task 4 manual verification and RMS/flux calibration need visibility. During the take show latest confident raw pitch/note, clarity, and current/last frame RMS/flux; after finish show detected onsets with assigned expected note index + deviation or `extra`. Keep updates at the existing pitch-analysis cadence or a small throttle (do not re-render at 60 fps for debug); Task 6/UI polish can restyle/expand it. If scope must stay tighter, this debug readout is the one piece to defer, but then calibrating detector thresholds relies only on results/fixture iteration.
- Do not alter Task 2 metronome/click/clock/highlight/finish behaviour, tuner display/cadence, audio engine gain/analyser setup, or Task 5 pitch scoring semantics.

**Storage compatibility**

- `Result.notes[].rhythmStatus` stays `string` and may now contain `'missing'`; `onsetMs` remains `number | null`.
- Add optional `extraOnsetsMs?: number[]` (ms relative to exercise start, rounded). Old stored results without it load fine; UI treats `undefined` as none.
- Change `pitchAvg`/`rhythmAvg` to `number | null` (old numeric records remain valid); no IndexedDB schema version bump/migration needed.
- `saveResult`/PB unchanged; extras are metadata only.

**Tests and replay fixtures**

- `src/rhythm.test.ts` evaluator tests:
  - Exact thresholds: deviations `-40`, `+40` green; `+41`, `-41`, `+100`, `-100` orange; `+101`, `-101` red (plus exact boundary tests for the classifier). Test positive = late and negative = early signs and values.
  - Replay fixtures (explicit timestamped onset lists + exercise/tempo + expected `notes`/`extraOnsetsMs`): all 15 on time; early/late mixes with expected deviations/statuses; one skipped note → missing, null onset, still length `events.length`, not counted green; missing-not-replaced fixture (skipped note i, next note i+1 at its expected time and slightly early within i+1's window → i missing, i+1 gets its own deviation); exact half-beat boundary onset at `expected_i + halfBeatMs` does not fill note i; multiple onsets in one window (nearest assigned, other extra); onset in trailing rest/outside first window/gap → extra; wrong pitch is irrelevant to the pure evaluator (rhythm-only input); silence/empty onset list → all missing, no extras; latency offset default 0 (onset at +50 gives +50 orange) and explicit `latencyOffsetMs` (e.g. 50 turns +50 into 0 green while `rawOnsetTimeMs` stays 50); tempo variation (120 BPM beat 500 ms, half-beat 250 ms) and custom event `onsetBeats` schedule / shorter custom exercise proving expected times come from `expectedOnsetMs` and counts from event length, not `index * beatMs` or 15.
  - Aggregate helper/behavior if extracted: averages exclude nulls and return null when none; no 999.
- `src/rhythm.test.ts` onset-detector tests over synthetic frame streams (no audio playback): clean attack at time t with confident pitch arriving ~90 ms later emits onset at t (not pitch time); wrong-pitch confirmed detection still emits; energy rise without pitch within `PITCH_CONFIRM_MS` rejected; noise spike with no pitch rejected; legato/constant-energy flux rise with pitch emits; sustained steady tails/no rise do not retrigger; duplicate rise frames inside refractory merge to earliest; second note after refractory emits; low-level noise floor produces no onsets; onset list sorted; negative/count-in timestamps preserved. Use fixture values with margin around exported defaults, or pass explicit detector option overrides for algorithm-behavior tests so manual constant tuning doesn't make them brittle.
- `src/take.test.ts`: tail RMS uses only the last window samples and returns 0 for silence; flux meter returns 0 for first/identical spectra, positive normalised change for spectral change, ignores bins above 8 kHz, and behaves with dB-to-linear conversion.
- Existing 65 tests stay green unchanged. Add/adjust no DOM harness.

**Implementation steps (ordered)**

1. Add `src/take.ts` + `src/take.test.ts` (types, constants, captured frame helpers).
2. Add `src/rhythm.ts` + `src/rhythm.test.ts` (detector, evaluator, fixtures, boundaries).
3. Extend `src/storage.ts` (`extraOnsetsMs?`, nullable averages).
4. Wire `src/App.tsx` capture loop, reset/start, finish evaluation, rows/aggregates/allGreen/marks, minimal results UI + optional minimal debug panel; add minimal `src/style.css` classes.
5. Run `npm test`, `npm run build`, `npm run lint`, `git diff --check`; run `graphify update .`; perform manual browser/trumpet test script and tune named onset constants if needed; record verification/decisions in this log.

**Manual test script validation**

1. Play on time at 100 BPM: deviations near 0, statuses green/orange around expected timing; debug/results show detected onsets near each expected note; extras 0. Note observed input latency rather than expecting 0 if hardware is late; no silent shift is applied.
2. Deliberately play early then late: negative deviations for early, positive for late, magnitude roughly matching; statuses follow 40/100 ms bands (red for >100 ms, early/late included).
3. Skip a note: row shows `missing`, onset `—`, still part of the evaluated total (15 events for C major), not green, attempt not PB-eligible. Verify missing is not replaced by the next note's onset (next note keeps its own deviation).
4. Add an extra note during a beat and/or in the trailing rest: results show extra-notes count/list; per-note rows unaffected; extra does not make the attempt fail PB by itself (though missing/non-green notes still do).
5. Play the right time with a wrong pitch: rhythm is still green/classified independently; pitch row shows red/wrong as before (Task 4 pitch behavior unchanged).
6. Change tempo to 120 BPM before starting: count-in/clicks/highlight/finish still correct; deviations use the 500 ms beat and 250 ms half-beat windows; expected onset schedule follows the tempo.
7. Confirm tuner remains live through count-in/trailing rest, metronome toggle still works, manual and auto finish work, console clean; `npm test` runs all replay/detector/helper tests, `npm run build`/`npm run lint` pass.

**Risks / deferred**

- Onset detector thresholds (RMS ratio/floor, flux ratio/floor, baseline window, pitch confirmation window, refractory) are starting defaults and likely need manual trumpet/headset calibration similar to Task 3; they are exported/named for tuning. Pitch confirmation depends on the Task 3 YIN/clarity gates; quiet attacks may delay/lose confirmation.
- Input latency can exceed 40 ms on real hardware; deviations remain truthful and `latencyOffsetMs` defaults to 0 until a calibration flow exists (explicitly deferred; no UI in Task 4).
- rAF cadence introduces ~16 ms sampling granularity plus short-window smear; background tabs pause rAF (AudioWorklet/worker deferred). No interpolation/hidden offset is added.
- Legato repeated same-pitch notes at constant loudness are not reliably detected by energy/flux; strong vibrato/noise may need threshold tuning. Advanced grace-note/extra-note handling is deferred (v1 flags extras, no PB penalty).
- Manual finish mid-take evaluates the partial capture; unplayed expected notes become missing. Old stored results remain compatible via optional/nullable fields.

**Open questions**

- None blocking for the locked scope. Recommended default for the one UI decision: include the minimal debug toggle/readout in Task 4 (raw pitch/clarity, RMS/flux, detected onset/assignment list) to support calibration and manual verification; it can be deferred if a tighter diff is preferred.
- Onset detection defaults are expected to be tuned after real trumpet testing; calibration of an input-latency offset remains deferred to a future calibration flow.

**User feedback round 2 (real trumpet):** playing on time without tonguing hard — or fully slurring/legato — frequently came up as `missing`; tongued/staccato notes were picked up much better. Treated as Task 4 bug/calibration, not deferred.

**Fix (on soft/legato onset detection):**

- Root causes: energy path required 2.5× rise over 300 ms median baseline (inflated by previous note tail/room); flux floor 0.02 / 3× peak too strict for smooth slurs; 180 ms pitch confirmation too short for slow soft attacks; single combined rising edge could stay latched during sustained high flux.
- `src/rhythm.ts`: `ONSET_RMS_RISE_RATIO` 2.5 → 1.6 with lower-quartile energy baseline; `ONSET_FLUX_FLOOR` 0.02 → 0.006 for a pitch-change-confirmed legato path; added `ONSET_FLUX_CLEAR_FLOOR = 0.02` for the pitch-agnostic strong flux path; `ONSET_FLUX_RISE_RATIO` 3 → 2; `PITCH_CONFIRM_MS` 180 → 240; added `ONSET_PITCH_CHANGE_SEMITONES = 0.75` and `ONSET_PITCH_CHANGE_WINDOW_MS = 220`. Legato low-flux candidates require stable pitch change across pre/post medians (≥2 samples each, majority within 0.9 semitone to reject split windows/octave glitches); timestamp still comes from the flux-rise frame nearest the change, not first stabilised pitch. Strong path unchanged in structure (energy rise or clear flux rise over recent peak, rising edge + pitch confirmation).
- `src/rhythm.test.ts`: new fixtures for default-tuning soft attack over loud tail with slow pitch confirmation, smooth slurred half-step transition from low-flux hump, legato after sustained high-flux plateau, legato after oscillating high-flux vibrato, vibrato wobble + octave glitch no retrigger, late pitch beyond confirmation window rejected. Existing 101 tests remain green; total 107 tests.
- Verification: `npm test` 107/107 pass, `npm run build` pass, `npm run lint` clean, `git diff --check` clean, `graphify update .` rebuilt (386 nodes, 640 edges).
- Remaining risks: thresholds still calibration defaults needing real-trumpet validation; legato needs ≥2 confident pitch samples in pre/post windows (very quiet/slurred transitions with sparse pitch may still miss); same-pitch legato at constant loudness remains a limitation; patterned vibrato with flux stronger than the actual transition could anchor near a vibrato spike.

**User feedback round 3 & acceptance:** fully slurred notes are picked up much better (primary issue fixed); Task 4 accepted by the user for now, with fine-tuning of the custom analysis pipeline to be made later. User provided sample recordings in `data/recordings/` (`c_major_tongued.m4a`, `c_major_slurred.m4a`, `c_major_missing_notes.m4a`, `mismatched_rhythm.m4a`, headset mic, plus Windows `:Zone.Identifier` sidecars) for both the pYIN library spike and further app testing; folder gitignored, not committed. User also confirmed live low-latency exercise analysis / restart-on-mistake is a nice-to-have, not a hard requirement, and is open to removing it and using multiple libraries for different purposes (e.g. a tuner-specific pitch library if needed). Next: time-boxed `@audio/pitch-pyin` spike on the recordings.

## Audio library spike — `@audio/pitch-pyin` on real recordings

**Status:** complete; recommendation proposed, adoption decision pending with user. No repo changes from spike (scratch only in `/tmp/opencode/pyin-spike/`).

**Recordings (`data/recordings/`, gitignored):** four headset-mic M4A clips, 48 kHz stereo dual-mono, quiet levels (raw peak ~-34 to -37 dBFS, RMS ~-52 to -57 dBFS), decoded with ffmpeg-static to mono 48 kHz: `c_major_tongued` (11.84 s), `c_major_slurred` (11.90 s), `c_major_missing_notes` (11.78 s), `mismatched_rhythm` (9.96 s; random notes/timing, not the scale exercise per user). First takes with natural pitch/rhythm deviations — not assumed perfect.

**Package:** `@audio/pitch-pyin@2.1.0` MIT (+ `fourier-transform@2.8.0` MIT), pure ESM, no Node builtins, 12.8 KB min / 6.1 KB gzip in browser-worker esbuild bundle, TS types. API: `pyin(frame)` single-frame posterior (`{freq, clarity, candidates}`; gate on `clarity`, not normalized `candidates[0].prob`), `track(samples, opts)` HMM f0 track, `notes(samples, opts)` offline monophonic `{time, duration, freq, midi, clarity}` (midi hardcodes A4=440; use `freq` for tuning/spelling). Canonical exercise opts: `{fs: 48000, minFreq: 130, maxFreq: 1100, frameSize: 2048}`, default hop (~5.8 ms), default lag 4096, minDuration 0.1. Processing ~0.20–0.25 s per 12 s clip in Node (~50× realtime); Web Worker viable. Gain-invariant (native level vs gain 9 identical output).

**pYIN results on clips:**

- `c_major_tongued`: 15/15 notes, no fragments/extras/misses; all expectable concert B♭ major MIDI classes; cents real intonation (e.g. -44¢ on D4, -50¢ on A4); inferred beat 0.604 s (99.3 BPM), residuals within ±67 ms except last note +206 ms.
- `c_major_slurred`: 15/15 notes, legato segmentation correct with canonical opts; soft/breathy C4 #14 clarity 0.49 (parameter-sensitive: frameSize 1024/hop 240 split it, hop 480 merged notes; do not hard-filter clarity >0.5); beat 0.595 s, residuals ±86 ms.
- `c_major_missing_notes`: 9 notes detected; inferred missing indices 5–10 (G4, A4, B♭4, A4, G4, F4) exactly 6 missing, none invented, gap unvoiced.
- `mismatched_rhythm`: 15 arbitrary notes detected across 1.23–8.43 s with pitch glides/short fragments reflecting random notes/timing; no grid fit (as expected).

**Current custom pipeline emulated on same clips:** `detectOnsets` produced 24/21/12/17 onsets vs pYIN 15/15/9/15 notes; matched pYIN ±120 ms all scale notes but with many extras (tongued 9, slurred 6, missing 3; pYIN 0 extras on all scale clips). Main cause of custom extras: raw custom YIN octave errors (e.g. C4→C5, B♭3→B♭4) and scoop/flat notes crossing 0.75-semitone pitch-change threshold inside sustained notes. Custom non-octave pitch median agrees with pYIN within ~0–6¢, but raw `TakeFrame.pitch`/`noteSamples` bypass `TunerTracker` octave suppression → octave errors could be >1000¢ on ~4/39 note rows. Custom onset timing vs matched pYIN note starts roughly -60 to +40 ms (mixed, not ground truth). Custom `SpectralFluxMeter`/onset thresholds also showed gain sensitivity at native level.

**Live tuner implication:** pYIN single-frame (on latest 2048-sample slice of analyser buffer, `{fs:48000, minFreq:130, maxFreq:1100}`) is ~0.05–0.07 ms/frame (~10–25× faster than current YIN 4096 ~1.5 ms/frame) with far fewer octave errors (e.g. tongued 1 octave vs 23; slurred 0 vs 10). Noise/silence clarity ~0.01 vs clean ~1.0 → gate on clarity + RMS floor; keep `TunerTracker` smoothing/stale/display. No separate `pitchy` dependency needed unless real-app tuner issues appear.

**Recommendation:** adopt pYIN offline for exercise note/onset + pitch analysis (replace custom `detectOnsets` and raw per-note pitch sampling; keep custom expected-note assignment/grace windows, 40/100 ms and 15/35¢ thresholds, missing/extra handling, latency offset, A4/spelling/transposition, PB/storage/results) and use pYIN single-frame as the tuner pitch estimator. Keep scoring/domain logic custom; keep old custom pipeline as fallback/tests until validated in-app. Raw PCM capture needed for offline pYIN: AudioWorklet raw mono Float32 (preferred, deterministic) or decode MediaRecorder blob via `decodeAudioData` (codec risk); do not apply gain 9 to pYIN input. Run pYIN in a Web Worker; pin exact version 2.1.0. Risks to validate in-app: onset timing/HMM bias vs count-in click/latency for 40 ms thresholds, parameter sensitivity on soft/slurred notes (frameSize/hop), arbitrary notes/vibrato/fragments, package youth/maintenance, browser Worker/decode path. Remove experimental restart-on-mistake toggle as agreed (live exercise analysis not required). Next: user decision on adoption and scope (likely Task 5/refactor plan).
