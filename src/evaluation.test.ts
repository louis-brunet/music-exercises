import { describe, expect, it } from 'vitest';
import { C_MAJOR_SCALE, expectedOnsetMs } from './domain';
import {
  PITCH_EDGE_SKIP_MS,
  PITCH_GREEN_CENTS,
  PITCH_MIN_STABLE_FRAMES,
  PITCH_ORANGE_CENTS,
  classifyPitchDeviation,
  evaluateTake,
} from './evaluation';
import { buildRunnerPlan } from './runner';
import type { PerformedFrame, PerformedNote } from './pyin';

const tunedFrequency = (midi: number, cents = 0) => 440 * 2 ** ((midi - 69 + cents / 100) / 12);

// Synthetic frames every 20 ms across the note span at one constant frequency.
const framesAt = (startMs: number, frequencyHz: number, durationMs = 500): PerformedFrame[] => {
  const frames: PerformedFrame[] = [];
  for (let offsetMs = 0; offsetMs < durationMs; offsetMs += 20) {
    frames.push({ timeMs: startMs + offsetMs, frequencyHz, clarity: 0.9 });
  }
  return frames;
};

const performedAt = (times: number[], cents: number[] = []): PerformedNote[] =>
  times.map((timeMs, i) => {
    const frequencyHz = tunedFrequency(C_MAJOR_SCALE.events[i].concertMidi, cents[i] ?? 0);
    return {
      timeMs,
      frequencyHz,
      durationMs: 500,
      clarity: 0.9,
      frames: framesAt(timeMs, frequencyHz),
    };
  });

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
    const sharpHz = 440 * 2 ** (10 / 1200);
    notes[A4Index] = {
      ...notes[A4Index],
      frequencyHz: sharpHz,
      frames: framesAt(times[A4Index], sharpHz),
    };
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
    const wrongHz = tunedFrequency(64);
    notes[4] = { ...notes[4], frequencyHz: wrongHz, frames: framesAt(notes[4].timeMs, wrongHz) };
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

