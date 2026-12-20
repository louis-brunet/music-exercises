export type MicState = 'off' | 'requesting' | 'on' | 'denied' | 'unavailable' | 'error';
export type MicFailureState = Exclude<MicState, 'off' | 'requesting' | 'on'>;

// Fixed pre-analysis gain; raise for distant/headset mics, lower if noise triggers detections.
export const ANALYSIS_GAIN = 9.0;
// Analyser window size; 4096 gives low notes more cycles than 2048.
export const ANALYSER_FFT_SIZE = 4096;

interface AudioResources {
  ctx: AudioContext;
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  analyser: AnalyserNode;
  recorder: MediaRecorder | null;
  chunks: Blob[];
}

interface MicDevices {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
}

function hasGetUserMedia(value: unknown): value is MicDevices {
  return (
    typeof value === 'object' &&
    value !== null &&
    'getUserMedia' in value &&
    typeof value.getUserMedia === 'function'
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

export class AudioEngine {
  private resources: AudioResources | null = null;
  private pending: Promise<MicState> | null = null;
  private micState: MicState = 'off';
  private errorMessage = '';
  private disposed = false;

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
    this.micState = 'off';
    if (!resources) return;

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
