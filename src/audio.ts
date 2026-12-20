import { midiToSpelling, spellingLabel } from './domain';

// Raise to accept noisier YIN frames; lower if room noise causes false notes.
export const YIN_CMND_THRESHOLD = 0.35;
// Minimum YIN clarity; keep aligned with YIN_CMND_THRESHOLD (clarity = 1 - CMND).
export const PITCH_CLARITY_THRESHOLD = 0.65;
// RMS floor after ANALYSIS_GAIN; lower for quieter mics, raise to reject room noise.
export const MIN_RMS = 0.0018;
export const MIN_PITCH_FREQUENCY_HZ = 130;
export const MAX_PITCH_FREQUENCY_HZ = 1100;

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
// YIN difference-function estimator, with a confidence gate and a trumpet-friendly low-frequency search range.
export function detectPitch(
  buf: Float32Array,
  sampleRate: number,
): { frequency: number; clarity: number } | null {
  const size = buf.length,
    minTau = Math.floor(sampleRate / MAX_PITCH_FREQUENCY_HZ),
    maxTau = Math.min(Math.floor(sampleRate / MIN_PITCH_FREQUENCY_HZ), Math.floor(size / 2));
  if (maxTau <= minTau) return null;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / size);
  if (rms < MIN_RMS) return null;
  const diff = new Float32Array(maxTau + 1);
  for (let tau = 1; tau <= maxTau; tau++) {
    let sum = 0;
    for (let i = 0; i < size - maxTau; i++) {
      const d = buf[i] - buf[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }
  const cmnd = new Float32Array(maxTau + 1);
  let running = 0;
  cmnd[0] = 1;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += diff[tau];
    cmnd[tau] = running ? (diff[tau] * tau) / running : 1;
  }
  let tau = minTau;
  while (tau <= maxTau && cmnd[tau] > YIN_CMND_THRESHOLD) tau++;
  if (tau > maxTau) return null;
  while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) tau++;
  const clarity = 1 - cmnd[tau];
  if (clarity < PITCH_CLARITY_THRESHOLD) return null;
  const a = cmnd[tau - 1] ?? cmnd[tau],
    b = cmnd[tau],
    c = cmnd[tau + 1] ?? b;
  const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
  return { frequency: sampleRate / (tau + shift), clarity };
}
