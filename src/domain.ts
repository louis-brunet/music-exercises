export type Letter = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';
export interface Spelling {
  letter: Letter;
  accidental: -1 | 0 | 1;
  octave: number;
}
export interface NoteEvent {
  index: number;
  concertMidi: number;
  written: Spelling;
  concert: Spelling;
  duration: 'q';
  onsetBeats: number;
}
export type NotationMode = 'written' | 'concert';
export interface Exercise {
  id: string;
  name: string;
  tempoBpm: number;
  timeSignature: { beats: number; beatValue: number };
  tuningHz: number;
  events: NoteEvent[];
  trailingRestBeats: number;
}

const SEMITONES: Record<Letter, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export const spellingToMidi = ({ letter, accidental, octave }: Spelling) =>
  (octave + 1) * 12 + SEMITONES[letter] + accidental;

export const spellingToVexKey = ({ letter, accidental, octave }: Spelling) =>
  `${letter.toLowerCase()}${accidental < 0 ? 'b' : accidental > 0 ? '#' : ''}/${String(octave)}`;

export const spellingLabel = ({ letter, accidental, octave }: Spelling) =>
  `${letter}${accidental < 0 ? '♭' : accidental > 0 ? '♯' : ''}${String(octave)}`;

export const displaySpelling = (event: NoteEvent, mode: NotationMode) => event[mode];

export const beatDurationMs = (exercise: Exercise, tempoBpm = exercise.tempoBpm) =>
  (60000 / tempoBpm) * (4 / exercise.timeSignature.beatValue);

export const expectedOnsetMs = (
  event: NoteEvent,
  exercise: Exercise,
  tempoBpm = exercise.tempoBpm,
) => event.onsetBeats * beatDurationMs(exercise, tempoBpm);

export const totalBeats = (exercise: Exercise) =>
  exercise.events.reduce((end, e) => Math.max(end, e.onsetBeats + 1), 0) +
  exercise.trailingRestBeats;

const spelling = (letter: Letter, accidental: -1 | 0 | 1, octave: number): Spelling => ({
  letter,
  accidental,
  octave,
});
const event = (
  index: number,
  concertMidi: number,
  written: Spelling,
  concert: Spelling,
): NoteEvent => ({
  index,
  concertMidi,
  written,
  concert,
  duration: 'q',
  onsetBeats: index,
});

// Written C major on a B♭ trumpet sounds a major second lower; both spellings are stored, never derived.
export const C_MAJOR_SCALE: Exercise = {
  id: 'c-major',
  name: 'C major scale',
  tempoBpm: 100,
  timeSignature: { beats: 4, beatValue: 4 },
  tuningHz: 440,
  trailingRestBeats: 1,
  events: [
    event(0, 58, spelling('C', 0, 4), spelling('B', -1, 3)),
    event(1, 60, spelling('D', 0, 4), spelling('C', 0, 4)),
    event(2, 62, spelling('E', 0, 4), spelling('D', 0, 4)),
    event(3, 63, spelling('F', 0, 4), spelling('E', -1, 4)),
    event(4, 65, spelling('G', 0, 4), spelling('F', 0, 4)),
    event(5, 67, spelling('A', 0, 4), spelling('G', 0, 4)),
    event(6, 69, spelling('B', 0, 4), spelling('A', 0, 4)),
    event(7, 70, spelling('C', 0, 5), spelling('B', -1, 4)),
    event(8, 69, spelling('B', 0, 4), spelling('A', 0, 4)),
    event(9, 67, spelling('A', 0, 4), spelling('G', 0, 4)),
    event(10, 65, spelling('G', 0, 4), spelling('F', 0, 4)),
    event(11, 63, spelling('F', 0, 4), spelling('E', -1, 4)),
    event(12, 62, spelling('E', 0, 4), spelling('D', 0, 4)),
    event(13, 60, spelling('D', 0, 4), spelling('C', 0, 4)),
    event(14, 58, spelling('C', 0, 4), spelling('B', -1, 3)),
  ],
};
