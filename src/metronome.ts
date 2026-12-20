import type { Click } from './runner';

const LOOKAHEAD_INTERVAL_MS = 25;
const SCHEDULE_HORIZON_SEC = 0.1;
const CLICK_ENVELOPE_SEC = 0.05;
const CLICK_STOP_AFTER_SEC = 0.06;
const ACCENT_FREQUENCY_HZ = 1000;
const NORMAL_FREQUENCY_HZ = 700;
const ACCENT_GAIN = 0.5;
const NORMAL_GAIN = 0.3;

export interface MetronomeConfig {
  ctx: AudioContext;
  clicks: Click[];
  beatMs: number;
  originSec: number;
  enabled: boolean;
}

export class Metronome {
  private readonly ctx: AudioContext;
  private readonly clicks: Click[];
  private readonly beatMs: number;
  private readonly originSec: number;
  private master: GainNode | null;
  private started = false;
  private nextIndex = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor({ ctx, clicks, beatMs, originSec, enabled }: MetronomeConfig) {
    this.ctx = ctx;
    this.clicks = clicks;
    this.beatMs = beatMs;
    this.originSec = originSec;
    this.master = ctx.createGain();
    this.master.gain.value = enabled ? 1 : 0;
    this.master.connect(ctx.destination);
  }

  start() {
    if (this.started || !this.master) return;
    this.started = true;
    this.tick();
    this.timer = setInterval(() => {
      this.tick();
    }, LOOKAHEAD_INTERVAL_MS);
  }

  setEnabled(on: boolean) {
    if (!this.master) return;
    this.master.gain.setValueAtTime(on ? 1 : 0, this.ctx.currentTime);
  }

  stop() {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.started = false;
    if (this.master) {
      this.master.disconnect();
      this.master = null;
    }
  }

  private tick() {
    const now = this.ctx.currentTime;
    const horizon = now + SCHEDULE_HORIZON_SEC;
    while (this.nextIndex < this.clicks.length) {
      const click = this.clicks[this.nextIndex];
      const when = this.originSec + (click.beat * this.beatMs) / 1000;
      if (when >= horizon) break;
      this.nextIndex++;
      if (when >= now) {
        this.scheduleClick(when, click.accent);
      }
    }
  }

  private scheduleClick(when: number, accent: boolean) {
    if (!this.master) return;
    const oscillator = this.ctx.createOscillator();
    const envelope = this.ctx.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(accent ? ACCENT_FREQUENCY_HZ : NORMAL_FREQUENCY_HZ, when);
    envelope.gain.setValueAtTime(0, when);
    envelope.gain.linearRampToValueAtTime(accent ? ACCENT_GAIN : NORMAL_GAIN, when + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + CLICK_ENVELOPE_SEC);
    oscillator.connect(envelope);
    envelope.connect(this.master);
    oscillator.start(when);
    oscillator.stop(when + CLICK_STOP_AFTER_SEC);
  }
}
