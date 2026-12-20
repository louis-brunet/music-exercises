import { describe, expect, it } from 'vitest';
import { PITCH_CLARITY_THRESHOLD } from './audio';
import { STALE_TIMEOUT_MS, TunerTracker, UNRELIABLE_READING, tunerDisplay } from './tuner';
import type { ReliableTunerReading, TunerDetection, TunerReading } from './tuner';

const detection = (midi: number, time: number, clarity = 0.95): TunerDetection => ({
  frequency: 440 * 2 ** ((midi - 69) / 12),
  midi,
  clarity,
  time,
});

const reliable = (reading: TunerReading): ReliableTunerReading => {
  if (reading.status !== 'reliable') throw new Error('expected reliable reading');
  return reading;
};

const feed = (
  tracker: TunerTracker,
  midis: number[],
  times: number[],
  clarity = 0.95,
): TunerReading[] =>
  midis.map((midi, i) => tracker.update(detection(midi, times[i], clarity), times[i]));

const reading = (midi: number, cents: number, frequencyHz = 440): ReliableTunerReading => ({
  status: 'reliable',
  frequencyHz,
  midi,
  cents,
  clarity: 0.95,
});

describe('TunerTracker confidence gate', () => {
  it('accepts samples at the detector clarity threshold', () => {
    const tracker = new TunerTracker();
    const result = reliable(tracker.update(detection(69, 0, PITCH_CLARITY_THRESHOLD), 0));
    expect(result.midi).toBeCloseTo(69, 6);
  });

  it('rejects low-clarity samples and unreasonable frequencies', () => {
    const tracker = new TunerTracker();
    expect(tracker.update(detection(69, 0, PITCH_CLARITY_THRESHOLD - 0.01), 0).status).toBe(
      'unreliable',
    );
    expect(
      tracker.update({ frequency: Number.NaN, midi: 69, clarity: 0.95, time: 50 }, 50).status,
    ).toBe('unreliable');
    expect(tracker.update({ frequency: 10, midi: 69, clarity: 0.95, time: 100 }, 100).status).toBe(
      'unreliable',
    );
    expect(
      tracker.update({ frequency: 5000, midi: 69, clarity: 0.95, time: 150 }, 150).status,
    ).toBe('unreliable');
  });

  it('ignores isolated low-clarity frames but goes unreliable after a stale gap', () => {
    const tracker = new TunerTracker();
    const first = reliable(tracker.update(detection(69, 0), 0));
    expect(first.frequencyHz).toBeCloseTo(440, 3);
    const lowClarity = tracker.update(detection(81, 50, PITCH_CLARITY_THRESHOLD - 0.01), 50);
    expect(lowClarity.status).toBe('reliable');
    expect(reliable(lowClarity).midi).toBeCloseTo(69, 6);
    expect(tracker.update(null, STALE_TIMEOUT_MS).status).toBe('reliable');
    expect(tracker.update(null, STALE_TIMEOUT_MS + 1).status).toBe('unreliable');
  });

  it('holds a sustained low note through intermittent failed frames', () => {
    const tracker = new TunerTracker();
    for (let i = 0; i < 40; i++) {
      const time = i * 50;
      const update =
        i % 6 === 4
          ? tracker.update(null, time)
          : i % 6 === 5
            ? tracker.update(detection(50, time, PITCH_CLARITY_THRESHOLD - 0.01), time)
            : tracker.update(detection(50, time), time);
      expect(update.status).toBe('reliable');
      expect(reliable(update).midi).toBeCloseTo(50, 6);
    }
  });

  it('refreshes confidence time on suppressed octave frames', () => {
    const tracker = new TunerTracker();
    feed(tracker, [69], [0]);
    const glitch = reliable(tracker.update(detection(81, 500), 500));
    expect(glitch.midi).toBeCloseTo(69, 6);
    const held = reliable(tracker.update(null, 500 + STALE_TIMEOUT_MS - 1));
    expect(held.midi).toBeCloseTo(69, 6);
    expect(tracker.update(null, 500 + STALE_TIMEOUT_MS + 1).status).toBe('unreliable');
  });

  it('starts fresh after a stale gap instead of resurrecting the old note', () => {
    const tracker = new TunerTracker();
    tracker.update(detection(69, 0), 0);
    const fresh = reliable(
      tracker.update(detection(81, STALE_TIMEOUT_MS + 100), STALE_TIMEOUT_MS + 100),
    );
    expect(fresh.midi).toBeCloseTo(81, 6);
  });
});

describe('TunerTracker smoothing', () => {
  it('stabilizes vibrato and jitter with a median window', () => {
    const tracker = new TunerTracker();
    const readings = feed(tracker, [69.25, 68.75, 69.3, 68.7, 69.1], [0, 50, 100, 150, 200]);
    const result = reliable(readings[readings.length - 1]);
    expect(result.midi).toBeCloseTo(69.1, 6);
    expect(result.cents).toBe(10);
    expect(result.frequencyHz).toBeCloseTo(440 * 2 ** (0.1 / 12), 3);
  });

  it('rejects a single-frame pitch outlier inside the window', () => {
    const tracker = new TunerTracker();
    const readings = feed(tracker, [69, 69, 69, 69, 70], [0, 50, 100, 150, 200]);
    const result = reliable(readings[readings.length - 1]);
    expect(result.midi).toBeCloseTo(69, 6);
    expect(result.cents).toBe(0);
  });
});

