import { describe, expect, it } from 'vitest';
import { C_MAJOR_SCALE, expectedOnsetMs } from './domain';
import type { Exercise } from './domain';
import {
  classifyRhythmDeviation,
  detectOnsets,
  evaluateRhythm,
  roundedMeanAbsolute,
} from './rhythm';
import type { OnsetDetectionOptions, RhythmStatus } from './rhythm';
import type { PitchObservation, TakeFrame } from './take';

const expectedAt = (tempoBpm = 100) =>
  C_MAJOR_SCALE.events.map((event) => expectedOnsetMs(event, C_MAJOR_SCALE, tempoBpm));

const onsetsAt = (times: number[]) => times.map((timeMs) => ({ timeMs }));

const evaluate = (times: number[], tempoBpm = 100, latencyOffsetMs?: number) =>
  evaluateRhythm(C_MAJOR_SCALE, onsetsAt(times), tempoBpm, { latencyOffsetMs });

describe('classifyRhythmDeviation', () => {
  const cases: [number, Exclude<RhythmStatus, 'missing'>][] = [
    [-40, 'green'],
    [40, 'green'],
    [-41, 'orange'],
    [41, 'orange'],
    [-100, 'orange'],
    [100, 'orange'],
    [-101, 'red'],
    [101, 'red'],
  ];

  it('classifies exact millisecond-rounded boundaries', () => {
    for (const [deviation, status] of cases) {
      expect(classifyRhythmDeviation(deviation)).toBe(status);
    }
    expect(classifyRhythmDeviation(40.4)).toBe('green');
    expect(classifyRhythmDeviation(40.5)).toBe('orange');
  });
});

describe('evaluateRhythm thresholds', () => {
  it('applies exact boundaries to deviations with early/late signs', () => {
    const cases: [number, RhythmStatus][] = [
      [-40, 'green'],
      [40, 'green'],
      [-41, 'orange'],
      [41, 'orange'],
      [-100, 'orange'],
      [100, 'orange'],
      [-101, 'red'],
      [101, 'red'],
    ];
    for (const [deviation, status] of cases) {
      const result = evaluateRhythm(C_MAJOR_SCALE, onsetsAt([deviation]), 100);
      expect(result.notes[0]).toEqual({
        onsetMs: deviation,
        rawOnsetTimeMs: deviation,
        status,
      });
      expect(result.extraOnsetsMs).toEqual([]);
      expect(result.notes).toHaveLength(15);
    }
  });

  it('reports positive deviations as late and negative as early', () => {
    const result = evaluate([0, 600 + 50, 1200 - 50], 100);
    expect(result.notes[0]).toEqual({ onsetMs: 0, rawOnsetTimeMs: 0, status: 'green' });
    expect(result.notes[1]).toEqual({ onsetMs: 50, rawOnsetTimeMs: 650, status: 'orange' });
    expect(result.notes[2]).toEqual({ onsetMs: -50, rawOnsetTimeMs: 1150, status: 'orange' });
  });

  it('reports an extra onset after applying the latency offset explicitly', () => {
    const result = evaluate([0, 600 + 50, 9000], 100, 50);
    expect(result.notes[1]).toEqual({ onsetMs: 0, rawOnsetTimeMs: 650, status: 'green' });
    expect(result.extraOnsetsMs).toEqual([8950]);
  });
});

