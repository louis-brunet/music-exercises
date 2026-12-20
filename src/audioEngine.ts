import type { PcmCapture } from './pyin';
import workletUrl from './pcmCaptureWorklet.ts?worker&url';

export type MicState = 'off' | 'requesting' | 'on' | 'denied' | 'unavailable' | 'error';
export type MicFailureState = Exclude<MicState, 'off' | 'requesting' | 'on'>;

// Fixed pre-analysis gain; raise for distant/headset mics, lower if noise triggers detections.
export const ANALYSIS_GAIN = 9.0;
// Analyser window size; 4096 gives low notes more cycles than 2048.
export const ANALYSER_FFT_SIZE = 4096;

interface CaptureChunk {
  frame: number;
  samples: Float32Array;
}

interface PendingStop {
  resolve: (capture: PcmCapture | null) => void;
  reject: (error: Error) => void;
}

interface CaptureState {
  node: AudioWorkletNode;
  sink: GainNode;
  chunks: CaptureChunk[];
  capturing: boolean;
  pendingStop: PendingStop | null;
}

interface AudioResources {
  ctx: AudioContext;
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  analyser: AnalyserNode;
  recorder: MediaRecorder | null;
  chunks: Blob[];
  capture: CaptureState | null;
  workletModule: Promise<void> | null;
}

interface MicDevices {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function hasGetUserMedia(value: unknown): value is MicDevices {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getUserMedia' in value &&
    typeof value.getUserMedia === 'function'
  );
}

function hasAddModule(value: unknown): value is AudioWorklet {
  return (
    typeof value === 'object' &&
    value !== null &&
    'addModule' in value &&
    typeof value.addModule === 'function'
  );
}

function errorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = error.name;
    if (typeof name === 'string') return name;
  }
  return '';
}

export function classifyMicError(error: unknown): MicFailureState {
  const name = errorName(error);
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
  if (
    name === 'NotFoundError' ||
    name === 'OverconstrainedError' ||
    name === 'DevicesNotFoundError'
  ) {
    return 'unavailable';
  }
  return 'error';
}

function describeMicError(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = error.message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return 'Microphone input could not be started.';
}

function closePort(port: MessagePort): void {
  try {
    port.close();
  } catch {
    // Ignore port close errors during cleanup.
  }
}

function buildCapture(sampleRate: number, chunks: readonly CaptureChunk[]): PcmCapture | null {
  if (chunks.length === 0) return null;
  const sorted = [...chunks].sort((a, b) => a.frame - b.frame);
  const startFrame = sorted[0].frame;
  let endFrame = startFrame;
  for (const chunk of sorted) {
    endFrame = Math.max(endFrame, chunk.frame + chunk.samples.length);
  }
  const samples = new Float32Array(endFrame - startFrame);
  for (const chunk of sorted) {
    samples.set(chunk.samples, chunk.frame - startFrame);
  }
  return { sampleRate, startFrame, samples };
}

export class AudioEngine {
  private resources: AudioResources | null = null;
  private pending: Promise<MicState> | null = null;
  private micState: MicState = 'off';
  private errorMessage = '';
  private disposed = false;
  private captureOperation: 'start' | 'stop' | null = null;
  private captureFailure: Error | null = null;

  get state(): MicState {
    return this.micState;
  }

  get message(): string {
    return this.errorMessage;
  }

  get context(): AudioContext | null {
    return this.resources?.ctx ?? null;
  }

  get analyser(): AnalyserNode | null {
    return this.resources?.analyser ?? null;
  }

  get sampleRate(): number | null {
    return this.resources?.ctx.sampleRate ?? null;
  }

  requestMic(): Promise<MicState> {
    if (this.micState === 'on' && this.resources) return Promise.resolve('on');
    if (this.pending) return this.pending;
    if (this.disposed) return Promise.resolve(this.micState);
    this.micState = 'requesting';
    this.errorMessage = '';
    const pending = this.openMic().finally(() => {
      this.pending = null;
    });
    this.pending = pending;
    return pending;
  }

