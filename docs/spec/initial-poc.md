# BrassLab — Product Handoff Specification

**Document purpose:** Guide a local coding agent in iterating on a trumpet practice application, using the product requirements and intended user experience as the source of truth.

**Product status:** Early proof of concept (POC), under active iteration.

---

## 1. Product vision

Build a personal, browser-based music practice application inspired by products such as Glisso, initially focused on trumpet exercises.

The application should let a musician practise structured exercises while receiving immediate, objective feedback on:

- Pitch accuracy.
- Rhythmic accuracy.
- Progress through the exercise.
- Improvement over repeated attempts.
- Personal best performance.

The core experience should combine a scrolling musical score, live microphone-based pitch feedback, exercise recording, and post-exercise performance analysis.

This is not intended to be a passive score reader or a generic tuner. The central product is an interactive practice environment that listens to the musician and evaluates their performance against a reference score.

### Product principles

1. **Musical correctness first.** Pitch, transposition, rhythm, notation, and scoring must be musically coherent.
2. **Immediate feedback.** The musician should understand what is expected and how they are performing.
3. **Objective evaluation.** Pitch and timing should be measured independently and consistently.
4. **Low-friction practice.** Starting and repeating an exercise should be straightforward.
5. **Local-first and private.** Exercise history and recordings should remain on the user's device by default.
6. **Iterative extensibility.** The architecture should support additional exercises, instruments, scoring policies, and eventual online deployment.

---

## 2. Initial target user and instrument

The initial target user is a trumpet player practising scales and fundamental technical exercises.

### Instrument

- B-flat trumpet.
- Written notation is the default musical convention for the instrument.
- Concert pitch must also be available as an alternative display mode.

### Transposition requirements

The application must distinguish between:

- **Written pitch:** The pitch the trumpet player reads and thinks of when playing.
- **Concert pitch:** The actual sounding pitch.

A B-flat trumpet sounds a major second below its written pitch.

For example:

| Written pitch | Concert pitch |
| ------------- | ------------- |
| C4            | B-flat3       |
| D4            | C4            |
| A4            | G4            |
| C5            | B-flat4       |

The exercise's underlying musical data should represent actual sounding pitches independently of the notation display.

The user must be able to switch between written and concert pitch without changing the underlying exercise or its evaluation.

The tuner must follow the selected notation convention when displaying note names, while continuing to analyse the actual frequency captured by the microphone.

---

## 3. Initial exercise: C major scale

The first exercise is a one-octave C major scale, ascending and descending.

### Musical content

The sequence consists of 15 quarter-note events:

C – D – E – F – G – A – B – C – B – A – G – F – E – D – C

Requirements:

- One octave ascending.
- One octave descending.
- Quarter notes throughout.
- Correct notation, including clef, key signature, note spelling, octave, and rhythm.
- Correct written and concert pitch representations.
- No additional ornaments or articulation requirements in the initial version.

The exercise should be represented as structured musical data rather than hardcoded notation graphics.

Each note event should have enough information to determine:

- Its expected sounding pitch.
- Its written pitch.
- Its duration.
- Its position in the exercise.
- Its expected onset relative to the exercise start.

### Initial configuration

- Exercise: C major scale.
- Tempo: 100 BPM.
- Note duration: quarter note.
- Time signature: 4/4.
- Tuning reference: A4 = 440 Hz.

The tempo must be configurable through a slider.

The initial POC only needs to expose C major, but the exercise model should not prevent adding other scales later.

---

## 4. Exercise screen and user experience

The exercise screen is the main working environment.

It should contain:

1. Exercise identification and configuration.
2. Musical score.
3. Current exercise progress.
4. Live tuner.
5. Exercise controls.
6. Recording and microphone status.

### 4.1 Score display

The score should display the current exercise in conventional musical notation.

Requirements:

- Render an actual musical staff and notes, not a textual approximation.
- Support written pitch and concert pitch.
- Clearly indicate the current note or current position.
- Visually distinguish notes already played from notes still to come.
- Scroll horizontally or otherwise advance the score as the exercise progresses.
- Keep the current note visible and easy to identify.
- Make the score readable on a normal desktop screen.

The score must be driven by the same underlying musical events used by the evaluator.

A note's visual position and its evaluation reference must never disagree.

### 4.2 Scrolling behaviour

The score should advance automatically in synchronisation with exercise playback and progress.

Requirements:

- The next notes should be visible before they are played.
- The current note should remain visually prominent.
- Scrolling should be smooth rather than jumping unpredictably.
- The score should not advance merely because time has passed if the exercise is configured to react to detected mistakes or note completion.
- The score should remain understandable when the musician plays late or makes a mistake.

The exact scrolling animation and look-ahead distance are implementation and UX decisions that can be refined during iteration.

### 4.3 Tempo control