describe('evaluateRhythm replay fixtures', () => {
  it('scores all 15 on-time notes as green', () => {
    const times = expectedAt(100);
    const result = evaluate(times, 100);
    expect(result.notes).toHaveLength(15);
    expect(result.notes).toEqual(
      times.map((timeMs) => ({ onsetMs: 0, rawOnsetTimeMs: timeMs, status: 'green' })),
    );
    expect(result.extraOnsetsMs).toEqual([]);
  });

  it('scores an early/late mix independently per expected note', () => {
    const deviations = [-35, 35, -60, 60, -110, 110, 0, 0, -40, 40, -41, 41, -100, 100, 0];
    const statuses: RhythmStatus[] = [
      'green',
      'green',
      'orange',
      'orange',
      'red',
      'red',
      'green',
      'green',
      'green',
      'green',
      'orange',
      'orange',
      'orange',
      'orange',
      'green',
    ];
    const times = expectedAt(100).map((time, i) => time + deviations[i]);
    const result = evaluate(times, 100);
    result.notes.forEach((note, i) => {
      expect(note.onsetMs).toBe(deviations[i]);
      expect(note.rawOnsetTimeMs).toBe(times[i]);
      expect(note.status).toBe(statuses[i]);
    });
    expect(result.extraOnsetsMs).toEqual([]);
  });

  it('marks a skipped note as missing while keeping it in the evaluated count', () => {
    const times = expectedAt(100).filter((_, i) => i !== 5);
    const result = evaluate(times, 100);
    expect(result.notes).toHaveLength(15);
    expect(result.notes[5]).toEqual({ onsetMs: null, rawOnsetTimeMs: null, status: 'missing' });
    expect(result.notes.filter((note) => note.status === 'green')).toHaveLength(14);
    expect(result.extraOnsetsMs).toEqual([]);
  });

  it('does not let a missing note steal the next note onset', () => {
    const expected = expectedAt(100);
    expected[3] -= 40;
    const times = expected.filter((_, i) => i !== 2);
    const result = evaluate(times, 100);
    expect(result.notes[2]).toEqual({ onsetMs: null, rawOnsetTimeMs: null, status: 'missing' });
    expect(result.notes[3]).toEqual({
      onsetMs: -40,
      rawOnsetTimeMs: expected[3],
      status: 'green',
    });
    expect(result.extraOnsetsMs).toEqual([]);
  });

  it('treats half-beat boundaries as the start of the next window, never the previous note', () => {
    const result = evaluate([expectedAt(100)[2] + 300], 100);
    expect(result.notes[2]).toEqual({ onsetMs: null, rawOnsetTimeMs: null, status: 'missing' });
    expect(result.notes[3]).toEqual({
      onsetMs: -300,
      rawOnsetTimeMs: 1500,
      status: 'red',
    });
    expect(result.extraOnsetsMs).toEqual([]);

    const early = evaluate([expectedAt(100)[2] - 300], 100);
    expect(early.notes[1].status).toBe('missing');
    expect(early.notes[2]).toEqual({ onsetMs: -300, rawOnsetTimeMs: 900, status: 'red' });
  });

  it('assigns the nearest onset in a window and flags the rest as extras', () => {
    const result = evaluate([-100, 50, 120], 100);
    expect(result.notes[0]).toEqual({ onsetMs: 50, rawOnsetTimeMs: 50, status: 'orange' });
    expect(result.extraOnsetsMs).toEqual([-100, 120]);
  });

  it('breaks an in-window distance tie toward the earliest onset', () => {
    const result = evaluate([-100, 100], 100);
    expect(result.notes[0]).toEqual({ onsetMs: -100, rawOnsetTimeMs: -100, status: 'orange' });
    expect(result.extraOnsetsMs).toEqual([100]);
  });

  it('flags onsets before the first window and in the trailing rest as sorted extras', () => {
    const times = [...expectedAt(100), -500, 9000];
    const result = evaluate(times, 100);
    expect(result.notes.every((note) => note.status === 'green')).toBe(true);
    expect(result.extraOnsetsMs).toEqual([-500, 9000]);
  });

  it('returns all notes missing with no extras for an empty onset list', () => {
    const result = evaluate([], 100);
    expect(result.notes).toHaveLength(15);
    expect(
      result.notes.every(
        (note) =>
          note.onsetMs === null && note.rawOnsetTimeMs === null && note.status === 'missing',
      ),
    ).toBe(true);
    expect(result.extraOnsetsMs).toEqual([]);
  });

  it('applies latencyOffsetMs explicitly and defaults to zero', () => {
    const byDefault = evaluateRhythm(C_MAJOR_SCALE, onsetsAt([50]), 100);
    expect(byDefault.notes[0]).toEqual({
      onsetMs: 50,
      rawOnsetTimeMs: 50,
      status: 'orange',
    });

    const shifted = evaluateRhythm(C_MAJOR_SCALE, onsetsAt([50]), 100, { latencyOffsetMs: 50 });
    expect(shifted.notes[0]).toEqual({
      onsetMs: 0,
      rawOnsetTimeMs: 50,
      status: 'green',
    });
  });

  it('uses the tempo beat for expected times and half-beat windows', () => {
    const times120 = expectedAt(120);
    expect(times120[14]).toBe(7000);
    const onTime = evaluate(times120, 120);
    expect(onTime.notes.every((note) => note.status === 'green')).toBe(true);

    const boundary = evaluate([250], 120);
    expect(boundary.notes[0].status).toBe('missing');
    expect(boundary.notes[1]).toEqual({ onsetMs: -250, rawOnsetTimeMs: 250, status: 'red' });
  });

  it('uses tempo-generic windows at 50 BPM and 180 BPM', () => {
    const times50 = expectedAt(50);
    expect(times50[14]).toBe(16800);
    const onTime50 = evaluate(times50, 50);
    expect(onTime50.notes.every((note) => note.status === 'green')).toBe(true);
    const boundary50 = evaluate([times50[1] + 600], 50);
    expect(boundary50.notes[1].status).toBe('missing');
    expect(boundary50.notes[2]).toEqual({
      onsetMs: -600,
      rawOnsetTimeMs: times50[1] + 600,
      status: 'red',
    });

    const times180 = expectedAt(180);
    const onTime180 = evaluate(times180, 180);
    expect(onTime180.notes.every((note) => note.status === 'green')).toBe(true);
    const late180 = evaluate([times180[1] + 50], 180);
    expect(late180.notes[1]).toEqual({
      onsetMs: 50,
      rawOnsetTimeMs: times180[1] + 50,
      status: 'orange',
    });
    const crossed180 = evaluate([times180[1] + 180], 180);
    expect(crossed180.notes[1].status).toBe('missing');
    expect(crossed180.notes[2].status).toBe('red');
    expect(crossed180.notes[2].onsetMs).toBe(Math.round(180 - (times180[2] - times180[1])));
  });

  it('derives expected events from expectedOnsetMs and event count, not fixed indices', () => {
    const customExercise: Exercise = {
      ...C_MAJOR_SCALE,
      id: 'custom',
      events: [0, 1, 3].map((onsetBeats, index) => ({
        ...C_MAJOR_SCALE.events[index],
        index,
        onsetBeats,
      })),
    };
    const result = evaluateRhythm(customExercise, onsetsAt([0, 600, 1800, 1200]), 100);
    expect(result.notes).toHaveLength(3);
    expect(result.notes).toEqual([
      { onsetMs: 0, rawOnsetTimeMs: 0, status: 'green' },
      { onsetMs: 0, rawOnsetTimeMs: 600, status: 'green' },
      { onsetMs: 0, rawOnsetTimeMs: 1800, status: 'green' },
    ]);
    expect(result.extraOnsetsMs).toEqual([1200]);

    const at120 = evaluateRhythm(customExercise, onsetsAt([0, 500, 1500]), 120);
    expect(at120.notes.every((note) => note.status === 'green')).toBe(true);
  });
});

