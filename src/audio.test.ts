import { describe, expect, it } from 'vitest';
import { detectPitch, hzToPitch } from './audio';

const sine = (hz: number, sampleRate = 48000, size = 2048, amplitude = 0.5) => {
  const buf = new Float32Array(size);
  for (let i = 0; i < size; i++) buf[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / sampleRate);
  return buf;
};

const harmonicTone = (
  hz: number,
  coefficients: number[],
  sampleRate = 48000,
  size = 2048,
  amplitude = 0.3,
) => {
  const buf = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    let value = 0;
    for (let k = 0; k < coefficients.length; k++) {
      value += coefficients[k] * Math.sin((2 * Math.PI * hz * (k + 1) * i) / sampleRate);
    }
    buf[i] = amplitude * value;
  }
  return buf;
};

const noise = (amplitude: number, size = 2048, seed = 1) => {
  const buf = new Float32Array(size);
  let state = seed;
  for (let i = 0; i < size; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    buf[i] = ((state / 4294967296) * 2 - 1) * amplitude;
  }
  return buf;
};

const mix = (a: Float32Array, b: Float32Array) => {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] + b[i];
  return out;
};

describe('hzToPitch', () => {
  it('maps A4 = 440 Hz to A4 with zero cents', () => {
    const pitch = hzToPitch(440);
    expect(pitch.note).toBe('A4');
    expect(pitch.midi).toBeCloseTo(69, 6);
    expect(pitch.cents).toBe(0);
  });

  it('names C4 and B-flat 3 from their frequencies', () => {
    expect(hzToPitch(261.6256).note).toBe('C4');
    expect(hzToPitch(233.0819).note).toBe('B♭3');
  });

  it('reports positive cents for a sharp A4', () => {
    expect(hzToPitch(440 * 2 ** (20 / 1200)).cents).toBe(20);
  });

  it('accepts an A4 tuning reference override', () => {
    expect(hzToPitch(442, 442).note).toBe('A4');
    expect(hzToPitch(442, 442).cents).toBe(0);
    expect(hzToPitch(440, 442).cents).toBeLessThan(0);
  });

  it('uses flat-friendly note spelling', () => {
    expect(hzToPitch(369.9944).note).toBe('G♭4');
    expect(hzToPitch(311.127).note).toBe('E♭4');
  });
});

describe('detectPitch', () => {
  it('detects a 440 Hz sine wave', () => {
    const result = detectPitch(sine(440), 48000);
    expect(result).not.toBeNull();
    if (!result) throw new Error('expected pitch detection result');
    expect(result.frequency).toBeCloseTo(440, 0);
    expect(result.clarity).toBeGreaterThan(0.8);
  });

  it('detects a 261.63 Hz sine wave', () => {
    const result = detectPitch(sine(261.6256), 48000);
    expect(result).not.toBeNull();
    if (!result) throw new Error('expected pitch detection result');
    expect(result.frequency).toBeCloseTo(261.63, 0);
  });

  it('rejects silence and very quiet input', () => {
    expect(detectPitch(new Float32Array(2048), 48000)).toBeNull();
    expect(detectPitch(new Float32Array(0), 48000)).toBeNull();
    expect(detectPitch(sine(440, 48000, 2048, 0.001), 48000)).toBeNull();
  });

  it('detects lower trumpet-register notes from the analyser tail', () => {
    for (const hz of [165, 233]) {
      const result = detectPitch(sine(hz, 48000, 4096), 48000);
      expect(result).not.toBeNull();
      if (!result) throw new Error('expected pitch detection result');
      expect(result.frequency).toBeCloseTo(hz, 0);
      expect(result.clarity).toBeGreaterThan(0.8);
    }
  });

  it('uses all samples when the buffer is shorter than 2048', () => {
    const result = detectPitch(sine(440, 48000, 1024), 48000);
    expect(result).not.toBeNull();
    if (!result) throw new Error('expected pitch detection result');
    expect(result.frequency).toBeCloseTo(440, 0);
  });

  it('detects harmonic-rich tones with strong upper partials', () => {
    const cases = [
      { hz: 233, coefficients: [0.4, 1, 0.6, 0.3, 0.15] },
      { hz: 165, coefficients: [0.3, 0.4, 1, 0.4, 0.2] },
    ];
    for (const { hz, coefficients } of cases) {
      const result = detectPitch(harmonicTone(hz, coefficients), 48000);
      expect(result).not.toBeNull();
      if (!result) throw new Error('expected pitch detection result');
      expect(result.frequency).toBeCloseTo(hz, 0);
    }
  });

  it('accepts quiet low-frequency signals above the RMS floor', () => {
    for (const hz of [165, 233]) {
      const result = detectPitch(sine(hz, 48000, 2048, 0.004), 48000);
      expect(result).not.toBeNull();
      if (!result) throw new Error('expected pitch detection result');
      expect(result.frequency).toBeCloseTo(hz, 0);
    }
  });

  it('rejects white noise and noise-dominated low tones with clarity margin', () => {
    expect(detectPitch(noise(0.004), 48000)).toBeNull();
    expect(detectPitch(noise(0.05), 48000)).toBeNull();
    expect(detectPitch(mix(sine(165, 48000, 2048, 0.008), noise(0.02, 2048, 2)), 48000)).toBeNull();
  });

  it('analyses only the latest 2048 samples of the analyser buffer', () => {
    const buffer = new Float32Array(4096);
    buffer.set(sine(440, 48000, 2048), 0);
    buffer.set(sine(261.6256, 48000, 2048), 2048);
    const result = detectPitch(buffer, 48000);
    expect(result).not.toBeNull();
    if (!result) throw new Error('expected pitch detection result');
    expect(result.frequency).toBeCloseTo(261.63, 0);

    const silentTail = new Float32Array(4096);
    silentTail.set(sine(440, 48000, 2048), 0);
    expect(detectPitch(silentTail, 48000)).toBeNull();
  });
});