  async startCapture(): Promise<void> {
    if (this.disposed || !this.resources) {
      throw new Error('Microphone input is not ready for audio capture.');
    }
    if (this.captureOperation) throw new Error('Audio capture is already in progress.');
    this.captureOperation = 'start';
    this.captureFailure = null;
    try {
      const resources = this.resources;
      const capture = await this.ensureCapture(resources);
      if (this.resources !== resources) {
        throw new Error('Audio engine was disposed before capture started.');
      }
      capture.chunks = [];
      capture.capturing = true;
      try {
        capture.node.port.postMessage({ type: 'start' });
      } catch (error) {
        capture.capturing = false;
        throw new Error('Audio capture could not be started.', { cause: error });
      }
    } finally {
      this.captureOperation = null;
    }
  }

  async stopCapture(): Promise<PcmCapture | null> {
    if (this.disposed || !this.resources) return null;
    if (this.captureOperation) throw new Error('Audio capture is already in progress.');
    if (this.captureFailure) {
      const failure = this.captureFailure;
      this.captureFailure = null;
      throw failure;
    }
    const resources = this.resources;
    const capture = resources.capture;
    if (!capture?.capturing) return null;
    this.captureOperation = 'stop';
    try {
      return await new Promise<PcmCapture | null>((resolve, reject) => {
        capture.pendingStop = { resolve, reject };
        try {
          capture.node.port.postMessage({ type: 'stop' });
        } catch (error) {
          capture.pendingStop = null;
          reject(error instanceof Error ? error : new Error('Audio capture could not be stopped.'));
        }
      });
    } finally {
      this.captureOperation = null;
    }
  }

  startRecording(): void {
    const resources = this.resources;
    if (!resources) return;
    const recorder = resources.recorder;
    if (recorder?.state !== 'inactive') return;
    resources.chunks = [];
    recorder.start();
  }

  async stopRecording(): Promise<Blob | null> {
    const resources = this.resources;
    const recorder = resources?.recorder;
    if (!resources || !recorder || recorder.state === 'inactive') return null;
    const chunks = resources.chunks;
    await new Promise<void>((resolve) => {
      recorder.addEventListener(
        'stop',
        () => {
          resolve();
        },
        { once: true },
      );
      recorder.stop();
    });
    return new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const resources = this.resources;
    this.resources = null;
    this.pending = null;
    this.captureOperation = null;
    this.captureFailure = null;
    this.micState = 'off';
    if (!resources) return;

    const capture = resources.capture;
    resources.capture = null;
    if (capture) {
      const pendingStop = capture.pendingStop;
      capture.pendingStop = null;
      capture.capturing = false;
      capture.chunks = [];
      capture.node.port.onmessage = null;
      capture.node.onprocessorerror = null;
      closePort(capture.node.port);
      try {
        capture.node.disconnect();
      } catch {
        // Ignore already-disconnected capture nodes.
      }
      try {
        capture.sink.disconnect();
      } catch {
        // Ignore already-disconnected capture nodes.
      }
      pendingStop?.reject(new Error('Audio capture was disposed before it could be stopped.'));
    }

    if (resources.recorder && resources.recorder.state !== 'inactive') {
      try {
        resources.recorder.stop();
      } catch {
        // Ignore recorder teardown errors.
      }
    }
    try {
      resources.source.disconnect();
      resources.gain.disconnect();
    } catch {
      // Ignore already-disconnected nodes.
    }
    resources.stream.getTracks().forEach((track) => {
      track.stop();
    });
    void resources.ctx.close().catch(() => undefined);
  }

