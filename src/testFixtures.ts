import { readFileSync } from 'node:fs';
import { decodeWav } from './wav';
import type { DecodedWav } from './wav';

export type RecordingName =
  'c_major_tongued' | 'c_major_slurred' | 'c_major_missing_notes' | 'mismatched_rhythm';

export const loadRecording = (name: RecordingName): DecodedWav =>
  decodeWav(readFileSync(`data/recordings/${name}.wav`));