describe('roundedMeanAbsolute', () => {
  it('excludes null measurements and returns null when none remain', () => {
    expect(roundedMeanAbsolute([10, null, -20])).toBe(15);
    expect(roundedMeanAbsolute([0])).toBe(0);
    expect(roundedMeanAbsolute([null, null])).toBeNull();
    expect(roundedMeanAbsolute([])).toBeNull();
  });
});

const QUIET_RMS = 0.001;
const LOUD_RMS = 0.05;
const TEST_OPTIONS: OnsetDetectionOptions = {
  baselineWindowMs: 300,
  rmsFloor: 0.01,
  rmsRiseRatio: 2,
  fluxFloor: 0.05,
  fluxRiseRatio: 2,
  pitchConfirmMs: 120,
  refractoryMs: 100,
};

const pitch = (midi = 60): PitchObservation => ({
  frequencyHz: 440 * 2 ** ((midi - 69) / 12),
  midi,
  clarity: 0.9,
});

const makeFrames = (
  endMs: number,
  override: (timeMs: number) => Partial<TakeFrame> = () => ({}),
  startMs = 0,
): TakeFrame[] => {
  const result: TakeFrame[] = [];
  for (let timeMs = startMs; timeMs <= endMs; timeMs += 16) {
    result.push({ timeMs, rms: QUIET_RMS, flux: 0, pitch: null, ...override(timeMs) });
  }
  return result;
};

