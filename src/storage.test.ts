import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearData, getBest, getResults, saveResult } from './storage';
import type { Result } from './storage';

// Hand-rolled idb fake (no fake-indexeddb dependency): two Map stores keyed like the real schema,
// with an injectable put error for the quota path.
const namedError = (name: string) => Object.assign(new Error(name), { name });

const fakeDb = vi.hoisted(() => {
  const stores: Record<'results' | 'bests', Map<string, Record<string, unknown>>> = {
    results: new Map(),
    bests: new Map(),
  };
  let putError: ((store: string, value: Record<string, unknown>) => Error | null) | null = null;
  return {
    stores,
    setPutError(inject: (store: string, value: Record<string, unknown>) => Error | null) {
      putError = inject;
    },
    reset() {
      stores.results.clear();
      stores.bests.clear();
      putError = null;
    },
    // Promise-shaped returns: callers await and .then these like real IndexedDB methods.
    openDB: () =>
      Promise.resolve({
        get: (store: 'results' | 'bests', key: string) => Promise.resolve(stores[store].get(key)),
        put: (store: 'results' | 'bests', value: Record<string, unknown>) => {
          const error = putError?.(store, value);
          if (error) throw error;
          stores[store].set(String(value.id ?? value.exercise), value);
          return Promise.resolve(value);
        },
        getAll: (store: 'results' | 'bests') => Promise.resolve([...stores[store].values()]),
        clear: (store: 'results' | 'bests') => {
          stores[store].clear();
          return Promise.resolve();
        },
      }),
  };
});

vi.mock('idb', () => ({ openDB: fakeDb.openDB }));

let nextId = 0;

const makeResult = (
  tempo: number,
  options?: { allGreen?: boolean; audio?: Blob; date?: string },
): Result => {
  const allGreen = options?.allGreen !== false;
  const notes = Array.from({ length: 15 }, (_, i) => ({
    target: 'C4',
    played: allGreen ? 'C4' : i === 0 ? null : 'C4',
    cents: allGreen ? 0 : i === 0 ? null : 0,
    onsetMs: 0,
    pitchStatus: allGreen ? 'green' : i === 0 ? 'red' : 'green',
    rhythmStatus: 'green',
  }));
  return {
    id: `result-${String((nextId += 1))}`,
    date: options?.date ?? new Date().toISOString(),
    tempo,
    pitchGreen: allGreen ? 15 : 14,
    rhythmGreen: 15,
    pitchAvg: 0,
    rhythmAvg: 0,
    allGreen,
    notes,
    audio: options?.audio,
  };
};

beforeEach(() => {
  fakeDb.reset();
});

describe('saveResult and getResults', () => {
  it('stores the record with its verdict and round-trips through getResults', async () => {
    const result = makeResult(100);
    const outcome = await saveResult(result);
    expect(outcome).toEqual({ isPersonalBest: true, audioDropped: false });
    const stored = await getResults();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ id: result.id, tempo: 100, isPersonalBest: true });
    expect(stored[0].notes).toEqual(result.notes);
    expect(await getBest()).toBe(100);
  });

  it('returns date-desc sorted results', async () => {
    const january = makeResult(100, { date: '2026-01-01T10:00:00.000Z' });
    const february = makeResult(100, { date: '2026-02-01T10:00:00.000Z' });
    const march = makeResult(100, { date: '2026-03-01T10:00:00.000Z' });
    await saveResult(february);
    await saveResult(march);
    await saveResult(january);
    const stored = await getResults();
    expect(stored.map((result) => result.date)).toEqual([march.date, february.date, january.date]);
  });
});

describe('personal-best rule', () => {
  it('stores the first all-green take as a personal best', async () => {
    const outcome = await saveResult(makeResult(100));
    expect(outcome.isPersonalBest).toBe(true);
    expect(await getBest()).toBe(100);
  });

  it('updates the best only on a higher all-green tempo', async () => {
    await saveResult(makeResult(100));
    expect((await saveResult(makeResult(90))).isPersonalBest).toBe(false);
    expect((await saveResult(makeResult(100))).isPersonalBest).toBe(false);
    expect((await saveResult(makeResult(120))).isPersonalBest).toBe(true);
    expect(await getBest()).toBe(120);
  });

  it('never updates the best for a non-all-green take, regardless of tempo', async () => {
    await saveResult(makeResult(100));
    const outcome = await saveResult(makeResult(200, { allGreen: false }));
    expect(outcome.isPersonalBest).toBe(false);
    expect(await getBest()).toBe(100);
  });

  it('derives the verdict from the notes, not the stored allGreen field', async () => {
    const base = makeResult(100);
    const inconsistent: Result = {
      ...base,
      allGreen: true,
      notes: base.notes.map((note, i) => (i === 0 ? { ...note, pitchStatus: 'red' } : note)),
    };
    expect((await saveResult(inconsistent)).isPersonalBest).toBe(false);
    expect(await getBest()).toBeNull();
  });
});

describe('quota handling', () => {
  it('retries once without the audio blob, keeping measurements and the verdict', async () => {
    fakeDb.setPutError((store, value) =>
      store === 'results' && value.audio ? namedError('QuotaExceededError') : null,
    );
    const outcome = await saveResult(makeResult(100, { audio: new Blob(['take']) }));
    expect(outcome).toEqual({ isPersonalBest: true, audioDropped: true });
    const stored = await getResults();
    expect(stored[0].audio).toBeUndefined();
    expect(stored[0].notes).toHaveLength(15);
    expect(stored[0].isPersonalBest).toBe(true);
    expect(await getBest()).toBe(100);
  });

  it('rejects when the quota failure persists', async () => {
    fakeDb.setPutError(() => namedError('QuotaExceededError'));
    await expect(saveResult(makeResult(100, { audio: new Blob(['take']) }))).rejects.toMatchObject({
      name: 'QuotaExceededError',
    });
    expect(await getResults()).toEqual([]);
    expect(await getBest()).toBeNull();
  });

  it('rethrows a quota error without retrying when there is no audio to drop', async () => {
    const attempts: string[] = [];
    fakeDb.setPutError((store) => {
      attempts.push(store);
      return namedError('QuotaExceededError');
    });
    await expect(saveResult(makeResult(100))).rejects.toMatchObject({
      name: 'QuotaExceededError',
    });
    expect(attempts).toEqual(['results']);
  });

  it('rethrows non-quota errors without retrying', async () => {
    const attempts: unknown[] = [];
    fakeDb.setPutError((store, value) => {
      attempts.push({ store, hasAudio: value.audio !== undefined });
      return namedError('UnknownError');
    });
    await expect(saveResult(makeResult(100, { audio: new Blob(['take']) }))).rejects.toMatchObject({
      name: 'UnknownError',
    });
    expect(attempts).toEqual([{ store: 'results', hasAudio: true }]);
  });
});

describe('clearData', () => {
  it('empties the results and bests stores', async () => {
    await saveResult(makeResult(100));
    await saveResult(makeResult(120));
    await clearData();
    expect(await getResults()).toEqual([]);
    expect(await getBest()).toBeNull();
  });
});
