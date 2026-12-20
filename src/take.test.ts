import { describe, expect, it } from 'vitest';
import {
  ONSET_FLUX_MAX_HZ,
  ONSET_RMS_WINDOW_SAMPLES,
  SpectralFluxMeter,
  shortWindowRms,
} from './take';

const SAMPLE_RATE = 48000;
const FFT_SIZE = 4096;
const BIN_HZ = SAMPLE_RATE / FFT_SIZE;

const spectrum = (bins: [number, number][] = []): Float32Array => {
  const data = new Float32Array(FFT_SIZE / 2);
  data.fill(-Infinity);
  for (const [bin, db] of bins) data[bin] = db;
  return data;
};

describe('shortWindowRms', () => {
  it('returns 0 for silence', () => {
    expect(shortWindowRms(new Float32Array(FFT_SIZE))).toBe(0);
    expect(shortWindowRms(new Float32Array())).toBe(0);
  });

  it('uses only the tail window samples', () => {
    const buffer = new Float32Array(FFT_SIZE);
    buffer.fill(1, 0, FFT_SIZE - ONSET_RMS_WINDOW_SAMPLES);
    buffer.fill(0.5, FFT_SIZE - ONSET_RMS_WINDOW_SAMPLES);
    expect(shortWindowRms(buffer)).toBeCloseTo(0.5, 6);

    const short = new Float32Array([1, 1, 1, 1]);
    expect(shortWindowRms(short)).toBe(1);
    expect(shortWindowRms(short, 2)).toBe(1);
  });
});

describe('SpectralFluxMeter', () => {
  it('returns 0 for the first frame and for identical spectra', () => {
    const meter = new SpectralFluxMeter(SAMPLE_RATE, FFT_SIZE);
    const frame = spectrum([[10, -40]]);
    expect(meter.update(frame)).toBe(0);
    expect(meter.update(frame)).toBe(0);
  });

  it('reports positive normalised dB-to-linear change for a spectral rise', () => {
    const meter = new SpectralFluxMeter(SAMPLE_RATE, FFT_SIZE);
    meter.update(spectrum([[0, 0]]));
    const flux = meter.update(
      spectrum([
        [0, 0],
        [1, -20],
      ]),
    );
    expect(flux).toBeCloseTo(0.1 / 2.1, 6);
    expect(flux).toBeGreaterThan(0);
    expect(flux).toBeLessThanOrEqual(1);
  });

  it('ignores bins above the flux frequency limit', () => {
    const meter = new SpectralFluxMeter(SAMPLE_RATE, FFT_SIZE);
    const above = Math.ceil(ONSET_FLUX_MAX_HZ / BIN_HZ) + 1;
    meter.update(
      spectrum([
        [0, 0],
        [above, -120],
      ]),
    );
    const flux = meter.update(
      spectrum([
        [0, 0],
        [above, 0],
      ]),
    );
    expect(flux).toBe(0);
  });
});
