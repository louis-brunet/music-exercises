import { describe, expect, it } from 'vitest';
import {
  C_MAJOR_SCALE,
  WRITTEN_TRANSPOSITION_SEMITONES,
  beatDurationMs,
  concertToWrittenMidi,
  displaySpelling,
  expectedOnsetMs,
  midiToSpelling,
  spellingLabel,
  spellingToMidi,
  spellingToVexKey,
  totalBeats,
  writtenToConcertMidi,
} from './domain';

const WRITTEN_LETTERS = [
  'C4',
  'D4',
  'E4',
  'F4',
  'G4',
  'A4',
  'B4',
  'C5',
  'B4',
  'A4',
  'G4',
  'F4',
  'E4',
  'D4',
  'C4',
];
const CONCERT_LABELS = [
  'B♭3',
  'C4',
  'D4',
  'E♭4',
  'F4',
  'G4',
  'A4',
  'B♭4',
  'A4',
  'G4',
  'F4',
  'E♭4',
  'D4',
  'C4',
  'B♭3',
];
const CONCERT_MIDI = [58, 60, 62, 63, 65, 67, 69, 70, 69, 67, 65, 63, 62, 60, 58];

describe('C_MAJOR_SCALE', () => {
  it('has 15 quarter-note events ascending then descending', () => {
    const { events } = C_MAJOR_SCALE;
    expect(events).toHaveLength(15);
    expect(events.map((e) => e.index)).toEqual([...Array(15).keys()]);
    expect(events.map((e) => e.onsetBeats)).toEqual([...Array(15).keys()]);
    expect(events.every((e) => (e.duration as string) === 'q')).toBe(true);
    const midis = events.map((e) => e.concertMidi);
    expect(midis.slice(0, 8)).toEqual([...midis.slice(0, 8)].sort((a, b) => a - b));
    expect(midis.slice(7)).toEqual([...midis.slice(7)].sort((a, b) => b - a));
  });

  it('uses the exact concert MIDI sequence', () => {
    expect(C_MAJOR_SCALE.events.map((e) => e.concertMidi)).toEqual(CONCERT_MIDI);
  });

  it('stores explicit written C major spellings', () => {
    expect(C_MAJOR_SCALE.events.map((e) => spellingLabel(e.written))).toEqual(WRITTEN_LETTERS);
    expect(C_MAJOR_SCALE.events.every((e) => e.written.accidental === 0)).toBe(true);
    const octaves = C_MAJOR_SCALE.events.map((e) => e.written.octave);
    expect(octaves.slice(0, 8)).toEqual([4, 4, 4, 4, 4, 4, 4, 5]);
    expect(octaves.slice(7)).toEqual([5, 4, 4, 4, 4, 4, 4, 4]);
  });

  it('stores explicit concert B-flat major spellings, never sharps', () => {
    expect(C_MAJOR_SCALE.events.map((e) => spellingLabel(e.concert))).toEqual(CONCERT_LABELS);
    for (const event of C_MAJOR_SCALE.events) {
      expect(event.concert.accidental).not.toBe(1);
      expect(
        [spellingLabel(event.written), spellingLabel(event.concert)].some(
          (l) => l.startsWith('A♯') || l.startsWith('D♯'),
        ),
      ).toBe(false);
    }
    const flats = C_MAJOR_SCALE.events
      .filter((e) => e.concert.accidental === -1)
      .map((e) => e.concert.letter);
    expect(flats.every((l) => l === 'B' || l === 'E')).toBe(true);
    expect(flats.length).toBeGreaterThan(0);
  });

  it('sounds a major second below written pitch for every event', () => {
    for (const event of C_MAJOR_SCALE.events) {
      expect(spellingToMidi(event.written) - event.concertMidi).toBe(2);
      expect(spellingToMidi(event.concert)).toBe(event.concertMidi);
    }
  });

  it('computes expected onsets at 100 BPM and 16 total beats', () => {
    expect(beatDurationMs(C_MAJOR_SCALE)).toBe(600);
    expect(C_MAJOR_SCALE.events.map((e) => expectedOnsetMs(e, C_MAJOR_SCALE))).toEqual(
      [...Array(15).keys()].map((i) => i * 600),
    );
    expect(totalBeats(C_MAJOR_SCALE)).toBe(16);
  });

  it('accepts a selected tempo override without changing the exercise', () => {
    expect(beatDurationMs(C_MAJOR_SCALE, 120)).toBe(500);
    expect(expectedOnsetMs(C_MAJOR_SCALE.events[4], C_MAJOR_SCALE, 120)).toBe(2000);
  });
});

describe('spelling helpers', () => {
  it('converts spellings to VexFlow keys and labels', () => {
    expect(spellingToVexKey({ letter: 'B', accidental: -1, octave: 3 })).toBe('bb/3');
    expect(spellingToVexKey({ letter: 'E', accidental: -1, octave: 4 })).toBe('eb/4');
    expect(spellingToVexKey({ letter: 'C', accidental: 0, octave: 5 })).toBe('c/5');
    expect(spellingLabel({ letter: 'B', accidental: -1, octave: 3 })).toBe('B♭3');
    expect(spellingToMidi({ letter: 'C', accidental: 0, octave: 4 })).toBe(60);
  });

  it('displaySpelling returns the stored spelling object and does not mutate the exercise', () => {
    const before = JSON.stringify(C_MAJOR_SCALE);
    const event = C_MAJOR_SCALE.events[3];
    expect(displaySpelling(event, 'written')).toBe(event.written);
    expect(displaySpelling(event, 'concert')).toBe(event.concert);
    expect(JSON.stringify(C_MAJOR_SCALE)).toBe(before);
  });
});

describe('midiToSpelling', () => {
  it('names all 12 pitch classes with trumpet-friendly flats', () => {
    const labels = Array.from({ length: 12 }, (_, i) => spellingLabel(midiToSpelling(60 + i)));
    expect(labels).toEqual([
      'C4',
      'D♭4',
      'D4',
      'E♭4',
      'E4',
      'F4',
      'G♭4',
      'G4',
      'A♭4',
      'A4',
      'B♭4',
      'B4',
    ]);
    for (let midi = 0; midi <= 127; midi++) {
      expect(midiToSpelling(midi).accidental).toBeLessThanOrEqual(0);
    }
  });

  it('handles octave boundaries', () => {
    expect(spellingLabel(midiToSpelling(59))).toBe('B3');
    expect(spellingLabel(midiToSpelling(60))).toBe('C4');
    expect(spellingLabel(midiToSpelling(71))).toBe('B4');
    expect(spellingLabel(midiToSpelling(72))).toBe('C5');
    expect(spellingLabel(midiToSpelling(58))).toBe('B♭3');
  });

  it('transposes concert and written pitch by a major second', () => {
    expect(WRITTEN_TRANSPOSITION_SEMITONES).toBe(2);
    expect(concertToWrittenMidi(58)).toBe(60);
    expect(writtenToConcertMidi(60)).toBe(58);
    expect(spellingLabel(midiToSpelling(concertToWrittenMidi(58)))).toBe('C4');
    expect(spellingLabel(midiToSpelling(58))).toBe('B♭3');
    for (let midi = 48; midi <= 84; midi++) {
      expect(concertToWrittenMidi(writtenToConcertMidi(midi))).toBe(midi);
    }
  });
});
