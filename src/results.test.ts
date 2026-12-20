import { describe, expect, it } from 'vitest';
import { qualifiesForPersonalBest, summarizeTake } from './results';
import type { TakeRow } from './results';

const row = (pitchStatus: string, rhythmStatus: string): TakeRow => ({
  pitchStatus,
  rhythmStatus,
});

describe('summarizeTake', () => {
  it('counts each dimension and reconciles with the row total', () => {
    const rows = [
      row('green', 'green'),
      row('green', 'orange'),
      row('green', 'red'),
      row('orange', 'green'),
      row('red', 'missing'),
    ];
    const summary = summarizeTake(rows, 104);
    expect(summary.pitch).toEqual({ green: 3, orange: 1, red: 1 });
    expect(summary.rhythm).toEqual({ green: 2, orange: 1, red: 1, missing: 1 });
    expect(summary.totalEvaluated).toBe(5);
    expect(summary.tempoBpm).toBe(104);
    expect(summary.pitch.green + summary.pitch.orange + summary.pitch.red).toBe(rows.length);
    expect(
      summary.rhythm.green + summary.rhythm.orange + summary.rhythm.red + summary.rhythm.missing,
    ).toBe(rows.length);
  });

  it('keeps pitch and rhythm counts independent', () => {
    const summary = summarizeTake([row('red', 'green'), row('green', 'missing')], 100);
    expect(summary.pitch).toEqual({ green: 1, orange: 0, red: 1 });
    expect(summary.rhythm).toEqual({ green: 1, orange: 0, red: 0, missing: 1 });
  });

  it('is allGreen only when every row is green in both dimensions', () => {
    expect(summarizeTake([row('green', 'green')], 100).allGreen).toBe(true);
    expect(summarizeTake([row('green', 'green'), row('green', 'orange')], 100).allGreen).toBe(
      false,
    );
    expect(summarizeTake([row('orange', 'green')], 100).allGreen).toBe(false);
    expect(summarizeTake([row('green', 'red')], 100).allGreen).toBe(false);
    expect(summarizeTake([row('green', 'missing')], 100).allGreen).toBe(false);
  });

  it('treats an empty take as not all-green', () => {
    expect(summarizeTake([], 100).allGreen).toBe(false);
  });
});

describe('qualifiesForPersonalBest', () => {
  const allGreenAt = (tempoBpm: number) => summarizeTake([row('green', 'green')], tempoBpm);
  const notAllGreen = summarizeTake([row('green', 'red')], 140);

  it('qualifies when there is no existing best', () => {
    expect(qualifiesForPersonalBest(allGreenAt(100), null)).toBe(true);
  });

  it('qualifies only above the existing best tempo', () => {
    expect(qualifiesForPersonalBest(allGreenAt(120), 100)).toBe(true);
    expect(qualifiesForPersonalBest(allGreenAt(100), 100)).toBe(false);
    expect(qualifiesForPersonalBest(allGreenAt(90), 100)).toBe(false);
  });

  it('never qualifies without all green, regardless of tempo', () => {
    expect(qualifiesForPersonalBest(notAllGreen, null)).toBe(false);
    expect(qualifiesForPersonalBest(notAllGreen, 100)).toBe(false);
  });
});
