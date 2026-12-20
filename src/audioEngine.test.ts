import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANALYSIS_GAIN, ANALYSER_FFT_SIZE, AudioEngine, classifyMicError } from './audioEngine';

const namedError = (name: string) => Object.assign(new Error(name), { name });

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const makeAudioEnv = () => {
  let getUserMediaCalls = 0;
  let trackStopCalls = 0;
  let closeCalls = 0;
  let resumeShouldFail = false;
  let streamHandler: () => Promise<MediaStream> = () => Promise.resolve(stream);

  const connections: { from: string; to: unknown }[] = [];
  const disconnected: string[] = [];
  const sources: { connect: (target: unknown) => void; disconnect: () => void }[] = [];
  const gains: {
    gain: { value: number };
    connect: (target: unknown) => void;
    disconnect: () => void;
  }[] = [];
  const analysers: {
    fftSize: number;
    smoothingTimeConstant: number;
    connect: (target: unknown) => void;
    disconnect: () => void;
  }[] = [];

  const makeNode = (kind: string) => ({
    connect(target: unknown) {
      connections.push({ from: kind, to: target });
    },
    disconnect() {
      disconnected.push(kind);
    },
  });

  const tracks = [
    {
      stop() {
        trackStopCalls += 1;
      },
    },
  ];
  const stream = { getTracks: () => tracks } as unknown as MediaStream;

  const getUserMedia = () => {
    getUserMediaCalls += 1;
    return streamHandler();
  };

  class FakeAudioContext {
    sampleRate = 48000;

    resume(): Promise<void> {
      if (resumeShouldFail) return Promise.reject(new Error('resume failed'));
      return Promise.resolve();
    }

    createMediaStreamSource() {
      const node = makeNode('source');
      sources.push(node);
      return node;
    }

    createGain() {
      const node = { ...makeNode('gain'), gain: { value: 0 } };
      gains.push(node);
      return node;
    }

    createAnalyser() {
      const node = { ...makeNode('analyse'), fftSize: 0, smoothingTimeConstant: 0 };
      analysers.push(node);
      return node;
    }

    close() {
      closeCalls += 1;
      return Promise.resolve();
    }
  }

  const recorderInstances: FakeMediaRecorder[] = [];

  class FakeMediaRecorder {
    state: 'inactive' | 'recording' | 'paused' = 'inactive';
    mimeType = 'audio/webm';
    ondataavailable: ((event: { data: Blob }) => void) | null = null;
    private stopListeners: (() => void)[] = [];

    constructor() {
      recorderInstances.push(this);
    }

    start() {
      this.state = 'recording';
    }

    stop() {
      this.ondataavailable?.({ data: new Blob(['audio']) });
      this.state = 'inactive';
      for (const listener of this.stopListeners.splice(0)) listener();
    }

    addEventListener(type: string, listener: () => void) {
      if (type === 'stop') this.stopListeners.push(listener);
    }
  }

  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('MediaRecorder', FakeMediaRecorder);

  return {
    stream,
    getUserMediaCalls: () => getUserMediaCalls,
    trackStopCalls: () => trackStopCalls,
    closeCalls: () => closeCalls,
    setResumeShouldFail: (fail: boolean) => {
      resumeShouldFail = fail;
    },
    setStreamHandler: (handler: () => Promise<MediaStream>) => {
      streamHandler = handler;
    },
    connections,
    disconnected,
    sources,
    gains,
    analysers,
    recorderInstances,
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('classifyMicError', () => {
  it('classifies permission and security failures as denied', () => {
    expect(classifyMicError(namedError('NotAllowedError'))).toBe('denied');
    expect(classifyMicError(namedError('SecurityError'))).toBe('denied');
  });

  it('classifies missing or constrained devices as unavailable', () => {
    expect(classifyMicError(namedError('NotFoundError'))).toBe('unavailable');
    expect(classifyMicError(namedError('OverconstrainedError'))).toBe('unavailable');
    expect(classifyMicError(namedError('DevicesNotFoundError'))).toBe('unavailable');
  });

  it('classifies other failures as error', () => {
    expect(classifyMicError(namedError('NotReadableError'))).toBe('error');
    expect(classifyMicError(new Error('boom'))).toBe('error');
    expect(classifyMicError('boom')).toBe('error');
    expect(classifyMicError(null)).toBe('error');
  });
});

describe('AudioEngine lifecycle', () => {
  it('reuses a duplicate in-flight request and configures the analysis graph once', async () => {
    const env = makeAudioEnv();
    const gate = deferred<MediaStream>();
    env.setStreamHandler(() => gate.promise);
    const engine = new AudioEngine();

    const first = engine.requestMic();
    const second = engine.requestMic();
    expect(first).toBe(second);
    expect(env.getUserMediaCalls()).toBe(1);
    expect(engine.state).toBe('requesting');

    gate.resolve(env.stream);
    await expect(first).resolves.toBe('on');
    await expect(second).resolves.toBe('on');
    expect(engine.state).toBe('on');
    expect(engine.context).not.toBeNull();
    expect(engine.analyser).not.toBeNull();
    expect(env.getUserMediaCalls()).toBe(1);
    expect(env.analysers).toHaveLength(1);
    expect(env.analysers[0].fftSize).toBe(ANALYSER_FFT_SIZE);
    expect(env.analysers[0].smoothingTimeConstant).toBe(0);
    expect(env.gains).toHaveLength(1);
    expect(env.gains[0].gain.value).toBe(ANALYSIS_GAIN);
    expect(env.connections).toEqual([
      { from: 'source', to: env.gains[0] },
      { from: 'gain', to: env.analysers[0] },
    ]);

    await expect(engine.requestMic()).resolves.toBe('on');
    expect(env.getUserMediaCalls()).toBe(1);
    engine.dispose();
  });

  it('cleans up partial resources when audio setup fails', async () => {
    const env = makeAudioEnv();
    env.setResumeShouldFail(true);
    const engine = new AudioEngine();

    await expect(engine.requestMic()).resolves.toBe('error');
    expect(engine.state).toBe('error');
    expect(engine.context).toBeNull();
    expect(engine.analyser).toBeNull();
    expect(env.trackStopCalls()).toBe(1);
    expect(env.closeCalls()).toBe(1);
  });

  it('returns denied without creating audio resources when permission is rejected', async () => {
    const env = makeAudioEnv();
    env.setStreamHandler(() => Promise.reject(namedError('NotAllowedError')));
    const engine = new AudioEngine();

    await expect(engine.requestMic()).resolves.toBe('denied');
    expect(engine.state).toBe('denied');
    expect(env.trackStopCalls()).toBe(0);
    expect(env.closeCalls()).toBe(0);
  });

  it('disposes resources idempotently', async () => {
    const env = makeAudioEnv();
    const engine = new AudioEngine();
    await engine.requestMic();

    engine.dispose();
    expect(engine.state).toBe('off');
    expect(engine.context).toBeNull();
    expect(env.trackStopCalls()).toBe(1);
    expect(env.closeCalls()).toBe(1);
    expect(env.disconnected).toEqual(['source', 'gain']);

    engine.dispose();
    expect(env.trackStopCalls()).toBe(1);
    expect(env.closeCalls()).toBe(1);
    expect(env.disconnected).toEqual(['source', 'gain']);
    await expect(engine.requestMic()).resolves.toBe('off');
    expect(env.getUserMediaCalls()).toBe(1);
  });

  it('stops and closes resources that resolve after dispose', async () => {
    const env = makeAudioEnv();
    const gate = deferred<MediaStream>();
    env.setStreamHandler(() => gate.promise);
    const engine = new AudioEngine();

    const request = engine.requestMic();
    engine.dispose();
    gate.resolve(env.stream);
    await expect(request).resolves.toBe('off');
    expect(engine.state).toBe('off');
    expect(env.trackStopCalls()).toBe(1);
    expect(env.closeCalls()).toBe(1);
  });

  it('handles inactive, recording, and paused recorder states', async () => {
    const env = makeAudioEnv();
    const engine = new AudioEngine();
    await engine.requestMic();
    const recorder = env.recorderInstances[0];

    expect(await engine.stopRecording()).toBeNull();

    engine.startRecording();
    expect(recorder.state).toBe('recording');
    const blob = await engine.stopRecording();
    expect(blob).not.toBeNull();
    expect(blob?.type).toBe('audio/webm');
    expect(blob?.size).toBeGreaterThan(0);
    expect(await engine.stopRecording()).toBeNull();

    engine.startRecording();
    recorder.state = 'paused';
    const pausedBlob = await engine.stopRecording();
    expect(pausedBlob).not.toBeNull();
    expect(pausedBlob?.size).toBeGreaterThan(0);
    expect(recorder.state).toBe('inactive');
    engine.dispose();
  });
});
