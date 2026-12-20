import { describe, expect, it } from 'vitest';
import { C_MAJOR_SCALE, expectedOnsetMs } from './domain';
import {
  PITCH_GREEN_CENTS,
  PITCH_ORANGE_CENTS,
  classifyPitchDeviation,
  evaluateTake,
} from './evaluation';
import { buildRunnerPlan } from './runner';
import type { PerformedNote } from './pyin';

const tunedFrequency = (midi: number, cents = 0) => 440 * 2 ** ((midi - 69 + cents / 100) / 12);

const performedAt = (times: number[], cents: number[] = []): PerformedNote[] =>
  times.map((timeMs, i) => ({
    timeMs,
    frequencyHz: tunedFrequency(C_MAJOR_SCALE.events[i].concertMidi, cents[i] ?? 0),
    durationMs: 500,
    clarity: 0.9,
  }));

const expectedTimes = (tempoBpm = 100) =>
  C_MAJOR_SCALE.events.map((event) => expectedOnsetMs(event, C_MAJOR_SCALE, tempoBpm));

describe('classifyPitchDeviation', () => {
  it('classifies exact boundaries with rounded absolute cents', () => {
    expect(classifyPitchDeviation(0)).toBe('green');
    expect(classifyPitchDeviation(-PITCH_GREEN_CENTS)).toBe('green');
    expect(classifyPitchDeviation(PITCH_GREEN_CENTS)).toBe('green');
    expect(classifyPitchDeviation(PITCH_GREEN_CENTS + 1)).toBe('orange');
    expect(classifyPitchDeviation(-PITCH_ORANGE_CENTS)).toBe('orange');
    expect(classifyPitchDeviation(PITCH_ORANGE_CENTS)).toBe('orange');
    expect(classifyPitchDeviation(PITCH_ORANGE_CENTS + 1)).toBe('red');
    expect(classifyPitchDeviation(-PITCH_ORANGE_CENTS - 1)).toBe('red');
  });
});

describe('evaluateTake seam', () => {
  it('maps matched frequencies to cents and rhythm deviations', () => {
    const times = expectedTimes(100).map((timeMs, i) => timeMs + (i === 1 ? 50 : 0));
    const cents = C_MAJOR_SCALE.events.map((_, i) => (i === 2 ? -20 : i === 3 ? 40 : 0));
    const result = evaluateTake(C_MAJOR_SCALE, performedAt(times, cents), 100);
    expect(result.notes).toHaveLength(15);
    expect(result.notes[0]).toMatchObject({
      cents: 0,
      pitchStatus: 'green',
      rhythmStatus: 'green',
      onsetMs: 0,
      rawOnsetTimeMs: times[0],
    });
    expect(result.notes[1]).toMatchObject({
      cents: 0,
      pitchStatus: 'green',
      rhythmStatus: 'orange',
      onsetMs: 50,
    });
    expect(result.notes[2]).toMatchObject({
      cents: -20,
      pitchStatus: 'orange',
      rhythmStatus: 'green',
    });
    expect(result.notes[3]).toMatchObject({ cents: 40, pitchStatus: 'red' });
    expect(result.notes[0].detection?.clarity).toBe(0.9);
    expect(result.notes[0].detection?.durationMs).toBe(500);
    expect(result.extras).toEqual([]);
  });

  it('uses concert MIDI and tuning reference for cents', () => {
    const times = expectedTimes(100);
    const notes = performedAt(times);
    const A4Index = C_MAJOR_SCALE.events.findIndex((event) => event.concertMidi === 69);
    notes[A4Index] = { ...notes[A4Index], frequencyHz: 440 * 2 ** (10 / 1200) };
    const result = evaluateTake(C_MAJOR_SCALE, notes, 100);
    expect(result.notes[A4Index].cents).toBe(10);
    expect(result.notes[A4Index].pitchStatus).toBe('green');
  });

  it('keeps missing expected notes null/red/missing and reports extras', () => {
    const times = expectedTimes(100).filter((_, i) => i !== 5);
    const notes = performedAt(times);
    notes.push({ ...notes[0], timeMs: 9000, frequencyHz: 880 });
    const result = evaluateTake(C_MAJOR_SCALE, notes, 100);
    expect(result.notes[5]).toEqual({
      detection: null,
      onsetMs: null,
      rawOnsetTimeMs: null,
      rhythmStatus: 'missing',
      cents: null,
      pitchStatus: 'red',
    });
    expect(result.extras).toHaveLength(1);
    expect(result.extras[0].adjustedTimeMs).toBe(9000);
  });

  it('applies latency offset to assignment and extras without changing raw onset', () => {
    const times = expectedTimes(100).map((timeMs) => timeMs + 50);
    const result = evaluateTake(C_MAJOR_SCALE, performedAt(times), 100, {
      latencyOffsetMs: 50,
    });
    expect(result.notes.every((note) => note.onsetMs === 0 && note.rhythmStatus === 'green')).toBe(
      true,
    );
    expect(result.notes[0].rawOnsetTimeMs).toBe(expectedTimes(100)[0] + 50);
    const extra = evaluateTake(
      C_MAJOR_SCALE,
      [...performedAt(times), { ...performedAt(times)[0], timeMs: 9050 }],
      100,
      { latencyOffsetMs: 50 },
    );
    expect(extra.extras.map((entry) => entry.adjustedTimeMs)).toEqual([9000]);
  });

  it('classifies rhythm independently of a wrong pitch', () => {
    const notes = performedAt(expectedTimes(100));
    notes[4] = { ...notes[4], frequencyHz: tunedFrequency(64) };
    const result = evaluateTake(C_MAJOR_SCALE, notes, 100);
    expect(result.notes[4].rhythmStatus).toBe('green');
    expect(result.notes[4].pitchStatus).toBe('red');
    expect(result.notes[4].cents).not.toBe(0);
  });

  it('finish during count-in produces all-missing notes and no extras', () => {
    const plan = buildRunnerPlan(C_MAJOR_SCALE, 100);
    expect(plan.exerciseStartMs).toBeGreaterThan(0);
    const result = evaluateTake(C_MAJOR_SCALE, [], 100);
    expect(result.notes).toHaveLength(15);
    expect(result.notes.every((note) => note.rhythmStatus === 'missing')).toBe(true);
    expect(result.notes.every((note) => note.pitchStatus === 'red' && note.cents === null)).toBe(
      true,
    );
    expect(result.extras).toEqual([]);
  });
});
