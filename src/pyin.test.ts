import { describe, expect, it } from 'vitest';
import { PITCH_CLARITY_THRESHOLD, detectPitch, hzToPitch } from './audio';
import { ANALYSIS_GAIN } from './audioEngine';
import { C_MAJOR_SCALE } from './domain';
import { evaluateTake } from './evaluation';
import {
  CAPTURE_PRE_ROLL_SEC,
  PYIN_FRAME_SIZE,
  PYIN_MAX_FREQ_HZ,
  PYIN_MIN_DURATION_SEC,
  PYIN_MIN_FREQ_HZ,
  analyzePcm,
  exercisePyinOptions,
  performedNotes,
  sliceCaptureForExercise,
} from './pyin';
import type { PcmCapture, PerformedNote, PyinAnalysis, PyinFrame, PyinNote } from './pyin';
import { loadRecording } from './testFixtures';
import { TunerTracker, UNRELIABLE_READING, tunerDisplay } from './tuner';
import type { TunerReading } from './tuner';

const EXPECTED_CONCERT_MIDI = [58, 60, 62, 63, 65, 67, 69, 70, 69, 67, 65, 63, 62, 60, 58];
const EXPECTED_CONCERT_CLASSES = new Set(EXPECTED_CONCERT_MIDI);

const midiOf = (frequencyHz: number) => 69 + 12 * Math.log2(frequencyHz / 440);
const roundedMidi = (frequencyHz: number) => Math.round(midiOf(frequencyHz));
const centsOf = (frequencyHz: number) => (midiOf(frequencyHz) - roundedMidi(frequencyHz)) * 100;

const tongued = loadRecording('c_major_tongued');
const slurred = loadRecording('c_major_slurred');
const missing = loadRecording('c_major_missing_notes');
const mismatched = loadRecording('mismatched_rhythm');

const tonguedAnalysis = analyzePcm(tongued.samples, tongued.sampleRate);
const slurredAnalysis = analyzePcm(slurred.samples, slurred.sampleRate);
const missingAnalysis = analyzePcm(missing.samples, missing.sampleRate);
const mismatchedAnalysis = analyzePcm(mismatched.samples, mismatched.sampleRate);

const tonguedNotes = tonguedAnalysis.notes;
const slurredNotes = slurredAnalysis.notes;
const missingNotes = missingAnalysis.notes;
const mismatchedNotes = mismatchedAnalysis.notes;

const tune = (analysis: PyinAnalysis, startSec = 0, exerciseStartSec = 0): PerformedNote[] =>
  performedNotes(analysis.notes, analysis.frames, startSec, exerciseStartSec);

describe('pYIN canonical options', () => {
  it('pins the fixture analysis options and defaults', () => {
    expect(exercisePyinOptions(48000)).toEqual({
      fs: 48000,
      minFreq: 130,
      maxFreq: 1100,
      frameSize: 2048,
    });
    expect(PYIN_MIN_FREQ_HZ).toBe(130);
    expect(PYIN_MAX_FREQ_HZ).toBe(1100);
    expect(PYIN_FRAME_SIZE).toBe(2048);
    expect(PYIN_MIN_DURATION_SEC).toBe(0.1);
    expect(CAPTURE_PRE_ROLL_SEC).toBe(0.25);
  });

  it('returns no notes or frames for empty or very short input', () => {
    expect(analyzePcm(new Float32Array(0), 48000)).toEqual({ notes: [], frames: [] });
    expect(analyzePcm(new Float32Array(1000), 48000)).toEqual({ notes: [], frames: [] });
  });
});

