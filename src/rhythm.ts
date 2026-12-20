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
  fluxClearFloor?: number;
  fluxRiseRatio?: number;
  pitchConfirmMs?: number;
  refractoryMs?: number;
  pitchChangeSemitones?: number;
  pitchChangeWindowMs?: number;
}

// Reuses the post-gain RMS floor; adaptive lower-quartile baseline handles steady room noise above it.
export const ONSET_RMS_FLOOR = MIN_RMS;
// Rolling baseline history (ms); keep below the fastest beat (333 ms at 180 BPM) so a previous flux peak does not mask the next note.
export const ONSET_BASELINE_WINDOW_MS = 300;
// Energy rise over the lower-quartile baseline needed to trigger; higher = fewer false attacks, misses soft tonguing.
export const ONSET_RMS_RISE_RATIO = 1.6;
// Minimum spectral flux for the pitch-change-confirmed legato path; higher = fewer false triggers, misses smooth slurs.
export const ONSET_FLUX_FLOOR = 0.006;
// Minimum spectral flux accepted without pitch-change evidence (pitch-agnostic strong path); higher = fewer taps/vibrato, misses softer tongued transitions.
export const ONSET_FLUX_CLEAR_FLOOR = 0.02;
// Flux rise over the peak recent flux needed for strong flux triggers; higher = fewer vibrato repeats, misses softer transitions.
export const ONSET_FLUX_RISE_RATIO = 2;
// How far after a candidate a confident pitch may arrive (ms); higher = tolerates slow attacks, more noise leaks.
export const PITCH_CONFIRM_MS = 240;
// Minimum gap between kept onsets (ms); below the 333 ms beat at 180 BPM, higher merges fast notes.
export const ONSET_REFRACTORY_MS = 120;
// Stable pitch shift (semitones) for the legato flux path; higher = ignores vibrato/glides, misses half-step slurs below this.
export const ONSET_PITCH_CHANGE_SEMITONES = 0.75;
// Pre/post window (ms) around a legato flux candidate for stable pitch-change evidence; keep below the fastest beat.
export const ONSET_PITCH_CHANGE_WINDOW_MS = 220;

const PITCH_CHANGE_GAP_MS = 30;
// Bridges a skipped ~16 ms capture frame; keep below adjacent fast-note gaps (>=43 ms at 180 BPM early by 40 ms).
const PITCH_CHANGE_RUN_GAP_MS = 36;
// Tighter than a semitone so a window split between adjacent scale notes is rejected, while small vibrato stays stable.
const PITCH_STABILITY_SEMITONES = 0.9;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const lowerQuartile = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) * 0.25)];
};

interface PitchPoint {
  timeMs: number;
  midi: number;
}

// Rejects octave glitches and split windows by requiring at least two samples with a consistent majority.
const stablePitch = (values: number[]): number | null => {
  if (values.length < 2) return null;
  const center = median(values);
  const consistent = values.filter(
    (value) => Math.abs(value - center) <= PITCH_STABILITY_SEMITONES,
  );
  return consistent.length * 2 > values.length ? center : null;
};

// Pitch-change evidence for legato; the caller's onset timestamp still comes from the flux rise frame.
const hasStablePitchChange = (
  timeMs: number,
  pitchPoints: PitchPoint[],
  windowMs: number,
  semitones: number,
): boolean => {
  const before: number[] = [];
  const after: number[] = [];
  for (const point of pitchPoints) {
    const delta = point.timeMs - timeMs;
    if (delta >= -windowMs && delta <= -PITCH_CHANGE_GAP_MS) before.push(point.midi);
    else if (delta >= PITCH_CHANGE_GAP_MS && delta <= windowMs) after.push(point.midi);
  }
  const beforeMidi = stablePitch(before);
  const afterMidi = stablePitch(after);
  if (beforeMidi === null || afterMidi === null) return false;
  return Math.abs(afterMidi - beforeMidi) >= semitones;
};

