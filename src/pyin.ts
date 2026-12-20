import { notes } from '@audio/pitch-pyin';

export const PYIN_MIN_FREQ_HZ = 130;
export const PYIN_MAX_FREQ_HZ = 1100;
export const PYIN_FRAME_SIZE = 2048;
// Library default minDuration is 0.1 s; exported for documentation/tests.
export const PYIN_MIN_DURATION_SEC = 0.1;
// Pre-roll before exercise start: covers any timing rounding without running pYIN on the count-in.
export const CAPTURE_PRE_ROLL_SEC = 0.25;

export interface ExercisePyinOptions {
  fs: number;
  minFreq: number;
  maxFreq: number;
  frameSize: number;
}

export const exercisePyinOptions = (fs: number): ExercisePyinOptions => ({
  fs,
  minFreq: PYIN_MIN_FREQ_HZ,
  maxFreq: PYIN_MAX_FREQ_HZ,
  frameSize: PYIN_FRAME_SIZE,
});

export interface PyinNote {
  timeSec: number;
  durationSec: number;
  frequencyHz: number;
  midi: number;
  clarity: number;
}

// Offline monophonic note segmentation; no clarity/RMS filter so soft slurred notes survive.
export function analyzePcm(samples: Float32Array, sampleRate: number): PyinNote[] {
  return notes(samples, exercisePyinOptions(sampleRate)).map((note) => ({
    timeSec: note.time,
    durationSec: note.duration,
    frequencyHz: note.freq,
    midi: note.midi,
    clarity: note.clarity,
  }));
}

export interface PcmCapture {
  sampleRate: number;
  startFrame: number;
  samples: Float32Array;
}

export interface PerformedNote {
  timeMs: number;
  frequencyHz: number;
  durationMs: number;
  clarity: number;
}

export interface CaptureSlice {
  samples: Float32Array;
  startSec: number;
}

// Cuts from pre-roll (or capture start) onward; result owns its buffer for Worker transfer.
export function sliceCaptureForExercise(
  capture: PcmCapture,
  options: { exerciseStartSec: number; preRollSec?: number },
): CaptureSlice {
  const captureStartSec = capture.startFrame / capture.sampleRate;
  const preRollSec = options.preRollSec ?? CAPTURE_PRE_ROLL_SEC;
  const targetStartSec = options.exerciseStartSec - preRollSec;
  const relativeIndex = Math.round((targetStartSec - captureStartSec) * capture.sampleRate);
  const startIndex = Math.min(capture.samples.length, Math.max(0, relativeIndex));
  return {
    samples: capture.samples.slice(startIndex),
    startSec: captureStartSec + startIndex / capture.sampleRate,
  };
}

// Milliseconds relative to the expected first note (negative = early, same basis as expectedOnsetMs).
export function performedNotes(
  notes: readonly PyinNote[],
  startSec: number,
  exerciseStartSec: number,
): PerformedNote[] {
  return notes.map((note) => ({
    timeMs: (startSec + note.timeSec - exerciseStartSec) * 1000,
    frequencyHz: note.frequencyHz,
    durationMs: note.durationSec * 1000,
    clarity: note.clarity,
  }));
}