The musician can set the exercise tempo before starting.

Initial tempo: 100 BPM.

A slider is the preferred initial control.

The displayed tempo must correspond to the actual timing used by the evaluator.

Changing the tempo must update the expected note onset times and rhythm scoring reference.

---

## 5. Exercise lifecycle

### 5.1 Starting an exercise

The musician explicitly presses Start.

Starting should:

1. Request microphone access if it has not already been granted.
2. Initialise audio analysis.
3. Display a one-bar count-in (4 beats in 4/4), with an audible click on each beat when the metronome is enabled.
4. Begin the exercise after the count-in.
5. Start recording and evaluation.
6. Begin score progression.

The count-in must be synchronised with the configured tempo. Metronome clicks during the count-in and exercise are on by default and can be turned off by the user before starting or during a run.

Microphone permission must be handled gracefully. If access is denied or unavailable, explain the issue and provide a clear recovery path.

### 5.2 During the exercise

The application continuously listens to the instrument while the exercise is running.

It should:

- Track the current expected note.
- Detect the pitch being played.
- Detect note onsets.
- Estimate note duration where relevant.
- Evaluate pitch and rhythm independently.
- Record the performance.
- Advance the score.
- Display live feedback.

### 5.3 Completing an exercise

The exercise should finish automatically when the final measure ends (the final note has been evaluated and the trailing rest has elapsed).

A manual Finish control should also be available.

When the exercise ends:

- Stop the active recording.
- Finalise the performance evaluation.
- Calculate summary KPIs.
- Store the result locally.
- Display the results screen.

A cancelled or interrupted exercise should not be confused with a completed performance.

---

## 6. Microphone and live tuner

The application must use the device's microphone to analyse the trumpet sound.

### 6.1 Audio input

Initial requirements:

- Use the default system microphone.
- No microphone selection interface is required for the initial POC.
- Ask for microphone permission at an appropriate point in the workflow.
- Indicate clearly whether microphone input is active.
- Handle missing or denied microphone access.

The audio-processing system must support continuous analysis while the exercise is running.

### 6.2 Live tuner

The tuner should remain visible and active on the exercise screen whenever microphone input is available.

It should display:

- Detected note name.
- Octave.
- Frequency.
- Deviation in cents from the nearest equal-tempered note.
- A visual indication of sharp, flat, or in-tune.

The tuning reference is A4 = 440 Hz.

The tuner must follow the notation display mode:

- Written mode: display trumpet written pitch.
- Concert mode: display actual sounding pitch.

For example, when a B-flat trumpet plays a written C4:

- Written mode displays C4.
- Concert mode displays B-flat3.

The underlying frequency analysis must remain unchanged when switching display modes.

### 6.3 Pitch detection quality

The system must be designed for monophonic trumpet input.

It should account for:

- Harmonics.
- Strong upper partials.
- Attack transients.
- Vibrato.
- Pitch instability during note transitions.
- Background noise.
- Room acoustics.

The tuner should avoid rapidly jumping between unrelated octave interpretations.

Confidence filtering and smoothing should be used where appropriate.

The system should distinguish between an unreliable pitch estimate and a valid note that is simply out of tune.

---

## 7. Performance evaluation

The evaluator is a core product component.

It compares the musician's performance with the reference musical events.

Pitch and rhythm are evaluated independently.

### 7.1 Pitch evaluation

For each expected note, estimate the performed pitch and calculate its deviation from the expected pitch.

Pitch deviation is expressed in cents.

Use the absolute deviation for scoring:

| Absolute deviation  | Classification                    |
| ------------------- | --------------------------------- |
| ≤ 15 cents          | Green — accurate                  |
| > 15 and ≤ 35 cents | Orange — acceptable but imperfect |
| > 35 cents          | Red — inaccurate                  |

The evaluation should use a stable portion of the note rather than relying exclusively on the initial attack.

Pitch detection during transitions between notes must not contaminate the evaluation of either note.

The score must retain the measured pitch deviation for each note.

### 7.2 Rhythm evaluation

For each expected note, compare the detected onset time with the expected onset time.

Rhythmic deviation is measured in milliseconds.

Use the absolute onset deviation:

| Absolute deviation | Classification                    |
| ------------------ | --------------------------------- |
| ≤ 40 ms            | Green — accurate                  |
| > 40 and ≤ 100 ms  | Orange — acceptable but imperfect |
| > 100 ms           | Red — inaccurate                  |

Rhythm evaluation must use detected note onsets, not continuous pitch samples.

The evaluator should distinguish between:

- A note played at the correct time.
- A note played too early.
- A note played too late.
- A note that is missing.
- An extra or spurious note.

Missing notes must not silently disappear from the evaluation denominator.

### 7.3 Mistake handling

The initial default behaviour is to continue the exercise after a mistake.

