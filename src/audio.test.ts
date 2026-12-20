import { describe, expect, it } from 'vitest';
import { detectPitch, hzToPitch } from './audio';

const sine = (hz: number, sampleRate = 48000, size = 2048, amplitude = 0.5) => {
  const buf = new Float32Array(size);
  for (let i = 0; i < size; i++) buf[i] = amplitude * Math.sin((2 * Math.PI * hz * i) / sampleRate);
  return buf;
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
    expect(result.clarity).toBeGreaterThan(0.7);
  });

  it('detects a 261.63 Hz sine wave', () => {
    const result = detectPitch(sine(261.6256), 48000);
    expect(result).not.toBeNull();
    if (!result) throw new Error('expected pitch detection result');
    expect(result.frequency).toBeCloseTo(261.63, 0);
  });

  it('rejects silence and very quiet input', () => {
    expect(detectPitch(new Float32Array(2048), 48000)).toBeNull();
    expect(detectPitch(sine(440, 48000, 2048, 0.001), 48000)).toBeNull();
  });
});