describe('detectOnsets', () => {
  it('timestamps a confirmed attack at the energy rise, not the later pitch time', () => {
    const result = detectOnsets(
      makeFrames(1200, (timeMs) => ({
        rms: timeMs >= 400 ? LOUD_RMS : QUIET_RMS,
        pitch: timeMs >= 480 ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }]);
  });

  it('confirms a wrong pitch detection', () => {
    const result = detectOnsets(
      makeFrames(900, (timeMs) => ({
        rms: timeMs >= 400 ? LOUD_RMS : QUIET_RMS,
        pitch: timeMs >= 480 ? pitch(70) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }]);
  });

  it('rejects an energy rise with no pitch inside the confirmation window', () => {
    const result = detectOnsets(
      makeFrames(1200, (timeMs) => ({
        rms: timeMs >= 400 ? LOUD_RMS : QUIET_RMS,
        pitch: timeMs >= 560 ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([]);
  });

  it('rejects a noise spike with no pitch', () => {
    const result = detectOnsets(
      makeFrames(800, (timeMs) => ({
        rms: timeMs === 400 ? 0.2 : QUIET_RMS,
        flux: timeMs === 400 ? 0.3 : 0,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([]);
  });

  it('emits a legato flux rise at constant energy when pitch confirms', () => {
    const result = detectOnsets(
      makeFrames(1200, (timeMs) => ({
        rms: LOUD_RMS,
        flux: timeMs === 400 ? 0.5 : 0,
        pitch: timeMs >= 400 ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }]);
  });

  it('still emits separate legato flux transitions after the baseline window', () => {
    const result = detectOnsets(
      makeFrames(1400, (timeMs) => ({
        rms: LOUD_RMS,
        flux: timeMs === 400 || timeMs === 1008 ? 0.5 : 0,
        pitch: timeMs >= 400 ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }, { timeMs: 1008 }]);
  });

  it('does not retrigger on a sustained steady tail', () => {
    const result = detectOnsets(
      makeFrames(2000, (timeMs) => ({
        rms: timeMs >= 400 ? LOUD_RMS : QUIET_RMS,
        pitch: timeMs >= 480 ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }]);
  });

  it('does not retrigger on repeated vibrato flux spikes during a held note', () => {
    const result = detectOnsets(
      makeFrames(1600, (timeMs) => ({
        rms: timeMs >= 400 ? LOUD_RMS : QUIET_RMS,
        flux: timeMs >= 400 && (timeMs - 400) % 160 === 0 ? 0.3 : 0,
        pitch: timeMs >= 480 ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }]);
  });

  it('merges duplicate rise frames within the refractory window to the earliest', () => {
    const result = detectOnsets(
      makeFrames(1000, (timeMs) => ({
        rms: timeMs === 400 || timeMs === 432 ? LOUD_RMS : QUIET_RMS,
        pitch: timeMs >= 448 ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }]);
  });

  it('emits a second note after the refractory gap', () => {
    const result = detectOnsets(
      makeFrames(1200, (timeMs) => ({
        rms:
          (timeMs >= 400 && timeMs < 464) || (timeMs >= 640 && timeMs < 704) ? LOUD_RMS : QUIET_RMS,
        pitch:
          (timeMs >= 480 && timeMs < 528) || (timeMs >= 720 && timeMs < 768) ? pitch(60) : null,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: 400 }, { timeMs: 640 }]);
  });

  it('produces no onsets for low-level noise below the floor', () => {
    const result = detectOnsets(
      makeFrames(1200, (timeMs) => ({
        rms: timeMs % 64 === 0 ? 0.008 : 0.004,
        flux: 0.02,
      })),
      TEST_OPTIONS,
    );
    expect(result).toEqual([]);
  });

  it('preserves sorted negative count-in timestamps', () => {
    const result = detectOnsets(
      makeFrames(
        160,
        (timeMs) => ({
          rms: timeMs === -400 || timeMs === 0 ? LOUD_RMS : QUIET_RMS,
          pitch:
            (timeMs >= -352 && timeMs <= -320) || (timeMs >= 32 && timeMs <= 64) ? pitch(60) : null,
        }),
        -800,
      ),
      TEST_OPTIONS,
    );
    expect(result).toEqual([{ timeMs: -400 }, { timeMs: 0 }]);
  });

  it('sorts onsets when input frames are unsorted', () => {
    const frames = makeFrames(1200, (timeMs) => ({
      rms:
        (timeMs >= 400 && timeMs < 464) || (timeMs >= 640 && timeMs < 704) ? LOUD_RMS : QUIET_RMS,
      pitch: (timeMs >= 480 && timeMs < 528) || (timeMs >= 720 && timeMs < 768) ? pitch(60) : null,
    })).reverse();
    expect(detectOnsets(frames, TEST_OPTIONS)).toEqual([{ timeMs: 400 }, { timeMs: 640 }]);
  });

  it('detects a soft attack over a loud tail with default tuning and slow pitch', () => {
    const result = detectOnsets(
      makeFrames(1400, (timeMs) => ({
        rms: timeMs >= 608 ? 0.034 : 0.02,
        flux: timeMs === 608 ? 0.004 : 0,
        pitch: timeMs >= 816 && timeMs % 48 === 0 ? pitch(62) : null,
      })),
    );
    expect(result).toEqual([{ timeMs: 608 }]);
  });

  it('detects a smooth slurred half-step transition from a low flux hump with default tuning', () => {
    const fluxHump: Record<number, number> = {
      576: 0.002,
      592: 0.004,
      608: 0.007,
      624: 0.009,
      640: 0.007,
      656: 0.004,
      672: 0.002,
    };
    const result = detectOnsets(
      makeFrames(1400, (timeMs) => ({
        rms: LOUD_RMS,
        flux: fluxHump[timeMs] ?? 0,
        pitch: timeMs % 48 === 0 ? pitch(timeMs >= 640 ? 61 : 60) : null,
      })),
    );
    expect(result).toEqual([{ timeMs: 624 }]);
  });

  it('detects a legato flux bump after a sustained high-flux state with default tuning', () => {
    const result = detectOnsets(
      makeFrames(1400, (timeMs) => ({
        rms: LOUD_RMS,
        flux: timeMs === 1008 ? 0.08 : 0.05,
        pitch: timeMs % 48 === 0 ? pitch(timeMs >= 1008 ? 62 : 60) : null,
      })),
    );
    expect(result).toEqual([{ timeMs: 1008 }]);
  });

  it('anchors a legato transition after oscillating high-flux vibrato to the transition frame', () => {
    const result = detectOnsets(
      makeFrames(1400, (timeMs) => ({
        rms: LOUD_RMS,
        flux: timeMs === 1008 ? 0.08 : timeMs % 64 === 0 ? 0.05 : 0.03,
        pitch: timeMs % 48 === 0 ? pitch(timeMs >= 1008 ? 62 : 60) : null,
      })),
    );
    expect(result).toEqual([{ timeMs: 1008 }]);
  });

  it('does not retrigger on vibrato wobble and an octave glitch with default tuning', () => {
    const result = detectOnsets(
      makeFrames(1600, (timeMs) => ({
        rms: timeMs >= 400 ? LOUD_RMS : QUIET_RMS,
        flux: timeMs >= 400 && (timeMs - 400) % 160 === 0 ? 0.3 : 0,
        pitch:
          timeMs >= 480 && timeMs % 48 === 0
            ? pitch(timeMs === 1056 ? 72 : 60 + 0.2 * Math.sin(timeMs / 90))
            : null,
      })),
    );
    expect(result).toEqual([{ timeMs: 400 }]);
  });

  it('rejects an attack whose pitch arrives after the extended confirmation window', () => {
    const result = detectOnsets(
      makeFrames(1400, (timeMs) => ({
        rms: timeMs >= 400 ? LOUD_RMS : QUIET_RMS,
        pitch: timeMs >= 672 && timeMs % 48 === 0 ? pitch(60) : null,
      })),
    );
    expect(result).toEqual([]);
  });
});
