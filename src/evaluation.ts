import { hzToPitch } from './audio';
import type { Exercise } from './domain';
import type { PerformedNote } from './pyin';
import { assignDetections } from './rhythm';
import type { RhythmStatus } from './rhythm';

export const PITCH_GREEN_CENTS = 15;
export const PITCH_ORANGE_CENTS = 35;
// Edge skip per note side: removes attack/scoop frames and transition glides; capped at a quarter of
// the note so short notes always keep a scorable middle window.
export const PITCH_EDGE_SKIP_MS = 100;
// A matched note with fewer stable frames is unmeasurable: red, never silently omitted or averaged.
export const PITCH_MIN_STABLE_FRAMES = 3;

export type PitchStatus = 'green' | 'orange' | 'red';

export const classifyPitchDeviation = (cents: number): PitchStatus => {
  const magnitude = Math.abs(Math.round(cents));
  if (magnitude <= PITCH_GREEN_CENTS) return 'green';
  if (magnitude <= PITCH_ORANGE_CENTS) return 'orange';
  return 'red';
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// Median cents of the stable middle frames; null when too few frames survived the edge skip (no
// fallback to the note frequency — attack contamination must not sneak back).
const stableCents = (
  detection: PerformedNote,
  expectedMidi: number,
  tuningHz: number,
): number | null => {
  const skipMs = Math.min(PITCH_EDGE_SKIP_MS, 0.25 * detection.durationMs);
  const startMs = detection.timeMs + skipMs;
  const endMs = detection.timeMs + detection.durationMs - skipMs;
  const stable = detection.frames.filter(
    (frame) => frame.timeMs >= startMs && frame.timeMs < endMs,
  );
  if (stable.length < PITCH_MIN_STABLE_FRAMES) return null;
  const perFrameCents = stable.map(
    (frame) => (hzToPitch(frame.frequencyHz, tuningHz).midi - expectedMidi) * 100,
  );
  return Math.round(median(perFrameCents));
};

export interface EvaluatedNote {
  detection: PerformedNote | null;
  onsetMs: number | null;
  rawOnsetTimeMs: number | null;
  rhythmStatus: RhythmStatus;
  cents: number | null;
  pitchStatus: PitchStatus;
}

export interface EvaluatedExtra {
  detection: PerformedNote;
  adjustedTimeMs: number;
}

export interface TakeEvaluation {
  notes: EvaluatedNote[];
  extras: EvaluatedExtra[];
}

// Rhythm uses onsets only; pitch is the median cents of each matched note's stable middle frames.
export function evaluateTake(
  exercise: Exercise,
  notes: readonly PerformedNote[],
  tempoBpm = exercise.tempoBpm,
  options?: { latencyOffsetMs?: number },
): TakeEvaluation {
  const assignment = assignDetections(exercise, notes, tempoBpm, options);
  const evaluatedNotes = assignment.notes.map((assigned, index): EvaluatedNote => {
    if (!assigned.detection) {
      return {
        detection: null,
        onsetMs: null,
        rawOnsetTimeMs: null,
        rhythmStatus: 'missing',
        cents: null,
        pitchStatus: 'red',
      };
    }
    const expectedMidi = exercise.events[index].concertMidi;
    const cents = stableCents(assigned.detection, expectedMidi, exercise.tuningHz);
    return {
      detection: assigned.detection,
      onsetMs: assigned.onsetMs,
      rawOnsetTimeMs: assigned.rawOnsetTimeMs,
      rhythmStatus: assigned.status,
      cents,
      pitchStatus: cents === null ? 'red' : classifyPitchDeviation(cents),
    };
  });
  return { notes: evaluatedNotes, extras: assignment.extras };
}
