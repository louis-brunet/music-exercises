import pyin from '@audio/pitch-pyin';
import { midiToSpelling, spellingLabel } from './domain';

// pYIN total posterior mass gate: noise/silence ~0.01, clean notes ~0.7-1.0, soft slurred C4 ~0.49.
// Provisional 0.4; raise to reject noisy frames, lower to catch very soft low notes.
export const PITCH_CLARITY_THRESHOLD = 0.4;
// RMS floor after ANALYSIS_GAIN; lower for quieter mics, raise to reject room noise.
export const MIN_RMS = 0.001;
export const MIN_PITCH_FREQUENCY_HZ = 130;
export const MAX_PITCH_FREQUENCY_HZ = 1100;
// Latest 2048 samples give pYIN enough cycles for 130 Hz without reading the full 4096 analyser buffer.
export const TUNER_FRAME_SIZE = 2048;
// Tuner pitch analysis cadence (ms); pYIN single-frame is cheap enough for a ~22 Hz update.
export const PITCH_ANALYSIS_INTERVAL_MS = 45;

export interface PitchFrame {
  frequency: number;
  midi: number;
  note: string;
  cents: number;
  clarity: number;
  time: number;
}
export function hzToPitch(hz: number, a4Hz = 440): Omit<PitchFrame, 'time' | 'clarity'> {
  const midi = 69 + 12 * Math.log2(hz / a4Hz);
  const rounded = Math.round(midi);
  return {
    frequency: hz,
    midi,
    note: spellingLabel(midiToSpelling(rounded)),
    cents: Math.round((midi - rounded) * 100),
  };
}
// pYIN single-frame estimator over the latest 2048 samples, with an RMS floor and clarity gate.
export function detectPitch(
  buf: Float32Array,
  sampleRate: number,
): { frequency: number; clarity: number } | null {
  if (buf.length === 0) return null;
  const window = buf.length > TUNER_FRAME_SIZE ? buf.subarray(buf.length - TUNER_FRAME_SIZE) : buf;
  let sum = 0;
  for (const sample of window) sum += sample * sample;
  const rms = Math.sqrt(sum / window.length);
  if (rms < MIN_RMS) return null;

  const result = pyin(window, {
    fs: sampleRate,
    minFreq: MIN_PITCH_FREQUENCY_HZ,
    maxFreq: MAX_PITCH_FREQUENCY_HZ,
  });
  if (!result || result.clarity < PITCH_CLARITY_THRESHOLD) return null;
  return { frequency: result.freq, clarity: result.clarity };
}