describe('offline pYIN on real recording fixtures', () => {
  it('segments the tongued take into the expected 15 concert B-flat major notes', () => {
    expect(tonguedNotes).toHaveLength(15);
    expect(tonguedNotes.map((note) => roundedMidi(note.frequencyHz))).toEqual(
      EXPECTED_CONCERT_MIDI,
    );
    const expectedTimes = [
      0.965, 1.523, 2.104, 2.697, 3.296, 3.894, 4.493, 5.109, 5.714, 6.307, 6.923, 7.487, 8.108,
      8.684, 9.562,
    ];
    tonguedNotes.forEach((note, i) => {
      expect(note.timeSec).toBeCloseTo(expectedTimes[i], 1);
      expect(note.durationSec).toBeGreaterThan(0.2);
      expect(note.clarity).toBeGreaterThan(0.7);
    });
    // Real intonation deviations preserved in the fixture (concert D4 and A4).
    expect(centsOf(tonguedNotes[2].frequencyHz)).toBeGreaterThan(-55);
    expect(centsOf(tonguedNotes[2].frequencyHz)).toBeLessThan(-35);
    expect(centsOf(tonguedNotes[8].frequencyHz)).toBeGreaterThan(-60);
    expect(centsOf(tonguedNotes[8].frequencyHz)).toBeLessThan(-40);
  });

  it('segments the slurred take legato and keeps the soft C4 without a clarity cutoff', () => {
    expect(slurredNotes).toHaveLength(15);
    expect(slurredNotes.map((note) => roundedMidi(note.frequencyHz))).toEqual(
      EXPECTED_CONCERT_MIDI,
    );
    slurredNotes.forEach((note, i) => {
      expect(note.durationSec).toBeGreaterThan(0.3);
      if (i < 13) expect(note.clarity).toBeGreaterThan(0.8);
      if (i > 0) expect(note.timeSec).toBeGreaterThan(slurredNotes[i - 1].timeSec);
    });
    const softC4 = slurredNotes[13];
    expect(roundedMidi(softC4.frequencyHz)).toBe(60);
    expect(softC4.clarity).toBeGreaterThan(0.4);
    expect(softC4.clarity).toBeLessThan(0.6);
  });

  it('detects the 9 played notes in the missing-notes take and evaluates 5-10 as missing', () => {
    expect(missingNotes).toHaveLength(9);
    expect(missingNotes.map((note) => roundedMidi(note.frequencyHz))).toEqual([
      58, 60, 62, 63, 65, 63, 62, 60, 58,
    ]);

    const exerciseStartSec = missingNotes[0].timeSec;
    const evaluation = evaluateTake(C_MAJOR_SCALE, tune(missingAnalysis, 0, exerciseStartSec), 100);
    expect(evaluation.notes).toHaveLength(15);
    const missingIndices = evaluation.notes.flatMap((note, i) =>
      note.rhythmStatus === 'missing' ? [i] : [],
    );
    expect(missingIndices).toEqual([5, 6, 7, 8, 9, 10]);
    expect(evaluation.extras).toEqual([]);
    expect(
      evaluation.notes.flatMap((note, i) => (note.rhythmStatus === 'missing' ? [] : [i])),
    ).toEqual([0, 1, 2, 3, 4, 11, 12, 13, 14]);
    evaluation.notes.forEach((note, i) => {
      if (note.rhythmStatus === 'missing') {
        expect(note.cents).toBeNull();
        expect(note.pitchStatus).toBe('red');
        return;
      }
      expect(note.detection).not.toBeNull();
      expect(note.cents).not.toBeNull();
      if (!note.detection) throw new Error('expected matched detection');
      expect(roundedMidi(note.detection.frequencyHz)).toBe(EXPECTED_CONCERT_MIDI[i]);
    });
  });

  it('does not fit the mismatched random take to the scale grid', () => {
    expect(mismatchedNotes).toHaveLength(15);
    const midis = mismatchedNotes.map((note) => roundedMidi(note.frequencyHz));
    expect(midis).not.toEqual(EXPECTED_CONCERT_MIDI);
    expect(midis.some((midi) => !EXPECTED_CONCERT_CLASSES.has(midi))).toBe(true);

    const exerciseStartSec = mismatchedNotes[0].timeSec;
    const evaluation = evaluateTake(
      C_MAJOR_SCALE,
      tune(mismatchedAnalysis, 0, exerciseStartSec),
      100,
    );
    expect(evaluation.notes).toHaveLength(15);
    expect(evaluation.notes.some((note) => note.rhythmStatus === 'missing')).toBe(true);
    expect(evaluation.extras.length).toBeGreaterThan(0);
    expect(evaluation.notes.some((note) => note.pitchStatus !== 'green')).toBe(true);
    expect(evaluation.notes.some((note) => note.rhythmStatus !== 'green')).toBe(true);
  });
});