describe('TunerTracker octave-jump suppression', () => {
  it('ignores single and double octave glitches and keeps the stable note', () => {
    const tracker = new TunerTracker();
    feed(tracker, [69, 69, 69, 69, 69], [0, 50, 100, 150, 200]);
    const glitches = feed(tracker, [81, 81, 57], [250, 300, 350]);
    for (const update of glitches) {
      const current = reliable(update);
      expect(current.midi).toBeCloseTo(69, 6);
      expect(current.cents).toBe(0);
    }
  });

  it('does not treat a major-seventh leap as an octave glitch', () => {
    const tracker = new TunerTracker();
    feed(tracker, [60], [0]);
    const next = reliable(tracker.update(detection(71, 50), 50));
    expect(next.midi).toBeCloseTo(71, 6);
  });
});

describe('TunerTracker note changes and staleness', () => {
  it('follows a sustained non-octave note change within a few frames', () => {
    const tracker = new TunerTracker();
    feed(tracker, [69, 69, 69, 69, 69], [0, 50, 100, 150, 200]);
    const readings = feed(tracker, [71, 71, 71], [250, 300, 350]);
    expect(reliable(readings[0]).midi).toBeCloseTo(69, 6);
    expect(reliable(readings[1]).midi).toBeCloseTo(69, 6);
    expect(reliable(readings[2]).midi).toBeCloseTo(71, 6);
  });

  it('accepts a sustained real octave change after confirmation', () => {
    const tracker = new TunerTracker();
    feed(tracker, [69, 69, 69, 69, 69], [0, 50, 100, 150, 200]);
    const readings = feed(tracker, [81, 81, 81], [250, 300, 350]);
    expect(reliable(readings[0]).midi).toBeCloseTo(69, 6);
    expect(reliable(readings[1]).midi).toBeCloseTo(69, 6);
    expect(reliable(readings[2]).midi).toBeCloseTo(81, 6);
  });

  it('becomes unreliable after the stale timeout and supports reset', () => {
    const tracker = new TunerTracker();
    const first = reliable(tracker.update(detection(69, 1000), 1000));
    expect(first.midi).toBeCloseTo(69, 6);
    expect(tracker.update(null, 1000 + STALE_TIMEOUT_MS).status).toBe('reliable');
    expect(tracker.update(null, 1000 + STALE_TIMEOUT_MS + 1).status).toBe('unreliable');
    expect(tracker.update(null, 1000 + STALE_TIMEOUT_MS + 400)).toBe(UNRELIABLE_READING);

    tracker.update(detection(69, 3000), 3000);
    tracker.reset();
    expect(tracker.update(detection(69, 3100), 3100).status).toBe('reliable');
  });

  it('keeps a reliable out-of-tune note with its cents deviation', () => {
    const tracker = new TunerTracker();
    const readings = feed(tracker, [60.3, 60.3, 60.3, 60.3, 60.3], [0, 50, 100, 150, 200]);
    const result = reliable(readings[readings.length - 1]);
    expect(result.status).toBe('reliable');
    expect(result.cents).toBe(30);
    expect(result.midi).toBeCloseTo(60.3, 6);
  });
});

describe('tunerDisplay', () => {
  it('transposes written display by a major second but keeps frequency and cents', () => {
    const concert = tunerDisplay(reading(58, 0, 233.0819), 'concert');
    const written = tunerDisplay(reading(58, 0, 233.0819), 'written');
    expect(concert).toMatchObject({
      status: 'reliable',
      note: 'B♭3',
      cents: 0,
      frequencyHz: 233.0819,
      indicator: 'in-tune',
    });
    expect(written).toMatchObject({
      status: 'reliable',
      note: 'C4',
      cents: 0,
      frequencyHz: 233.0819,
      indicator: 'in-tune',
    });

    const sharpConcert = tunerDisplay(reading(60.2, 20, 263), 'concert');
    const sharpWritten = tunerDisplay(reading(60.2, 20, 263), 'written');
    expect(sharpConcert.note).toBe('C4');
    expect(sharpWritten.note).toBe('D4');
    expect(sharpConcert.cents).toBe(20);
    expect(sharpWritten.cents).toBe(20);
    expect(sharpConcert.frequencyHz).toBe(263);
    expect(sharpWritten.frequencyHz).toBe(263);
    expect(sharpConcert.indicator).toBe('sharp');
    expect(sharpWritten.indicator).toBe('sharp');
  });

  it('uses flat-friendly spelling and never sharps', () => {
    const labels: string[] = [];
    for (let midi = 58; midi < 72; midi++) {
      for (const mode of ['concert', 'written'] as const) {
        const display = tunerDisplay(reading(midi, 0), mode);
        expect(display.status).toBe('reliable');
        if (display.status !== 'reliable') continue;
        labels.push(display.note);
        expect(display.note).not.toContain('♯');
      }
    }
    expect(labels).toContain('B♭3');
    expect(labels).toContain('C4');
  });

  it('derives in-tune, sharp, and flat indicators from cents', () => {
    expect(tunerDisplay(reading(60, 5), 'concert')).toMatchObject({ indicator: 'in-tune' });
    expect(tunerDisplay(reading(60, -5), 'concert')).toMatchObject({ indicator: 'in-tune' });
    expect(tunerDisplay(reading(60, 6), 'concert')).toMatchObject({ indicator: 'sharp' });
    expect(tunerDisplay(reading(60, -6), 'concert')).toMatchObject({ indicator: 'flat' });
  });

  it('shows no confident note for an unreliable reading', () => {
    expect(tunerDisplay(UNRELIABLE_READING, 'written')).toEqual({
      status: 'unreliable',
      note: '—',
      cents: null,
      frequencyHz: null,
      indicator: null,
    });
  });
});
