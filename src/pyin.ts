import { notes, track } from '@audio/pitch-pyin';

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

export interface PyinFrame {
  timeSec: number;
  frequencyHz: number;
  clarity: number;
}

export interface PyinAnalysis {
  notes: PyinNote[];
  frames: PyinFrame[];
}

// Offline note segmentation plus the voiced f0 track (same canonical opts, shared frame grid);
// no clarity/RMS filter so soft slurred notes survive.
export function analyzePcm(samples: Float32Array, sampleRate: number): PyinAnalysis {
  const options = exercisePyinOptions(sampleRate);
  const performed = notes(samples, options).map((note) => ({
    timeSec: note.time,
    durationSec: note.duration,
    frequencyHz: note.freq,
    midi: note.midi,
    clarity: note.clarity,
  }));
  const tracked = track(samples, options);
  const frames: PyinFrame[] = [];
  for (let i = 0; i < tracked.f0.length; i++) {
    const frequencyHz = tracked.f0[i];
    if (frequencyHz > 0) {
      frames.push({ timeSec: tracked.times[i], frequencyHz, clarity: tracked.prob[i] });
    }
  }
  return { notes: performed, frames };
}

export interface PcmCapture {
  sampleRate: number;
  startFrame: number;
  samples: Float32Array;
}

export interface PerformedFrame {
  timeMs: number;
  frequencyHz: number;
  clarity: number;
}

export interface PerformedNote {
  timeMs: number;
  frequencyHz: number;
  durationMs: number;
  clarity: number;
  frames: PerformedFrame[];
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
// Each note keeps only the voiced frames inside its own half-open span; frames outside every span are dropped.
export function performedNotes(
  notes: readonly PyinNote[],
  frames: readonly PyinFrame[],
  startSec: number,
  exerciseStartSec: number,
): PerformedNote[] {
  const toMs = (timeSec: number) => (startSec + timeSec - exerciseStartSec) * 1000;
  const mappedFrames = frames.map((frame) => ({
    timeMs: toMs(frame.timeSec),
    frequencyHz: frame.frequencyHz,
    clarity: frame.clarity,
  }));
  return notes.map((note) => {
    const timeMs = toMs(note.timeSec);
    const durationMs = note.durationSec * 1000;
    return {
      timeMs,
      frequencyHz: note.frequencyHz,
      durationMs,
      clarity: note.clarity,
      frames: mappedFrames.filter(
        (frame) => frame.timeMs >= timeMs && frame.timeMs < timeMs + durationMs,
      ),
    };
  });
}
