import { MAX_PITCH_FREQUENCY_HZ, MIN_PITCH_FREQUENCY_HZ, PITCH_CLARITY_THRESHOLD } from './audio';
import { concertToWrittenMidi, midiToSpelling, spellingLabel } from './domain';
import type { NotationMode } from './domain';

export interface TunerDetection {
  frequency: number;
  midi: number;
  clarity: number;
  time: number;
}

export interface ReliableTunerReading {
  status: 'reliable';
  frequencyHz: number;
  midi: number;
  cents: number;
  clarity: number;
}

export interface UnreliableTunerReading {
  status: 'unreliable';
}

export type TunerReading = ReliableTunerReading | UnreliableTunerReading;

export const UNRELIABLE_READING: UnreliableTunerReading = { status: 'unreliable' };

export type TunerIndicator = 'sharp' | 'flat' | 'in-tune';

export type TunerDisplay =
  | {
      status: 'unreliable';
      note: '—';
      cents: null;
      frequencyHz: null;
      indicator: null;
    }
  | {
      status: 'reliable';
      note: string;
      cents: number;
      frequencyHz: number;
      indicator: TunerIndicator;
    };

// Recent-frame median size; higher = smoother display, slower to follow note changes.
export const SMOOTHING_WINDOW = 5;
// Max sample age in the median window (ms); higher = smoother, slower to follow changes.
export const WINDOW_MAX_AGE_MS = 250;
// How long a held note survives dropouts before showing — (ms); higher = steadier, slower to clear.
export const STALE_TIMEOUT_MS = 600;
// Semitone slack around exact ±12/±24 for octave-glitch rejection; higher = broader suppression.
export const OCTAVE_JUMP_TOLERANCE_SEMITONES = 0.75;
// Consecutive octave-related frames before accepting a real octave change.
export const OCTAVE_JUMP_CONFIRM_FRAMES = 3;
// In-tune indicator/needle-zone width in cents; higher = more forgiving.
export const IN_TUNE_CENTS = 5;

interface SmoothingSample {
  frequencyHz: number;
  midi: number;
  clarity: number;
  time: number;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const isOctaveRelated = (deltaMidi: number) => {
  const distance = Math.abs(deltaMidi);
  const nearestOctave = Math.round(distance / 12) * 12;
  return (
    nearestOctave >= 12 && Math.abs(distance - nearestOctave) <= OCTAVE_JUMP_TOLERANCE_SEMITONES
  );
};

export class TunerTracker {
  private samples: SmoothingSample[] = [];
  private lastConfidentTime: number | null = null;
  private lastReading: ReliableTunerReading | null = null;
  private stableMidi: number | null = null;
  private octaveCandidateMidi: number | null = null;
  private octaveRun = 0;
  private lastNow = 0;

  reset(): void {
    this.clear();
    this.lastNow = 0;
  }

  update(detection: TunerDetection | null, timeMs?: number): TunerReading {
    const now = detection?.time ?? timeMs ?? this.lastNow;
    this.lastNow = now;
    if (this.lastConfidentTime !== null && now - this.lastConfidentTime > STALE_TIMEOUT_MS) {
      this.clear();
    }

    if (!this.isConfident(detection)) return this.readAt(now);

    const baseMidi = this.stableMidi;
    if (baseMidi !== null && isOctaveRelated(detection.midi - baseMidi)) {
      if (
        this.octaveCandidateMidi !== null &&
        Math.abs(detection.midi - this.octaveCandidateMidi) <= OCTAVE_JUMP_TOLERANCE_SEMITONES
      ) {
        this.octaveRun += 1;
      } else {
        this.octaveCandidateMidi = detection.midi;
        this.octaveRun = 1;
      }
      // Ignore brief octave-related glitches; a sustained octave change is accepted after 3 frames.
      if (this.octaveRun < OCTAVE_JUMP_CONFIRM_FRAMES) {
        this.lastConfidentTime = now;
        return this.readAt(now);
      }
      this.samples = [];
      this.octaveCandidateMidi = null;
      this.octaveRun = 0;
    } else {
      this.octaveCandidateMidi = null;
      this.octaveRun = 0;
    }

    this.samples.push({
      frequencyHz: detection.frequency,
      midi: detection.midi,
      clarity: detection.clarity,
      time: now,
    });
    this.samples = this.samples
      .filter((sample) => now - sample.time <= WINDOW_MAX_AGE_MS)
      .slice(-SMOOTHING_WINDOW);
    this.lastConfidentTime = now;

    const midi = median(this.samples.map((sample) => sample.midi));
    const frequencyHz = median(this.samples.map((sample) => sample.frequencyHz));
    const clarity = median(this.samples.map((sample) => sample.clarity));
    const nearestMidi = Math.round(midi);
    const rawCents = Math.round((midi - nearestMidi) * 100);
    const cents = rawCents === 0 ? 0 : rawCents;
    this.lastReading = { status: 'reliable', frequencyHz, midi, cents, clarity };
    this.stableMidi = midi;
    return this.readAt(now);
  }

  private isConfident(detection: TunerDetection | null): detection is TunerDetection {
    return (
      detection !== null &&
      Number.isFinite(detection.frequency) &&
      detection.frequency >= MIN_PITCH_FREQUENCY_HZ &&
      detection.frequency <= MAX_PITCH_FREQUENCY_HZ &&
      Number.isFinite(detection.midi) &&
      detection.clarity >= PITCH_CLARITY_THRESHOLD
    );
  }

  private readAt(now: number): TunerReading {
    if (
      this.lastConfidentTime === null ||
      this.lastReading === null ||
      now - this.lastConfidentTime > STALE_TIMEOUT_MS
    ) {
      this.clear();
      return UNRELIABLE_READING;
    }
    return this.lastReading;
  }

  private clear(): void {
    this.samples = [];
    this.lastConfidentTime = null;
    this.lastReading = null;
    this.stableMidi = null;
    this.octaveCandidateMidi = null;
    this.octaveRun = 0;
  }
}

export const tunerDisplay = (reading: TunerReading, mode: NotationMode): TunerDisplay => {
  if (reading.status === 'unreliable') {
    return { status: 'unreliable', note: '—', cents: null, frequencyHz: null, indicator: null };
  }
  const roundedMidi = Math.round(reading.midi);
  const displayMidi = mode === 'written' ? concertToWrittenMidi(roundedMidi) : roundedMidi;
  const note = spellingLabel(midiToSpelling(displayMidi));
  const indicator: TunerIndicator =
    Math.abs(reading.cents) <= IN_TUNE_CENTS ? 'in-tune' : reading.cents > 0 ? 'sharp' : 'flat';
  return {
    status: 'reliable',
    note,
    cents: reading.cents,
    frequencyHz: reading.frequencyHz,
    indicator,
  };
};
