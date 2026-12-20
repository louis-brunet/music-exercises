export interface PitchFrame {
  frequency: number;
  midi: number;
  note: string;
  cents: number;
  clarity: number;
  time: number;
}
const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export function hzToPitch(hz: number): Omit<PitchFrame, 'time' | 'clarity'> {
  const midi = 69 + 12 * Math.log2(hz / 440);
  const rounded = Math.round(midi);
  return {
    frequency: hz,
    midi,
    note: `${names[((rounded % 12) + 12) % 12]}${String(Math.floor(rounded / 12) - 1)}`,
    cents: Math.round((midi - rounded) * 100),
  };
}
// YIN difference-function estimator, with a confidence gate and a trumpet-friendly low-frequency search range.
export function detectPitch(
  buf: Float32Array,
  sampleRate: number,
): { frequency: number; clarity: number } | null {
  const size = buf.length,
    minTau = Math.floor(sampleRate / 1100),
    maxTau = Math.min(Math.floor(sampleRate / 130), Math.floor(size / 2));
  if (maxTau <= minTau) return null;
  let rms = 0;
  for (let i = 0; i < size; i++) rms += buf[i] * buf[i];
  rms = Math.sqrt(rms / size);
  if (rms < 0.008) return null;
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
  while (tau < maxTau && cmnd[tau] > 0.16) tau++;
  if (tau === maxTau) return null;
  while (tau + 1 <= maxTau && cmnd[tau + 1] < cmnd[tau]) tau++;
  const clarity = 1 - cmnd[tau];
  if (clarity < 0.72) return null;
  const a = cmnd[tau - 1] ?? cmnd[tau],
    b = cmnd[tau],
    c = cmnd[tau + 1] ?? b;
  const shift = (a - c) / (2 * (a - 2 * b + c) || 1);
  return { frequency: sampleRate / (tau + shift), clarity };
}
