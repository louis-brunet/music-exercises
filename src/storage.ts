import { openDB } from 'idb';
import type { DBSchema } from 'idb';
import { qualifiesForPersonalBest, summarizeTake } from './results';

// Per-exercise best keying arrives with multiple exercises; v1 has the single C major scale.
export const EXERCISE_KEY = 'c-major';

export interface Result {
  id: string;
  date: string;
  tempo: number;
  pitchGreen: number;
  rhythmGreen: number;
  pitchAvg: number | null;
  rhythmAvg: number | null;
  allGreen: boolean;
  isPersonalBest?: boolean;
  notes: {
    target: string;
    played: string | null;
    cents: number | null;
    onsetMs: number | null;
    pitchStatus: string;
    rhythmStatus: string;
  }[];
  extraOnsetsMs?: number[];
  audio?: Blob;
}

interface Best {
  exercise: string;
  tempo: number;
  date: string;
}

interface TrumpetDB extends DBSchema {
  results: { key: string; value: Result };
  bests: { key: string; value: Best };
}

const dbPromise = openDB<TrumpetDB>('trumpet-practice-lab', 1, {
  upgrade(db) {
    db.createObjectStore('results', { keyPath: 'id' });
    db.createObjectStore('bests', { keyPath: 'exercise' });
  },
});

export interface SaveOutcome {
  isPersonalBest: boolean;
  audioDropped: boolean;
}

// Chrome reports quota exhaustion as QuotaExceededError; Firefox uses other error names (known
// limitation — the retry does not fire there).
const isQuotaError = (error: unknown) => (error as { name?: string }).name === 'QuotaExceededError';

export async function saveResult(result: Result): Promise<SaveOutcome> {
  const db = await dbPromise;
  const existingBestBpm = (await db.get('bests', EXERCISE_KEY))?.tempo ?? null;
  const isPersonalBest = qualifiesForPersonalBest(
    summarizeTake(result.notes, result.tempo),
    existingBestBpm,
  );
  const record: Result = { ...result, isPersonalBest };
  let audioDropped = false;
  try {
    await db.put('results', record);
  } catch (error) {
    if (!isQuotaError(error) || record.audio === undefined) throw error;
    audioDropped = true;
    await db.put('results', { ...record, audio: undefined });
  }
  if (isPersonalBest) {
    await db.put('bests', { exercise: EXERCISE_KEY, tempo: record.tempo, date: record.date });
  }
  return { isPersonalBest, audioDropped };
}

export async function getResults(): Promise<Result[]> {
  const results = await (await dbPromise).getAll('results');
  return results.sort((a, b) => b.date.localeCompare(a.date));
}

export async function getBest(): Promise<number | null> {
  return (await dbPromise).get('bests', EXERCISE_KEY).then((x) => x?.tempo ?? null);
}

export async function clearData(): Promise<void> {
  const db = await dbPromise;
  await db.clear('results');
  await db.clear('bests');
}