A wrong note should:

- Be recorded.
- Be evaluated against the expected note.
- Receive the appropriate pitch and/or rhythm classification.
- Not stop score progression.
- Not prevent the musician from completing the exercise.

The product should support an optional future mode in which a mistake causes the exercise to restart or repeat the relevant passage.

This should be modelled as a configurable exercise policy, not embedded in the scoring engine.

The default remains **continue on mistake**.

### 7.4 Independent scoring

Pitch and rhythm must remain separate evaluation dimensions.

A note can be:

- Correct in pitch but incorrect in rhythm.
- Incorrect in pitch but correct in rhythm.
- Incorrect in both.
- Correct in both.

Do not collapse these into one ambiguous per-note score.

---

## 8. Results screen

After an exercise, display a results screen that helps the musician understand the quality of the performance.

### 8.1 Annotated score

Display the complete exercise score with performance feedback attached to individual notes.

Each note should show its pitch and rhythm classification independently. (Amended 2026-12-20 by user decision: at-a-glance note colour is the merged two-dimension verdict; each note's individual pitch and rhythm results are shown on hover/click — see the implementation log's "Task 6 feedback round 1" section.)

Use the same green/orange/red thresholds as the evaluator.

The musician should be able to identify exactly which notes need improvement.

### 8.2 Performance KPIs

At minimum, display:

- Pitch accuracy.
- Rhythm accuracy.
- Number of notes in each classification.
- Overall number of notes evaluated.
- Exercise tempo.
- Whether the attempt qualifies as a personal best.

Pitch and rhythm summaries should be calculated independently.

A useful representation is the percentage of notes classified green, orange, and red for each dimension.

Do not obscure the underlying measurements with a single overall grade.

### 8.3 Performance history

The application should retain previous attempts.

The musician should be able to see:

- Previous exercise attempts.
- Tempo used.
- Pitch and rhythm results.
- Personal best tempo.
- Whether an attempt met the personal-best criteria.

The initial history can be simple. A full analytics dashboard is not required.

---

## 9. Personal best and progression

The initial progression mechanism is based on achieving a clean performance at a higher tempo.

A personal best BPM is achieved only when **every note is green in both pitch and rhythm**.

In other words:

- Every note must be within 15 cents of its expected pitch.
- Every note must be within 40 ms of its expected onset.
- No missing note may be treated as successful.
- No note may be excluded to improve the result.

When the musician achieves this condition at a tempo higher than their existing personal best, update the personal best.

An attempt with one orange or red note does not qualify.

Personal bests should be tracked per exercise and relevant configuration.

The initial version only needs to track C major.

The product should make it clear whether the current attempt qualifies as a personal best.

---

## 10. Local data and privacy

The application is local-first.

The musician's practice data should remain on their device unless they explicitly choose otherwise in a future version.

### Data to persist

- Exercise definitions or identifiers.
- Exercise configuration.
- Tempo.
- Performance results.
- Per-note pitch and rhythm measurements.
- Personal best BPM.
- Recording metadata.
- Audio recordings, where recording is enabled and storage is available.

IndexedDB is an appropriate storage mechanism for structured data and audio blobs.

Do not rely on localStorage for audio recordings.

### Privacy requirements

- No account is required for the initial version.
- No cloud service is required.
- No audio should be uploaded automatically.
- The user should be able to clear locally stored practice data.
- The application should handle storage errors and quota limits gracefully.

The architecture should allow future optional synchronisation or deployment without requiring it now.

---

## 11. Product architecture principles

The codebase should maintain clear boundaries between the following responsibilities:

### Musical domain

Owns:

- Exercises.
- Musical events.
- Pitch representation.
- Written/concert transposition.
- Tempo and expected timing.

It should not depend on the notation renderer or microphone implementation.

### Score renderer

Owns:

- Staff and notation rendering.
- Note positioning.
- Current-note highlighting.
- Score scrolling.
- Performance annotations.

It consumes musical domain data.

### Audio engine

Owns:

- Microphone access.
- Audio capture.
- Pitch estimation.
- Note-onset detection.
- Confidence and signal-quality information.
- Recording.

It should not own exercise-specific scoring rules.

### Exercise controller

Owns:

- Start and stop.
- Count-in.
- Exercise timing.
- Current note.
- Progression.
- Completion.
- Mistake-handling policy.

### Evaluation engine

Owns:

- Matching detected notes to expected events.
- Pitch deviation.
- Onset deviation.
- Missing and extra note handling.
- Classification thresholds.
- Performance KPIs.
- Personal-best qualification.

### Persistence

Owns:

- Session history.
- Recordings.
- Personal bests.
- Local data lifecycle.

These boundaries are important. For example, changing the notation display from written to concert pitch must not change the underlying audio analysis or performance score.

---

