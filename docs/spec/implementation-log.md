# BrassLab — Implementation Log

Durable state for the vertical-slice work. Updated by the orchestrator after each phase.

## Baseline (main @ d475d54)

- `npm test`: 6/6 pass (`src/audio.test.ts`).
- `npm run build`: fails on two pre-existing errors:
  - `src/App.tsx:29` — `useRef<Blob | undefined>()` missing initial value.
  - `src/main.tsx:1` — `./style.css` side-effect import lacks Vite client types (`src/vite-env.d.ts` missing).

## Task 1 — Correct static score + shared exercise model

**Status:** implementation in progress.
**Branch:** `task/1-score-domain` (from `d475d54`).
**Commits:** TBD.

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
