import { describe, expect, it } from 'vitest';
import { C_MAJOR_SCALE, totalBeats } from './domain';
import { buildRunnerPlan, runnerStateAt } from './runner';

describe('buildRunnerPlan', () => {
  it('uses the selected tempo for beat duration', () => {
    expect(buildRunnerPlan(C_MAJOR_SCALE, 100).beatMs).toBe(600);
    expect(buildRunnerPlan(C_MAJOR_SCALE, 120).beatMs).toBe(500);
    expect(buildRunnerPlan(C_MAJOR_SCALE, 200).beatMs).toBe(300);
  });

  it('counts in one 4/4 bar (4 beats) before the exercise starts', () => {
    const plan = buildRunnerPlan(C_MAJOR_SCALE, 100);
    expect(plan.countInBeats).toBe(4);
    expect(plan.exerciseStartMs).toBe(2400);
    expect(buildRunnerPlan(C_MAJOR_SCALE, 120).exerciseStartMs).toBe(2000);
  });

  it('finishes at the end of the final measure after the trailing rest beat', () => {
    const plan = buildRunnerPlan(C_MAJOR_SCALE, 100);
    expect(totalBeats(C_MAJOR_SCALE)).toBe(16);
    expect(plan.finishMs).toBe(plan.exerciseStartMs + totalBeats(C_MAJOR_SCALE) * plan.beatMs);
    expect(plan.finishMs).toBe(2400 + 16 * 600);
    expect(plan.finishMs).toBe(12000);
    const fast = buildRunnerPlan(C_MAJOR_SCALE, 120);
    expect(fast.finishMs).toBe(fast.exerciseStartMs + totalBeats(C_MAJOR_SCALE) * fast.beatMs);
    expect(fast.finishMs).toBe(10000);
  });

  it('ends note sampling at the final note but finishes after the trailing rest', () => {
    const plan = buildRunnerPlan(C_MAJOR_SCALE, 100);
    expect(plan.notesEndMs).toBe(2400 + 15 * 600);
    expect(plan.notesEndMs).toBe(11400);
    const fast = buildRunnerPlan(C_MAJOR_SCALE, 120);
    expect(fast.notesEndMs).toBe(2000 + 15 * 500);
    expect(fast.notesEndMs).toBe(9500);
  });

  it('schedules clicks on every count-in and exercise measure beat with bar accents', () => {
    const plan = buildRunnerPlan(C_MAJOR_SCALE, 100);
    expect(plan.clicks).toHaveLength(4 + 16);
    expect(plan.clicks.map((click) => click.beat)).toEqual([...Array(20).keys()]);
    expect(plan.clicks[19]).toEqual({ beat: 19, accent: false });
    expect(plan.clicks.filter((click) => click.accent).map((click) => click.beat)).toEqual([
      0, 4, 8, 12, 16,
    ]);
  });

  it('places each note display onset at exercise start + index * beat duration', () => {
    const plan = buildRunnerPlan(C_MAJOR_SCALE, 100);
    expect(plan.displayOnsetsMs).toEqual([...Array(15).keys()].map((i) => 2400 + i * 600));
    expect(plan.displayOnsetsMs[14]).toBe(10800);
    const fast = buildRunnerPlan(C_MAJOR_SCALE, 120);
    expect(fast.displayOnsetsMs[0]).toBe(2000);
    expect(fast.displayOnsetsMs[14]).toBe(9000);
  });
});

describe('runnerStateAt', () => {
  const plan = buildRunnerPlan(C_MAJOR_SCALE, 100);

  it('counts down the 4-beat count-in', () => {
    expect(runnerStateAt(plan, 0)).toEqual({
      phase: 'countin',
      activeIndex: -1,
      countInRemaining: 4,
    });
    expect(runnerStateAt(plan, -500).countInRemaining).toBe(4);
    expect(runnerStateAt(plan, 599).countInRemaining).toBe(4);
    expect(runnerStateAt(plan, 600).countInRemaining).toBe(3);
    expect(runnerStateAt(plan, 1800).countInRemaining).toBe(1);
    expect(runnerStateAt(plan, 2399).countInRemaining).toBe(1);
  });

  it('advances the active note on exact note-beat boundaries', () => {
    expect(runnerStateAt(plan, 2400)).toEqual({
      phase: 'playing',
      activeIndex: 0,
      countInRemaining: 0,
    });
    expect(runnerStateAt(plan, 2999)).toEqual({
      phase: 'playing',
      activeIndex: 0,
      countInRemaining: 0,
    });
    expect(runnerStateAt(plan, 3000)).toEqual({
      phase: 'playing',
      activeIndex: 1,
      countInRemaining: 0,
    });
    expect(runnerStateAt(plan, 2400 + 14 * 600)).toEqual({
      phase: 'playing',
      activeIndex: 14,
      countInRemaining: 0,
    });
    expect(runnerStateAt(plan, plan.finishMs - 1)).toEqual({
      phase: 'playing',
      activeIndex: 14,
      countInRemaining: 0,
    });
  });

  it('stays playing through the trailing rest beat and is done at finish time', () => {
    const trailingRestStartMs = plan.exerciseStartMs + 15 * plan.beatMs;
    expect(runnerStateAt(plan, trailingRestStartMs)).toEqual({
      phase: 'playing',
      activeIndex: 14,
      countInRemaining: 0,
    });
    expect(runnerStateAt(plan, plan.finishMs - 1)).toEqual({
      phase: 'playing',
      activeIndex: 14,
      countInRemaining: 0,
    });
    expect(runnerStateAt(plan, plan.finishMs)).toEqual({
      phase: 'done',
      activeIndex: 14,
      countInRemaining: 0,
    });
    expect(runnerStateAt(plan, plan.finishMs + 1000)).toEqual({
      phase: 'done',
      activeIndex: 14,
      countInRemaining: 0,
    });
  });

  it('finishes through the final measure boundary at a faster tempo', () => {
    const fast = buildRunnerPlan(C_MAJOR_SCALE, 120);
    expect(runnerStateAt(fast, fast.finishMs - 1)).toEqual({
      phase: 'playing',
      activeIndex: 14,
      countInRemaining: 0,
    });
    expect(runnerStateAt(fast, fast.finishMs)).toEqual({
      phase: 'done',
      activeIndex: 14,
      countInRemaining: 0,
    });
  });
});
