import { hzToPitch } from './audio';
import type { Exercise } from './domain';
import type { PerformedNote } from './pyin';
import { assignDetections } from './rhythm';
import type { RhythmStatus } from './rhythm';

export const PITCH_GREEN_CENTS = 15;
export const PITCH_ORANGE_CENTS = 35;

export type PitchStatus = 'green' | 'orange' | 'red';

export const classifyPitchDeviation = (cents: number): PitchStatus => {
  const magnitude = Math.abs(Math.round(cents));
  if (magnitude <= PITCH_GREEN_CENTS) return 'green';
  if (magnitude <= PITCH_ORANGE_CENTS) return 'orange';
  return 'red';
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

// Rhythm uses onsets only; pitch compares matched note frequency with expected concert MIDI.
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
    const cents = Math.round(
      (hzToPitch(assigned.detection.frequencyHz, exercise.tuningHz).midi - expectedMidi) * 100,
    );
    return {
      detection: assigned.detection,
      onsetMs: assigned.onsetMs,
      rawOnsetTimeMs: assigned.rawOnsetTimeMs,
      rhythmStatus: assigned.status,
      cents,
      pitchStatus: classifyPitchDeviation(cents),
    };
  });
  return { notes: evaluatedNotes, extras: assignment.extras };
}
