import type { PyinAnalysis, PyinFrame, PyinNote } from './pyin';

interface PendingRequest {
  resolve: (analysis: PyinAnalysis) => void;
  reject: (error: Error) => void;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isPyinNote = (value: unknown): value is PyinNote =>
  isRecord(value) &&
  typeof value.timeSec === 'number' &&
  typeof value.durationSec === 'number' &&
  typeof value.frequencyHz === 'number' &&
  typeof value.midi === 'number' &&
  typeof value.clarity === 'number';

const isPyinNotes = (value: unknown): value is PyinNote[] => {
  if (!Array.isArray(value)) return false;
  return (value as unknown[]).every(isPyinNote);
};

const isPyinFrame = (value: unknown): value is PyinFrame =>
  isRecord(value) &&
  typeof value.timeSec === 'number' &&
  typeof value.frequencyHz === 'number' &&
  typeof value.clarity === 'number';

const isPyinFrames = (value: unknown): value is PyinFrame[] => {
  if (!Array.isArray(value)) return false;
  return (value as unknown[]).every(isPyinFrame);
};

// Lazy, reusable module worker wrapper: one request id -> pending promise, transferred PCM.
export class PyinClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();
  private disposed = false;

  analyze(samples: Float32Array, sampleRate: number): Promise<PyinAnalysis> {
    if (this.disposed) return Promise.reject(new Error('pYIN worker has been disposed.'));
    let worker: Worker;
    try {
      worker = this.getWorker();
    } catch (error) {
      return Promise.reject(
        error instanceof Error ? error : new Error('pYIN worker could not be created.'),
      );
    }
    return new Promise<PyinAnalysis>((resolve, reject) => {
      const id = this.nextId;
      this.nextId += 1;
      this.pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, samples, sampleRate }, [samples.buffer]);
      } catch (error) {
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error('pYIN analysis request failed.'));
      }
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.failAll(new Error('pYIN worker was disposed.'));
    this.worker?.terminate();
    this.worker = null;
  }

  private getWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('./pyinWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<unknown>) => {
      const data: unknown = event.data;
      if (!isRecord(data) || typeof data.id !== 'number') return;
      const request = this.pending.get(data.id);
      if (!request) return;
      this.pending.delete(data.id);
      if (typeof data.error === 'string') {
        request.reject(new Error(data.error));
        return;
      }
      if (!isPyinNotes(data.notes) || !isPyinFrames(data.frames)) {
        request.reject(new Error('pYIN worker returned invalid analysis.'));
        return;
      }
      request.resolve({ notes: data.notes, frames: data.frames });
    };
    worker.onerror = (event) => {
      this.failWorker(event.message || 'pYIN worker failed.');
    };
    worker.onmessageerror = () => {
      this.failWorker('pYIN worker message could not be decoded.');
    };
    this.worker = worker;
    return worker;
  }

  private failWorker(message: string): void {
    const worker = this.worker;
    this.worker = null;
    worker?.terminate();
    this.failAll(new Error(message));
  }

  private failAll(error: Error): void {
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const request of pending) request.reject(error);
  }
}
