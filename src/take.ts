// Tail sample count for short-window RMS (~21 ms at 48 kHz); higher = steadier, more timing smear.
export const ONSET_RMS_WINDOW_SAMPLES = 1024;
// Upper frequency bound for spectral flux bins; keeps trumpet harmonics, ignores ultrasonic noise.
export const ONSET_FLUX_MAX_HZ = 8000;
// Pitch analysis throttle (ms); YIN over the full analyser window is too costly for every rAF tick.
export const PITCH_ANALYSIS_INTERVAL_MS = 45;

export interface PitchObservation {
  frequencyHz: number;
  midi: number;
  clarity: number;
}

export interface TakeFrame {
  timeMs: number;
  rms: number;
  flux: number;
  pitch: PitchObservation | null;
}

export interface TakeStream {
  frames: TakeFrame[];
}

// RMS of the most recent window samples so the energy reflects the current attack, not the older buffer tail.
export function shortWindowRms(
  buffer: Float32Array,
  windowSamples = ONSET_RMS_WINDOW_SAMPLES,
): number {
  if (buffer.length === 0) return 0;
  const samples = Math.min(Math.max(1, Math.floor(windowSamples)), buffer.length);
  let sum = 0;
  for (let i = buffer.length - samples; i < buffer.length; i++) {
    const value = buffer[i];
    sum += value * value;
  }
  return Math.sqrt(sum / samples);
}

const dbToLinear = (db: number): number => 10 ** (db / 20);
const FLUX_EPSILON = 1e-12;

// Reuses one previous-magnitude buffer per take so flux capture allocates nothing per frame.
export class SpectralFluxMeter {
  private readonly binCount: number;
  private readonly binHz: number;
  private readonly previous: Float64Array;
  private initialised = false;

  constructor(sampleRate: number, fftSize: number) {
    this.binHz = sampleRate / fftSize;
    this.binCount = Math.min(
      Math.floor(fftSize / 2),
      Math.floor(ONSET_FLUX_MAX_HZ / this.binHz) + 1,
    );
    this.previous = new Float64Array(this.binCount);
  }

  update(frequencyDb: Float32Array): number {
    const binCount = Math.min(this.binCount, frequencyDb.length);
    if (!this.initialised) {
      for (let i = 0; i < binCount; i++) {
        this.previous[i] = dbToLinear(frequencyDb[i]);
      }
      this.initialised = true;
      return 0;
    }

    let rise = 0;
    let currentSum = 0;
    let previousSum = 0;
    for (let i = 0; i < binCount; i++) {
      const current = dbToLinear(frequencyDb[i]);
      const previous = this.previous[i];
      currentSum += current;
      previousSum += previous;
      rise += Math.max(0, current - previous);
      this.previous[i] = current;
    }
    return rise / (currentSum + previousSum + FLUX_EPSILON);
  }
}
