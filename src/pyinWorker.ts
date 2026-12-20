import { analyzePcm } from './pyin';
import type { PyinFrame, PyinNote } from './pyin';

interface AnalyzeRequest {
  id: number;
  samples: Float32Array;
  sampleRate: number;
}

interface AnalyzeResponse {
  id: number;
  notes?: PyinNote[];
  frames?: PyinFrame[];
  error?: string;
}

interface WorkerScope {
  onmessage: ((event: MessageEvent<unknown>) => void) | null;
  postMessage(message: AnalyzeResponse, transfer?: ArrayBuffer[]): void;
}

const scope = globalThis as unknown as WorkerScope;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isRequest = (value: unknown): value is AnalyzeRequest =>
  isRecord(value) &&
  typeof value.id === 'number' &&
  typeof value.sampleRate === 'number' &&
  Number.isFinite(value.sampleRate) &&
  value.sampleRate > 0 &&
  value.samples instanceof Float32Array;

scope.onmessage = (event: MessageEvent<unknown>) => {
  const data = event.data;
  if (!isRequest(data)) return;
  try {
    const { notes, frames } = analyzePcm(data.samples, data.sampleRate);
    scope.postMessage({ id: data.id, notes, frames });
  } catch (error) {
    scope.postMessage({
      id: data.id,
      error: error instanceof Error ? error.message : 'pYIN analysis failed.',
    });
  }
};