describe('stable-window pitch fixtures', () => {
  const expected = expectedTimes(100);

  it('pins the stable-window constants', () => {
    expect(PITCH_EDGE_SKIP_MS).toBe(100);
    expect(PITCH_MIN_STABLE_FRAMES).toBe(3);
  });

  // One on-time note (20 ms frame cadence, 500 ms span) with a per-offset frame-cents profile.
  const noteWithFrames = (
    index: number,
    frameCents: (offsetMs: number) => number,
  ): PerformedNote => {
    const midi = C_MAJOR_SCALE.events[index].concertMidi;
    const frames: PerformedFrame[] = [];
    for (let offsetMs = 0; offsetMs < 500; offsetMs += 20) {
      frames.push({
        timeMs: expected[index] + offsetMs,
        frequencyHz: tunedFrequency(midi, frameCents(offsetMs)),
        clarity: 0.9,
      });
    }
    return {
      timeMs: expected[index],
      frequencyHz: tunedFrequency(midi),
      durationMs: 500,
      clarity: 0.9,
      frames,
    };
  };

  const takeWith = (index: number, note: PerformedNote): PerformedNote[] => {
    const notes = performedAt(expected);
    notes[index] = note;
    return notes;
  };

  it('scores a fully in-tune take green', () => {
    const result = evaluateTake(C_MAJOR_SCALE, performedAt(expected), 100);
    expect(result.notes.every((note) => note.cents === 0 && note.pitchStatus === 'green')).toBe(
      true,
    );
  });

  it('classifies +30 sharp and -30 flat as orange', () => {
    const sharp = evaluateTake(
      C_MAJOR_SCALE,
      takeWith(
        2,
        noteWithFrames(2, () => 30),
      ),
      100,
    );
    expect(sharp.notes[2]).toMatchObject({ cents: 30, pitchStatus: 'orange' });
    const flat = evaluateTake(
      C_MAJOR_SCALE,
      takeWith(
        3,
        noteWithFrames(3, () => -30),
      ),
      100,
    );
    expect(flat.notes[3]).toMatchObject({ cents: -30, pitchStatus: 'orange' });
  });

  it('reports a wrong note as red with the cents still measured', () => {
    const wrong = evaluateTake(
      C_MAJOR_SCALE,
      takeWith(
        4,
        noteWithFrames(4, () => -200),
      ),
      100,
    );
    expect(wrong.notes[4]).toMatchObject({
      cents: -200,
      pitchStatus: 'red',
      rhythmStatus: 'green',
    });
  });

  it('treats an absent (silent) note as missing with null cents and red pitch', () => {
    const times = expected.filter((_, i) => i !== 6);
    const result = evaluateTake(C_MAJOR_SCALE, performedAt(times), 100);
    expect(result.notes[6]).toEqual({
      detection: null,
      onsetMs: null,
      rawOnsetTimeMs: null,
      rhythmStatus: 'missing',
      cents: null,
      pitchStatus: 'red',
    });
  });

  it('keeps a ±25-cent vibrato green via the frame median', () => {
    const vibrato = evaluateTake(
      C_MAJOR_SCALE,
      takeWith(
        5,
        noteWithFrames(5, (offsetMs) => 25 * Math.sin((offsetMs * Math.PI) / 80)),
      ),
      100,
    );
    expect(vibrato.notes[5].cents).toBe(0);
    expect(vibrato.notes[5].pitchStatus).toBe('green');
  });

  it('excludes an attack scoop from the scored median', () => {
    const scoop = (offsetMs: number) => (offsetMs <= 80 ? -300 + (offsetMs / 80) * 300 : 0);
    const result = evaluateTake(C_MAJOR_SCALE, takeWith(7, noteWithFrames(7, scoop)), 100);
    expect(result.notes[7].cents).toBe(0);
    expect(result.notes[7].pitchStatus).toBe('green');
  });

  it('excludes a tail glide toward the next note', () => {
    const glide = (offsetMs: number) => (offsetMs < 420 ? 0 : ((offsetMs - 400) / 20) * 25);
    const result = evaluateTake(C_MAJOR_SCALE, takeWith(2, noteWithFrames(2, glide)), 100);
    expect(result.notes[2].cents).toBe(0);
    expect(result.notes[2].pitchStatus).toBe('green');
  });

  it('keeps contaminated attack and tail edges out of the scored median', () => {
    // Discriminating fixture: a 400 ms note (skip = 100 ms per side) with BOTH edges at +300
    // cents. Scoring all 20 frames instead of the 10 stable ones puts the upper median of the
    // even-count set on the contaminated half, so this test fails if the window is removed.
    const index = 6;
    const midi = C_MAJOR_SCALE.events[index].concertMidi;
    const frames: PerformedFrame[] = [];
    for (let offsetMs = 0; offsetMs < 400; offsetMs += 20) {
      const edge = offsetMs < 100 || offsetMs >= 300;
      frames.push({
        timeMs: expected[index] + offsetMs,
        frequencyHz: tunedFrequency(midi, edge ? 300 : 0),
        clarity: 0.9,
      });
    }
    const note: PerformedNote = {
      timeMs: expected[index],
      frequencyHz: tunedFrequency(midi),
      durationMs: 400,
      clarity: 0.9,
      frames,
    };
    const result = evaluateTake(C_MAJOR_SCALE, takeWith(index, note), 100);
    expect(result.notes[index].cents).toBe(0);
    expect(result.notes[index].pitchStatus).toBe('green');
  });

  it('scores a matched note with too few stable frames red with null cents', () => {
    const midi = C_MAJOR_SCALE.events[9].concertMidi;
    const sparse: PerformedNote = {
      timeMs: expected[9],
      frequencyHz: tunedFrequency(midi),
      durationMs: 500,
      clarity: 0.9,
      frames: [
        { timeMs: expected[9] + 100, frequencyHz: tunedFrequency(midi), clarity: 0.9 },
        { timeMs: expected[9] + 120, frequencyHz: tunedFrequency(midi), clarity: 0.9 },
      ],
    };
    const result = evaluateTake(C_MAJOR_SCALE, takeWith(9, sparse), 100);
    expect(result.notes[9]).toMatchObject({
      cents: null,
      pitchStatus: 'red',
      rhythmStatus: 'green',
    });
  });

  it('rounds the frame median and classifies the exact cent thresholds', () => {
    for (const [frameCents, expectedCents, status] of [
      [15.4, 15, 'green'],
      [15.5, 16, 'orange'],
      [35, 35, 'orange'],
      [-35, -35, 'orange'],
      [36, 36, 'red'],
      [-36, -36, 'red'],
    ] as const) {
      const note = evaluateTake(
        C_MAJOR_SCALE,
        takeWith(
          10,
          noteWithFrames(10, () => frameCents),
        ),
        100,
      ).notes[10];
      expect(note.cents).toBe(expectedCents);
      expect(note.pitchStatus).toBe(status);
    }
  });

  it('keeps cents unchanged for a late onset', () => {
    const late = expectedTimes(100).map((timeMs, i) => timeMs + (i === 1 ? 50 : 0));
    const result = evaluateTake(C_MAJOR_SCALE, performedAt(late), 100);
    expect(result.notes[1]).toMatchObject({
      cents: 0,
      pitchStatus: 'green',
      rhythmStatus: 'orange',
      onsetMs: 50,
    });
  });

  it('scores cents from the detected note’s own timeline, not the expected slot', () => {
    // Discriminating fixture: +250 ms late (still inside the half-beat grace) with a short span,
    // so only the note's own frames can score it — an expected-slot window would find no frames
    // in [expected + 75, expected + 225) and go red/null instead of green.
    const index = 11;
    const midi = C_MAJOR_SCALE.events[index].concertMidi;
    const timeMs = expected[index] + 250;
    const note: PerformedNote = {
      timeMs,
      frequencyHz: tunedFrequency(midi, 10),
      durationMs: 300,
      clarity: 0.9,
      frames: framesAt(timeMs, tunedFrequency(midi, 10), 300),
    };
    const result = evaluateTake(C_MAJOR_SCALE, takeWith(index, note), 100);
    expect(result.notes[index]).toMatchObject({
      onsetMs: 250,
      rhythmStatus: 'red',
      cents: 10,
      pitchStatus: 'green',
    });
  });
});