  private async ensureCapture(resources: AudioResources): Promise<CaptureState> {
    if (resources.capture) return resources.capture;
    const worklet: unknown = resources.ctx.audioWorklet;
    if (!hasAddModule(worklet)) {
      throw new Error('Raw audio capture is not supported in this browser.');
    }
    resources.workletModule ??= worklet.addModule(workletUrl);
    try {
      await resources.workletModule;
    } catch (error) {
      resources.workletModule = null;
      throw new Error('Audio capture module could not be loaded.', { cause: error });
    }
    if (this.resources !== resources) {
      throw new Error('Audio engine was disposed before capture started.');
    }

    let node: AudioWorkletNode | null = null;
    let sink: GainNode | null = null;
    try {
      node = new AudioWorkletNode(resources.ctx, 'pcm-capture', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
      });
      sink = resources.ctx.createGain();
      sink.gain.value = 0;
      resources.source.connect(node);
      node.connect(sink);
      sink.connect(resources.ctx.destination);
    } catch (error) {
      if (node) {
        try {
          resources.source.disconnect(node);
        } catch {
          // Ignore partial source cleanup errors.
        }
        closePort(node.port);
      }
      try {
        node?.disconnect();
        sink?.disconnect();
      } catch {
        // Ignore partial cleanup errors.
      }
      throw new Error('Audio capture could not be initialised.', { cause: error });
    }
    const capture: CaptureState = {
      node,
      sink,
      chunks: [],
      capturing: false,
      pendingStop: null,
    };
    node.port.onmessage = (event: MessageEvent) => {
      this.handleCaptureMessage(resources, capture, event);
    };
    node.onprocessorerror = () => {
      this.failCapture(resources, capture, new Error('The audio capture processor failed.'));
    };
    resources.capture = capture;
    return capture;
  }

  private handleCaptureMessage(
    resources: AudioResources,
    capture: CaptureState,
    event: MessageEvent,
  ): void {
    if (this.disposed || this.resources !== resources || resources.capture !== capture) return;
    const data: unknown = event.data;
    if (!isRecord(data)) return;
    if (data.type === 'chunk') {
      const frame = data.frame;
      const samples = data.samples;
      if (
        typeof frame !== 'number' ||
        !Number.isFinite(frame) ||
        !(samples instanceof Float32Array)
      ) {
        this.failCapture(resources, capture, new Error('Audio capture received an invalid chunk.'));
        return;
      }
      if (capture.capturing) capture.chunks.push({ frame, samples });
      return;
    }
    if (data.type === 'stopped') {
      const pendingStop = capture.pendingStop;
      capture.pendingStop = null;
      capture.capturing = false;
      if (!pendingStop) return;
      const result = buildCapture(resources.ctx.sampleRate, capture.chunks);
      capture.chunks = [];
      pendingStop.resolve(result);
    }
  }

  private failCapture(resources: AudioResources, capture: CaptureState, error: Error): void {
    if (resources.capture === capture) resources.capture = null;
    capture.capturing = false;
    capture.chunks = [];
    capture.node.port.onmessage = null;
    capture.node.onprocessorerror = null;
    closePort(capture.node.port);
    try {
      resources.source.disconnect(capture.node);
    } catch {
      // Ignore disconnect errors while failing capture.
    }
    try {
      capture.node.disconnect();
    } catch {
      // Ignore disconnect errors while failing capture.
    }
    try {
      capture.sink.disconnect();
    } catch {
      // Ignore disconnect errors while failing capture.
    }
    const pendingStop = capture.pendingStop;
    capture.pendingStop = null;
    if (pendingStop) {
      pendingStop.reject(error);
    } else {
      this.captureFailure = error;
    }
  }

  private async openMic(): Promise<MicState> {
    const mediaDevices: unknown = navigator.mediaDevices;
    if (!hasGetUserMedia(mediaDevices)) {
      if (this.disposed) return 'off';
      this.micState = 'error';
      this.errorMessage = 'Microphone input is not supported in this browser.';
      return 'error';
    }

    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    try {
      // Fixed pre-analysis gain is deterministic for later onset/pitch work; browser AGC varies over time.
      stream = await mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      ctx = new AudioContext();
      await ctx.resume();
      const source = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      gain.gain.value = ANALYSIS_GAIN;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = ANALYSER_FFT_SIZE;
      analyser.smoothingTimeConstant = 0;
      source.connect(gain);
      gain.connect(analyser);
      if (this.disposed) {
        await this.cleanup(stream, ctx);
        this.micState = 'off';
        return 'off';
      }

      const resources: AudioResources = {
        ctx,
        stream,
        source,
        gain,
        analyser,
        recorder: null,
        chunks: [],
        capture: null,
        workletModule: null,
      };
      try {
        const recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (event) => {
          if (event.data.size) resources.chunks.push(event.data);
        };
        resources.recorder = recorder;
      } catch {
        // Recording is optional; the exercise still runs without a MediaRecorder.
      }
      this.resources = resources;
      this.micState = 'on';
      this.errorMessage = '';
      return 'on';
    } catch (error) {
      await this.cleanup(stream, ctx);
      if (this.disposed) {
        this.micState = 'off';
        return 'off';
      }
      this.micState = classifyMicError(error);
      this.errorMessage = describeMicError(error);
      return this.micState;
    }
  }

  private async cleanup(stream: MediaStream | null, ctx: AudioContext | null): Promise<void> {
    stream?.getTracks().forEach((track) => {
      track.stop();
    });
    if (ctx) {
      await ctx.close().catch(() => undefined);
    }
  }
}