// v1 limitation: a legato repeated same-pitch note at constant loudness has no energy/flux change and is not detected.
export function detectOnsets(
  frames: TakeFrame[],
  options: OnsetDetectionOptions = {},
): DetectedOnset[] {
  const baselineWindowMs = options.baselineWindowMs ?? ONSET_BASELINE_WINDOW_MS;
  const rmsFloor = options.rmsFloor ?? ONSET_RMS_FLOOR;
  const rmsRiseRatio = options.rmsRiseRatio ?? ONSET_RMS_RISE_RATIO;
  const fluxFloor = options.fluxFloor ?? ONSET_FLUX_FLOOR;
  const fluxClearFloor = options.fluxClearFloor ?? Math.max(fluxFloor, ONSET_FLUX_CLEAR_FLOOR);
  const fluxRiseRatio = options.fluxRiseRatio ?? ONSET_FLUX_RISE_RATIO;
  const pitchConfirmMs = options.pitchConfirmMs ?? PITCH_CONFIRM_MS;
  const refractoryMs = options.refractoryMs ?? ONSET_REFRACTORY_MS;
  const pitchChangeSemitones = options.pitchChangeSemitones ?? ONSET_PITCH_CHANGE_SEMITONES;
  const pitchChangeWindowMs = options.pitchChangeWindowMs ?? ONSET_PITCH_CHANGE_WINDOW_MS;

  const sorted = [...frames].sort((a, b) => a.timeMs - b.timeMs);
  const pitchPoints: PitchPoint[] = [];
  for (const frame of sorted) {
    if (frame.pitch !== null) pitchPoints.push({ timeMs: frame.timeMs, midi: frame.pitch.midi });
  }

  interface PitchChangeRun {
    startMs: number;
    endMs: number;
    centerMs: number;
  }
  const pitchChangeRuns: PitchChangeRun[] = [];
  let runStartMs: number | null = null;
  let runLastMs = 0;
  for (const frame of sorted) {
    if (
      !hasStablePitchChange(frame.timeMs, pitchPoints, pitchChangeWindowMs, pitchChangeSemitones)
    ) {
      continue;
    }
    if (runStartMs === null) {
      runStartMs = frame.timeMs;
      runLastMs = frame.timeMs;
    } else if (frame.timeMs - runLastMs <= PITCH_CHANGE_RUN_GAP_MS) {
      runLastMs = frame.timeMs;
    } else {
      pitchChangeRuns.push({
        startMs: runStartMs,
        endMs: runLastMs,
        centerMs: (runStartMs + runLastMs) / 2,
      });
      runStartMs = frame.timeMs;
      runLastMs = frame.timeMs;
    }
  }
  if (runStartMs !== null) {
    pitchChangeRuns.push({
      startMs: runStartMs,
      endMs: runLastMs,
      centerMs: (runStartMs + runLastMs) / 2,
    });
  }

  const strongCandidates: number[] = [];
  const legatoByRun = new Map<number, { timeMs: number; flux: number }>();
  let previousStrongRise = false;
  let runCursor = 0;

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

    let strongRise = false;
    if (baselineRms.length > 0) {
      const energyBase = lowerQuartile(baselineRms);
      const energyRise = frame.rms >= Math.max(rmsFloor, energyBase * rmsRiseRatio);
      // Flux uses the recent peak, not the median, so repeated vibrato/beating spikes suppress each other.
      const fluxBase = Math.max(...baselineFlux);
      const fluxRise =
        frame.rms >= rmsFloor && frame.flux >= Math.max(fluxClearFloor, fluxBase * fluxRiseRatio);
      strongRise = energyRise || fluxRise;
    }

    // Cross into the strong rise condition so a sustained attack cannot re-trigger while the baseline lags.
    const isNewStrongRise = strongRise && !previousStrongRise;
    previousStrongRise = strongRise;

    while (runCursor < pitchChangeRuns.length && pitchChangeRuns[runCursor].endMs < frame.timeMs) {
      runCursor += 1;
    }
    const run = pitchChangeRuns.at(runCursor);
    const fluxAboveFloor = frame.rms >= rmsFloor && frame.flux >= fluxFloor;
    const previousFlux = i > 0 ? sorted[i - 1].flux : 0;
    if (
      run !== undefined &&
      frame.timeMs >= run.startMs &&
      frame.timeMs <= run.endMs &&
      fluxAboveFloor &&
      frame.flux > previousFlux
    ) {
      const existing = legatoByRun.get(runCursor);
      const distance = Math.abs(frame.timeMs - run.centerMs);
      const existingDistance = existing ? Math.abs(existing.timeMs - run.centerMs) : Infinity;
      if (
        existing === undefined ||
        distance < existingDistance ||
        (distance === existingDistance && frame.flux > existing.flux)
      ) {
        legatoByRun.set(runCursor, { timeMs: frame.timeMs, flux: frame.flux });
      }
    }

    if (!isNewStrongRise) continue;

    const confirmed = sorted.some(
      (other) =>
        other.timeMs >= frame.timeMs &&
        other.timeMs <= frame.timeMs + pitchConfirmMs &&
        other.pitch !== null,
    );
    if (confirmed) strongCandidates.push(frame.timeMs);
  }

  const candidates = [
    ...strongCandidates,
    ...[...legatoByRun.values()].map((candidate) => candidate.timeMs),
  ].sort((a, b) => a - b);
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