describe('voiced frames and stable-window cents on fixtures', () => {
  it('produces a substantive voiced track and attaches frames to every note', () => {
    // Real count is 1429 voiced frames of 2037; the slurred take reaches ~1511.
    expect(tonguedAnalysis.frames.length).toBeGreaterThan(1400);
    const performed = tune(tonguedAnalysis, 0, tonguedNotes[0].timeSec);
    expect(performed).toHaveLength(15);
    expect(performed.every((note) => note.frames.length >= 3)).toBe(true);
  });

  it('scores stable-window cents within the documented intonation ranges', () => {
    const evaluation = evaluateTake(
      C_MAJOR_SCALE,
      tune(tonguedAnalysis, 0, tonguedNotes[0].timeSec),
      100,
    );
    // Concert D4 (index 2) and A4 (index 8) sit flat on this take (README: -44 / -50 cents).
    const d4Cents = evaluation.notes[2].cents;
    const a4Cents = evaluation.notes[8].cents;
    expect(d4Cents).not.toBeNull();
    expect(a4Cents).not.toBeNull();
    if (d4Cents === null || a4Cents === null) throw new Error('expected stable cents');
    expect(d4Cents).toBeGreaterThanOrEqual(-55);
    expect(d4Cents).toBeLessThanOrEqual(-35);
    expect(a4Cents).toBeGreaterThanOrEqual(-60);
    expect(a4Cents).toBeLessThanOrEqual(-40);
    // The stable median stays close to the pYIN note's own median frequency.
    const noteFreqCents = (i: number) =>
      Math.round(
        (hzToPitch(tonguedNotes[i].frequencyHz, C_MAJOR_SCALE.tuningHz).midi -
          EXPECTED_CONCERT_MIDI[i]) *
          100,
      );
    expect(Math.abs(d4Cents - noteFreqCents(2))).toBeLessThanOrEqual(15);
    expect(Math.abs(a4Cents - noteFreqCents(8))).toBeLessThanOrEqual(15);
  });

  it('keeps non-null cents on the soft slurred C4', () => {
    const evaluation = evaluateTake(
      C_MAJOR_SCALE,
      tune(slurredAnalysis, 0, slurredNotes[0].timeSec),
      100,
    );
    expect(evaluation.notes[13].detection).not.toBeNull();
    expect(evaluation.notes[13].cents).not.toBeNull();
  });
});

describe('capture slicing and note time mapping', () => {
  it('slices from exercise start minus pre-roll and copies the buffer', () => {
    const capture: PcmCapture = {
      sampleRate: 48000,
      startFrame: 48000,
      samples: new Float32Array(48000 * 5),
    };
    capture.samples.forEach((_, i) => {
      capture.samples[i] = i;
    });
    const slice = sliceCaptureForExercise(capture, { exerciseStartSec: 3 });
    expect(slice.startSec).toBeCloseTo(2.75, 9);
    expect(slice.samples).toHaveLength(48000 * 5 - 48000 * 1.75);
    expect(slice.samples[0]).toBe(48000 * 1.75);
    expect(slice.samples.buffer).not.toBe(capture.samples.buffer);
  });

  it('clamps to capture start and supports a custom pre-roll', () => {
    const capture: PcmCapture = {
      sampleRate: 48000,
      startFrame: 48000,
      samples: new Float32Array(96000),
    };
    const early = sliceCaptureForExercise(capture, { exerciseStartSec: 1.1 });
    expect(early.startSec).toBe(1);
    expect(early.samples).toHaveLength(96000);

    const noPreRoll = sliceCaptureForExercise(capture, {
      exerciseStartSec: 2,
      preRollSec: 0,
    });
    expect(noPreRoll.startSec).toBe(2);
    expect(noPreRoll.samples).toHaveLength(48000);
  });

  it('returns an empty slice when finish happened before the pre-roll window', () => {
    const capture: PcmCapture = {
      sampleRate: 48000,
      startFrame: 0,
      samples: new Float32Array(48000),
    };
    const slice = sliceCaptureForExercise(capture, { exerciseStartSec: 3 });
    expect(slice.samples).toHaveLength(0);
    expect(slice.startSec).toBe(1);
    expect(performedNotes([], [], slice.startSec, 3)).toEqual([]);
  });

  it('maps covered notes to exercise-start-relative milliseconds', () => {
    const notes: PyinNote[] = [
      {
        timeSec: 0.1,
        durationSec: 0.5,
        frequencyHz: 233.08,
        midi: 58,
        clarity: 0.9,
      },
      {
        timeSec: 0.5,
        durationSec: 0.4,
        frequencyHz: 466.16,
        midi: 70,
        clarity: 0.8,
      },
    ];
    const frames: PyinFrame[] = [
      { timeSec: 0.05, frequencyHz: 233.08, clarity: 0.9 },
      { timeSec: 0.15, frequencyHz: 233.08, clarity: 0.85 },
      { timeSec: 0.7, frequencyHz: 466.16, clarity: 0.8 },
      { timeSec: 0.95, frequencyHz: 466.16, clarity: 0.8 },
    ];
    const mapped = performedNotes(notes, frames, 2.75, 3);
    expect(mapped).toHaveLength(2);
    expect(mapped[0].timeMs).toBeCloseTo(-150, 6);
    expect(mapped[0]).toMatchObject({ frequencyHz: 233.08, durationMs: 500, clarity: 0.9 });
    expect(mapped[1].timeMs).toBeCloseTo(250, 6);
    expect(mapped[1]).toMatchObject({ frequencyHz: 466.16, durationMs: 400, clarity: 0.8 });
    // Frames inside a note's half-open span attach to that note only; the rest are dropped.
    expect(mapped[0].frames).toHaveLength(1);
    expect(mapped[0].frames[0].timeMs).toBeCloseTo(-100, 6);
    expect(mapped[0].frames[0]).toMatchObject({ frequencyHz: 233.08, clarity: 0.85 });
    expect(mapped[1].frames).toHaveLength(1);
    expect(mapped[1].frames[0].timeMs).toBeCloseTo(450, 6);
    expect(mapped[1].frames[0]).toMatchObject({ frequencyHz: 466.16, clarity: 0.8 });
  });
});