## 12. Initial acceptance criteria

The following criteria define the intended POC experience.

### Exercise and notation

- [ ] The C major scale contains the correct 15 note events.
- [ ] Notes are rendered in readable conventional notation.
- [ ] Written and concert pitch modes display the correct pitches.
- [ ] Changing notation mode does not change the underlying exercise.
- [ ] The score advances in synchronisation with the exercise.

### Exercise lifecycle

- [ ] The user can set tempo.
- [ ] The user explicitly starts the exercise.
- [ ] A one-bar count-in occurs before the first note.
- [ ] The exercise begins recording and evaluating after the count-in.
- [ ] The user can finish manually.
- [ ] The exercise finishes automatically at the end of the final measure.

### Tuner and audio

- [ ] The user can grant microphone access.
- [ ] The tuner detects trumpet pitch in real time.
- [ ] The tuner displays note, octave, frequency, and cents.
- [ ] The tuner follows written/concert display mode.
- [ ] The tuner uses A4 = 440 Hz.
- [ ] Unreliable pitch estimates are not presented as confident measurements.

### Evaluation

- [ ] Every expected note receives a pitch evaluation.
- [ ] Every expected note receives a rhythm evaluation.
- [ ] Pitch thresholds are applied exactly as specified.
- [ ] Rhythm thresholds are applied exactly as specified.
- [ ] Missing notes are accounted for.
- [ ] Pitch and rhythm results remain independent.
- [ ] Mistakes do not stop the default exercise flow.

### Results and progression

- [ ] The completed score shows per-note feedback.
- [ ] Pitch and rhythm KPIs are displayed separately.
- [ ] A fully green attempt qualifies for a personal best.
- [ ] An attempt with any non-green note does not qualify.
- [ ] Results are retained locally.
- [ ] Previous attempts can be reviewed.

### Privacy

- [ ] No account is needed.
- [ ] No cloud backend is required.
- [ ] Practice data is stored locally.
- [ ] Recordings are not automatically uploaded.

---

## 13. Explicitly open product decisions

Do not silently invent product behaviour for these topics. Raise them when they become relevant to a concrete implementation decision.

1. **Exercise progression:** Should score progression remain strictly tempo-driven, or should it adapt to detected note onsets?
2. **Missing notes:** How long should the evaluator wait before declaring a note missing?
3. **Extra notes:** How should grace notes, repeated attacks, and accidental sounds be distinguished from actual extra notes?
4. **Pitch sampling:** What portion of a note should determine its pitch score, especially for short notes?
5. **Vibrato:** Should pitch evaluation use the average, median, or another robust statistic?
6. **Rhythm reference:** Should the reference be based on the count-in clock, detected first note, or another synchronisation mechanism?
7. **Recording:** Should every attempt be recorded, or should recording be optional?
8. **Restart-on-mistake mode:** Should a mistake restart the entire exercise or repeat only the affected passage?
9. **Tempo progression:** Should personal best be based solely on green performance, or should future progression also include intermediate targets?
10. **Responsive design:** Is mobile support a near-term requirement, or should desktop be prioritised initially?

When a decision is needed, explain the trade-offs and recommend a default. Preserve confirmed requirements unless the user explicitly changes them.

---

## 14. Guidance for the coding agent

The existing repository is an implementation starting point, not the product specification.

Before changing code:

1. Inspect the repository and identify the current architecture.
2. Run the application and existing tests.
3. Compare actual behaviour against this specification.
4. Identify defects, missing requirements, and architectural risks.
5. Separate product decisions from implementation defects.

When receiving user feedback:

- Treat explicit user feedback as authoritative.
- Determine which requirement or acceptance criterion it affects.
- Fix the underlying cause rather than adding a superficial workaround.
- Avoid changing unrelated behaviour.
- Add or update tests for corrected behaviour.
- Keep musical-domain logic independent from UI presentation.
- Preserve local-first operation.
- Explain any trade-off that requires a product decision.

Do not assume that an existing feature is correct simply because it is already implemented.

Do not replace working functionality with static mockups or simulated audio behaviour.

The priority is a genuinely functional practice tool: real microphone input, real pitch and onset analysis, correct musical notation, meaningful evaluation, and reliable local persistence.

---

## 15. Definition of success

The POC is successful when a trumpet player can:

1. Open the application locally.
2. Choose written or concert pitch.
3. Set the exercise tempo.
4. Grant microphone access.
5. Start the C major scale exercise.
6. Play the scale while following the scrolling score.
7. See a live tuner.
8. Complete the exercise with real audio recording and evaluation.
9. Review pitch and rhythm accuracy on an annotated score.
10. See whether the attempt qualifies for a personal best.
11. Return later and review locally stored results.

The application should be musically trustworthy enough that a trumpet player can use the feedback to make actual practice decisions.
