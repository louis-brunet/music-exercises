import { beatDurationMs, expectedOnsetMs } from './domain';
import type { Exercise } from './domain';

export interface DetectedOnset {
  timeMs: number;
}

export type RhythmStatus = 'green' | 'orange' | 'red' | 'missing';

export interface RhythmNoteResult {
  onsetMs: number | null;
  rawOnsetTimeMs: number | null;
  status: RhythmStatus;
}

export interface RhythmEvaluation {
  notes: RhythmNoteResult[];
  extraOnsetsMs: number[];
}

export const RHYTHM_GREEN_MS = 40;
export const RHYTHM_ORANGE_MS = 100;
export const MISSING_GRACE_BEATS = 0.5;

export const classifyRhythmDeviation = (deviationMs: number): Exclude<RhythmStatus, 'missing'> => {
  const magnitude = Math.abs(Math.round(deviationMs));
  if (magnitude <= RHYTHM_GREEN_MS) return 'green';
  if (magnitude <= RHYTHM_ORANGE_MS) return 'orange';
  return 'red';
};

export interface AssignedDetection<T extends { timeMs: number }> {
  detection: T | null;
  onsetMs: number | null;
  rawOnsetTimeMs: number | null;
  status: RhythmStatus;
}

export interface ExtraDetection<T extends { timeMs: number }> {
  detection: T;
  adjustedTimeMs: number;
}

export interface DetectionAssignment<T extends { timeMs: number }> {
  notes: AssignedDetection<T>[];
  extras: ExtraDetection<T>[];
}

// Onset-only assignment shared by rhythm and take evaluation; pitch is never consulted.
interface AdjustedDetection<T extends { timeMs: number }> {
  detection: T;
  adjustedTimeMs: number;
  rawMs: number;
}

export function assignDetections<T extends { timeMs: number }>(
  exercise: Exercise,
  detections: readonly T[],
  tempoBpm = exercise.tempoBpm,
  options?: { latencyOffsetMs?: number },
): DetectionAssignment<T> {
  const latencyOffsetMs = options?.latencyOffsetMs ?? 0;
  const halfBeatMs = beatDurationMs(exercise, tempoBpm) * MISSING_GRACE_BEATS;
  const expectedTimes = exercise.events.map((event) => expectedOnsetMs(event, exercise, tempoBpm));
  const adjusted: AdjustedDetection<T>[] = detections.map((detection) => ({
    detection,
    adjustedTimeMs: detection.timeMs - latencyOffsetMs,
    rawMs: detection.timeMs,
  }));

  const windowDetections: AdjustedDetection<T>[][] = expectedTimes.map(() => []);
  const extras: ExtraDetection<T>[] = [];

  for (const entry of adjusted) {
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < expectedTimes.length; i++) {
      const expectedMs = expectedTimes[i];
      if (
        entry.adjustedTimeMs < expectedMs - halfBeatMs ||
        entry.adjustedTimeMs >= expectedMs + halfBeatMs
      ) {
        continue;
      }
      const distance = Math.abs(entry.adjustedTimeMs - expectedMs);
      // Overlapping windows (sub-beat schedules) go to the nearest expected note, tie to the later one.
      if (distance < bestDistance || (distance === bestDistance && i > bestIndex)) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    if (bestIndex === -1) {
      extras.push({ detection: entry.detection, adjustedTimeMs: entry.adjustedTimeMs });
    } else {
      windowDetections[bestIndex].push(entry);
    }
  }

  const notes = expectedTimes.map((expectedMs, i): AssignedDetection<T> => {
    const candidates = windowDetections[i];
    if (candidates.length === 0) {
      return { detection: null, onsetMs: null, rawOnsetTimeMs: null, status: 'missing' };
    }

    let chosen = candidates[0];
    let bestDistance = Math.abs(chosen.adjustedTimeMs - expectedMs);
    for (const candidate of candidates.slice(1)) {
      const distance = Math.abs(candidate.adjustedTimeMs - expectedMs);
      if (
        distance < bestDistance ||
        (distance === bestDistance && candidate.adjustedTimeMs < chosen.adjustedTimeMs)
      ) {
        chosen = candidate;
        bestDistance = distance;
      }
    }
    for (const candidate of candidates) {
      if (candidate !== chosen) {
        extras.push({ detection: candidate.detection, adjustedTimeMs: candidate.adjustedTimeMs });
      }
    }

    const deviationMs = Math.round(chosen.adjustedTimeMs - expectedMs);
    return {
      detection: chosen.detection,
      onsetMs: deviationMs,
      rawOnsetTimeMs: chosen.rawMs,
      status: classifyRhythmDeviation(deviationMs),
    };
  });

  extras.sort((a, b) => a.adjustedTimeMs - b.adjustedTimeMs);
  return { notes, extras };
}

export function evaluateRhythm(
  exercise: Exercise,
  onsets: DetectedOnset[],
  tempoBpm = exercise.tempoBpm,
  options?: { latencyOffsetMs?: number },
): RhythmEvaluation {
  const assignment = assignDetections(exercise, onsets, tempoBpm, options);
  return {
    notes: assignment.notes.map(({ onsetMs, rawOnsetTimeMs, status }) => ({
      onsetMs,
      rawOnsetTimeMs,
      status,
    })),
    extraOnsetsMs: assignment.extras.map((extra) => extra.adjustedTimeMs),
  };
}

// Null measurements are excluded; returns null when none remain (no sentinel arithmetic).
export const roundedMeanAbsolute = (values: (number | null)[]): number | null => {
  const present = values.filter((value): value is number => value !== null);
  if (present.length === 0) return null;
  return Math.round(present.reduce((sum, value) => sum + Math.abs(value), 0) / present.length);
};
