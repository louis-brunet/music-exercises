import { openDB } from 'idb';
import type { DBSchema } from 'idb';

export interface Result {
  id: string;
  date: string;
  tempo: number;
  pitchGreen: number;
  rhythmGreen: number;
  pitchAvg: number | null;
  rhythmAvg: number | null;
  allGreen: boolean;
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

export async function saveResult(result: Result) {
  const db = await dbPromise;
  await db.put('results', result);
  if (result.allGreen) {
    const old = await db.get('bests', 'c-major');
    if (!old || result.tempo > old.tempo)
      await db.put('bests', { exercise: 'c-major', tempo: result.tempo, date: result.date });
  }
}

export async function getResults(): Promise<Result[]> {
  return (await dbPromise).getAll('results');
}

export async function getBest(): Promise<number | null> {
  return (await dbPromise).get('bests', 'c-major').then((x) => x?.tempo ?? null);
}
