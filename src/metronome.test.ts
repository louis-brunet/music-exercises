import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Metronome } from './metronome';

class FakeAudioParam {
  value = 0;
  calls: { method: string; value?: number; time?: number }[] = [];

  setValueAtTime(value: number, time: number) {
    this.value = value;
    this.calls.push({ method: 'set', value, time });
    return this;
  }

  linearRampToValueAtTime(value: number, time: number) {
    this.calls.push({ method: 'ramp', value, time });
    return this;
  }

  exponentialRampToValueAtTime(value: number, time: number) {
    this.calls.push({ method: 'exp', value, time });
    return this;
  }
}

interface FakeGain {
  gain: FakeAudioParam;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

interface FakeOscillator {
  type: string;
  frequency: FakeAudioParam;
  startedAt: number[];
  stoppedAt: number[];
  connect: ReturnType<typeof vi.fn>;
  start: (time: number) => void;
  stop: (time: number) => void;
}

const makeContext = () => {
  const gains: FakeGain[] = [];
  const oscillators: FakeOscillator[] = [];
  const state = { currentTime: 0 };
  const ctx = {
    get currentTime() {
      return state.currentTime;
    },
    destination: {},
    createGain() {
      const node: FakeGain = { gain: new FakeAudioParam(), connect: vi.fn(), disconnect: vi.fn() };
      gains.push(node);
      return node;
    },
    createOscillator() {
      const node: FakeOscillator = {
        type: 'sine',
        frequency: new FakeAudioParam(),
        startedAt: [],
        stoppedAt: [],
        connect: vi.fn(),
        start(time) {
          node.startedAt.push(time);
        },
        stop(time) {
          node.stoppedAt.push(time);
        },
      };
      oscillators.push(node);
      return node;
    },
  };
  return { ctx: ctx as unknown as AudioContext, state, gains, oscillators };
};

const CLICKS = [
  { beat: 0, accent: true },
  { beat: 1, accent: false },
  { beat: 4, accent: true },
];

describe('Metronome', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('schedules clicks through the lookahead window on the audio clock with accents', () => {
    const { ctx, state, gains, oscillators } = makeContext();
    state.currentTime = 1;
    const metronome = new Metronome({
      ctx,
      clicks: CLICKS,
      beatMs: 600,
      originSec: 1,
      enabled: true,
    });

    metronome.start();
    expect(oscillators.map((osc) => osc.startedAt[0])).toEqual([1]);

    state.currentTime = 1.55;
    vi.advanceTimersByTime(25);
    expect(oscillators.map((osc) => osc.startedAt[0])).toEqual([1, 1.6]);

    state.currentTime = 3.31;
    vi.advanceTimersByTime(25);
    expect(oscillators.map((osc) => osc.startedAt[0])).toEqual([1, 1.6, 3.4]);
    expect(oscillators.map((osc) => osc.frequency.calls[0].value)).toEqual([1000, 700, 1000]);
    expect(gains.slice(1).map((gain) => gain.gain.calls[1].value)).toEqual([0.5, 0.3, 0.5]);
    expect(oscillators.every((osc) => osc.stoppedAt[0] === osc.startedAt[0] + 0.06)).toBe(true);
    metronome.stop();
  });

  it('toggles the master gain immediately without stopping the scheduler', () => {
    const { ctx, state, gains } = makeContext();
    const metronome = new Metronome({
      ctx,
      clicks: CLICKS,
      beatMs: 600,
      originSec: 1,
      enabled: false,
    });
    expect(gains[0].gain.value).toBe(0);

    state.currentTime = 2;
    metronome.start();
    metronome.setEnabled(true);
    expect(gains[0].gain.calls).toContainEqual({ method: 'set', value: 1, time: 2 });
    expect(vi.getTimerCount()).toBe(1);

    metronome.setEnabled(false);
    expect(gains[0].gain.calls).toContainEqual({ method: 'set', value: 0, time: 2 });
    expect(vi.getTimerCount()).toBe(1);
    metronome.stop();
  });

  it('is idempotent on start and stop', () => {
    const { ctx, gains } = makeContext();
    const metronome = new Metronome({
      ctx,
      clicks: CLICKS,
      beatMs: 600,
      originSec: 1,
      enabled: true,
    });
    metronome.start();
    metronome.start();
    expect(vi.getTimerCount()).toBe(1);
    metronome.stop();
    metronome.stop();
    expect(vi.getTimerCount()).toBe(0);
    expect(gains[0].disconnect).toHaveBeenCalledTimes(1);
  });

  it('can be stopped safely before starting', () => {
    const { ctx, gains } = makeContext();
    const metronome = new Metronome({
      ctx,
      clicks: CLICKS,
      beatMs: 600,
      originSec: 1,
      enabled: true,
    });
    expect(() => {
      metronome.stop();
      metronome.stop();
    }).not.toThrow();
    expect(gains[0].disconnect).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
