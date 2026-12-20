import { MIN_RMS } from './audio';
import { beatDurationMs, expectedOnsetMs } from './domain';
import type { Exercise } from './domain';
import type { TakeFrame } from './take';

export interface DetectedOnset {
  timeMs: number;
}

export interface OnsetDetectionOptions {
  baselineWindowMs?: number;
  rmsFloor?: number;
  rmsRiseRatio?: number;
  fluxFloor?: number;
  fluxRiseRatio?: number;
  pitchConfirmMs?: number;
  refractoryMs?: number;
}

// Reuses the post-gain RMS floor; adaptive median baseline handles steady room noise above it.
export const ONSET_RMS_FLOOR = MIN_RMS;
// Rolling baseline history (ms); keep below the fastest beat (333 ms at 180 BPM) so a previous flux peak does not mask the next note.
export const ONSET_BASELINE_WINDOW_MS = 300;
// Energy rise over median baseline needed to trigger; higher = fewer false attacks, misses soft tonguing.
export const ONSET_RMS_RISE_RATIO = 2.5;
// Minimum spectral flux for a legato/pitch-change attack; higher = fewer vibrato triggers, misses smooth transitions.
export const ONSET_FLUX_FLOOR = 0.02;
// Flux rise over the peak recent flux needed to trigger; higher = fewer vibrato repeats, misses soft legato transitions.
export const ONSET_FLUX_RISE_RATIO = 3;
// How far after a candidate a confident pitch may arrive (ms); higher = tolerates slow attacks, more noise leaks.
export const PITCH_CONFIRM_MS = 180;
// Minimum gap between kept onsets (ms); below the 333 ms beat at 180 BPM, higher merges fast notes.
export const ONSET_REFRACTORY_MS = 120;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// v1 limitation: a legato repeated same-pitch note at constant loudness has no energy/flux rise and is not detected.
export function detectOnsets(
  frames: TakeFrame[],
  options: OnsetDetectionOptions = {},
): DetectedOnset[] {
  const baselineWindowMs = options.baselineWindowMs ?? ONSET_BASELINE_WINDOW_MS;
  const rmsFloor = options.rmsFloor ?? ONSET_RMS_FLOOR;
  const rmsRiseRatio = options.rmsRiseRatio ?? ONSET_RMS_RISE_RATIO;
  const fluxFloor = options.fluxFloor ?? ONSET_FLUX_FLOOR;
  const fluxRiseRatio = options.fluxRiseRatio ?? ONSET_FLUX_RISE_RATIO;
  const pitchConfirmMs = options.pitchConfirmMs ?? PITCH_CONFIRM_MS;
  const refractoryMs = options.refractoryMs ?? ONSET_REFRACTORY_MS;

  const sorted = [...frames].sort((a, b) => a.timeMs - b.timeMs);
  const candidates: number[] = [];
  let previousRise = false;

  for (let i = 0; i < sorted.length; i++) {
    const frame = sorted[i];
    const baselineRms: number[] = [];
    const baselineFlux: number[] = [];
    for (let j = i - 1; j >= 0; j--) {
      const previous = sorted[j];
      if (frame.timeMs - previous.timeMs > baselineWindowMs) break;
      baselineRms.push(previous.rms);
      baselineFlux.push(previous.flux);
    }

    let rise = false;
    if (baselineRms.length > 0) {
      const energyRise = frame.rms >= Math.max(rmsFloor, median(baselineRms) * rmsRiseRatio);
      // Flux uses the recent peak, not the median, so repeated vibrato/beating spikes suppress each other.
      const fluxBase = Math.max(...baselineFlux);
      const fluxRise =
        frame.rms >= rmsFloor && frame.flux >= Math.max(fluxFloor, fluxBase * fluxRiseRatio);
      rise = energyRise || fluxRise;
    }

    // Cross into the rise condition so a sustained attack cannot re-trigger while the median baseline lags.
    const isNewRise = rise && !previousRise;
    previousRise = rise;
    if (!isNewRise) continue;

    const confirmed = sorted.some(
      (other) =>
        other.timeMs >= frame.timeMs &&
        other.timeMs <= frame.timeMs + pitchConfirmMs &&
        other.pitch !== null,
    );
    if (confirmed) candidates.push(frame.timeMs);
  }

  const onsets: DetectedOnset[] = [];
  for (const timeMs of candidates) {
    if (onsets.length > 0 && timeMs - onsets[onsets.length - 1].timeMs < refractoryMs) {
      continue;
    }
    onsets.push({ timeMs });
  }
  return onsets;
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

interface AdjustedOnset {
  adjustedMs: number;
  rawMs: number;
}

export function evaluateRhythm(
  exercise: Exercise,
  onsets: DetectedOnset[],
  tempoBpm = exercise.tempoBpm,
  options?: { latencyOffsetMs?: number },
): RhythmEvaluation {
  const latencyOffsetMs = options?.latencyOffsetMs ?? 0;
  const halfBeatMs = beatDurationMs(exercise, tempoBpm) * MISSING_GRACE_BEATS;
  const expectedTimes = exercise.events.map((event) => expectedOnsetMs(event, exercise, tempoBpm));
  const adjusted: AdjustedOnset[] = onsets.map((onset) => ({
    adjustedMs: onset.timeMs - latencyOffsetMs,
    rawMs: onset.timeMs,
  }));

  const windowOnsets: AdjustedOnset[][] = expectedTimes.map(() => []);
  const extras: number[] = [];

  for (const onset of adjusted) {
    let bestIndex = -1;
    let bestDistance = Infinity;
    for (let i = 0; i < expectedTimes.length; i++) {
      const expectedMs = expectedTimes[i];
      if (
        onset.adjustedMs < expectedMs - halfBeatMs ||
        onset.adjustedMs >= expectedMs + halfBeatMs
      ) {
        continue;
      }
      const distance = Math.abs(onset.adjustedMs - expectedMs);
      // Overlapping windows (sub-beat schedules) go to the nearest expected note, tie to the later one.
      if (distance < bestDistance || (distance === bestDistance && i > bestIndex)) {
        bestDistance = distance;
        bestIndex = i;
      }
    }
    if (bestIndex === -1) extras.push(onset.adjustedMs);
    else windowOnsets[bestIndex].push(onset);
  }

  const notes = expectedTimes.map((expectedMs, i): RhythmNoteResult => {
    const candidates = windowOnsets[i];
    if (candidates.length === 0) {
      return { onsetMs: null, rawOnsetTimeMs: null, status: 'missing' };
    }

    let chosen = candidates[0];
    let bestDistance = Math.abs(chosen.adjustedMs - expectedMs);
    for (const candidate of candidates.slice(1)) {
      const distance = Math.abs(candidate.adjustedMs - expectedMs);
      if (
        distance < bestDistance ||
        (distance === bestDistance && candidate.adjustedMs < chosen.adjustedMs)
      ) {
        chosen = candidate;
        bestDistance = distance;
      }
    }
    for (const candidate of candidates) {
      if (candidate !== chosen) extras.push(candidate.adjustedMs);
    }

    const deviationMs = Math.round(chosen.adjustedMs - expectedMs);
    return {
      onsetMs: deviationMs,
      rawOnsetTimeMs: chosen.rawMs,
      status: classifyRhythmDeviation(deviationMs),
    };
  });

  extras.sort((a, b) => a - b);
  return { notes, extraOnsetsMs: extras };
}

// Null measurements are excluded; returns null when none remain (no sentinel arithmetic).
export const roundedMeanAbsolute = (values: (number | null)[]): number | null => {
  const present = values.filter((value): value is number => value !== null);
  if (present.length === 0) return null;
  return Math.round(present.reduce((sum, value) => sum + Math.abs(value), 0) / present.length);
};