describe('live tuner pYIN on fixture frames', () => {
  const frameEndingAt = (samples: Float32Array, endSec: number): Float32Array => {
    const end = Math.round(endSec * 48000);
    const frame = samples.slice(end - 2048, end);
    for (let i = 0; i < frame.length; i++) frame[i] *= ANALYSIS_GAIN;
    return frame;
  };

  it('detects clean fixture notes in the trumpet register', () => {
    const bFlat3 = detectPitch(frameEndingAt(tongued.samples, 1.2), 48000);
    expect(bFlat3).not.toBeNull();
    if (!bFlat3) throw new Error('expected B-flat 3 detection');
    expect(Math.abs(bFlat3.frequency - 233.08)).toBeLessThan(5);
    expect(bFlat3.clarity).toBeGreaterThan(0.8);
    expect(hzToPitch(bFlat3.frequency).note).toBe('B♭3');

    const bFlat4 = detectPitch(frameEndingAt(tongued.samples, 5.4), 48000);
    expect(bFlat4).not.toBeNull();
    if (!bFlat4) throw new Error('expected B-flat 4 detection');
    expect(Math.abs(bFlat4.frequency - 466.16)).toBeLessThan(6);
    expect(bFlat4.clarity).toBeGreaterThan(0.8);
    expect(hzToPitch(bFlat4.frequency).note).toBe('B♭4');
  });

  it('keeps the soft slurred C4 frame above the provisional clarity gate', () => {
    const soft = detectPitch(frameEndingAt(slurred.samples, 9.18), 48000);
    expect(soft).not.toBeNull();
    if (!soft) throw new Error('expected soft C4 detection');
    expect(Math.abs(soft.frequency - 261.63)).toBeLessThan(5);
    expect(soft.clarity).toBeGreaterThan(PITCH_CLARITY_THRESHOLD);
    expect(soft.clarity).toBeLessThan(0.6);
  });

  it('rejects silent and quiet gap frames from the fixtures', () => {
    expect(detectPitch(frameEndingAt(missing.samples, 5), 48000)).toBeNull();
    expect(detectPitch(frameEndingAt(missing.samples, 0.2), 48000)).toBeNull();
    expect(detectPitch(frameEndingAt(tongued.samples, 9), 48000)).toBeNull();
  });

  it('holds a stable reading through the tuner tracker without octave jumps', () => {
    const tracker = new TunerTracker();
    let reading: TunerReading = UNRELIABLE_READING;
    for (let i = 0; i < 9; i++) {
      const endSec = 1.05 + i * 0.045;
      const found = detectPitch(frameEndingAt(tongued.samples, endSec), 48000);
      expect(found).not.toBeNull();
      if (!found) throw new Error('expected frame detection');
      const midi = hzToPitch(found.frequency).midi;
      const time = Math.round((endSec - 1.05) * 1000);
      reading = tracker.update(
        { frequency: found.frequency, midi, clarity: found.clarity, time },
        time,
      );
    }
    expect(reading.status).toBe('reliable');
    if (reading.status !== 'reliable') throw new Error('expected reliable reading');
    expect(reading.midi).toBeGreaterThan(57);
    expect(reading.midi).toBeLessThan(59);
    expect(tunerDisplay(reading, 'concert').note).toBe('B♭3');
  });
});
