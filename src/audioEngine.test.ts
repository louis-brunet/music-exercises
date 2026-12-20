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
  let workletSupported = true;
  let addModuleShouldFail = false;
  let nodeShouldFail = false;
  let nodeConnectShouldFail = false;
  let addModuleGate: Promise<void> | null = null;
  const addModuleCalls: string[] = [];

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

  class FakePort {
    onmessage: ((event: MessageEvent) => void) | null = null;
    posted: unknown[] = [];
    transfers: (Transferable[] | undefined)[] = [];
    closed = false;

    postMessage(message: unknown, transfer?: Transferable[]) {
      this.posted.push(message);
      this.transfers.push(transfer);
    }

    emit(data: unknown) {
      this.onmessage?.({ data } as unknown as MessageEvent);
    }

    close() {
      this.closed = true;
    }
  }

  class FakeAudioWorkletNode {
    port = new FakePort();
    onprocessorerror: (() => void) | null = null;
    name: string;
    options: AudioWorkletNodeOptions | undefined;

    constructor(_context: unknown, name: string, options?: AudioWorkletNodeOptions) {
      if (nodeShouldFail) throw new Error('worklet node failed');
      this.name = name;
      this.options = options;
      workletNodes.push(this);
    }

    connect(target: unknown) {
      if (nodeConnectShouldFail) throw new Error('worklet connect failed');
      connections.push({ from: 'worklet', to: target });
    }

    disconnect() {
      disconnected.push('worklet');
    }

    emit(data: unknown) {
      this.port.emit(data);
    }

    triggerProcessorError() {
      this.onprocessorerror?.();
    }
  }
  const workletNodes: FakeAudioWorkletNode[] = [];

  const destination = { kind: 'destination' };

  class FakeAudioContext {
    sampleRate = 48000;
    destination = destination;
    audioWorklet: { addModule: (url: string) => Promise<void> } | undefined;

    constructor() {
      this.audioWorklet = workletSupported
        ? {
            addModule: (url: string) => {
              addModuleCalls.push(url);
              if (addModuleShouldFail) return Promise.reject(new Error('addModule failed'));
              return addModuleGate ?? Promise.resolve();
            },
          }
        : undefined;
    }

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
  vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);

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
    setWorkletSupported: (supported: boolean) => {
      workletSupported = supported;
    },
    setAddModuleShouldFail: (fail: boolean) => {
      addModuleShouldFail = fail;
    },
    setNodeShouldFail: (fail: boolean) => {
      nodeShouldFail = fail;
    },
    setNodeConnectShouldFail: (fail: boolean) => {
      nodeConnectShouldFail = fail;
    },
    setAddModuleGate: (gate: Promise<void> | null) => {
      addModuleGate = gate;
    },
    addModuleCalls: () => addModuleCalls,
    workletNodes: () => workletNodes,
    destination,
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

describe('AudioEngine raw PCM capture', () => {
  it('loads the worklet once lazily, wires the raw graph, and concatenates chunks by frame', async () => {
    const env = makeAudioEnv();
    const engine = new AudioEngine();
    await engine.requestMic();
    expect(env.addModuleCalls()).toHaveLength(0);

    await engine.startCapture();
    expect(env.addModuleCalls()).toHaveLength(1);
    expect(env.addModuleCalls()[0].length).toBeGreaterThan(0);
    expect(env.workletNodes()).toHaveLength(1);
    const node = env.workletNodes()[0];
    expect(node.name).toBe('pcm-capture');
    expect(node.options).toEqual({
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    expect(env.connections).toEqual([
      { from: 'source', to: env.gains[0] },
      { from: 'gain', to: env.analysers[0] },
      { from: 'source', to: node },
      { from: 'worklet', to: env.gains[1] },
      { from: 'gain', to: env.destination },
    ]);
    expect(env.gains[0].gain.value).toBe(ANALYSIS_GAIN);
    expect(env.gains[1].gain.value).toBe(0);
    expect(node.port.posted).toEqual([{ type: 'start' }]);

    node.emit({ type: 'chunk', frame: 1002, samples: new Float32Array([0.125]) });
    node.emit({ type: 'chunk', frame: 1000, samples: new Float32Array([0.25, -0.5]) });
    const stopPromise = engine.stopCapture();
    expect(node.port.posted[node.port.posted.length - 1]).toEqual({ type: 'stop' });
    node.emit({ type: 'stopped' });
    const capture = await stopPromise;
    expect(capture).not.toBeNull();
    if (!capture) throw new Error('expected capture');
    expect(capture.sampleRate).toBe(48000);
    expect(capture.startFrame).toBe(1000);
    expect(Array.from(capture.samples)).toEqual([0.25, -0.5, 0.125]);

    await engine.startCapture();
    expect(env.addModuleCalls()).toHaveLength(1);
    expect(env.workletNodes()).toHaveLength(1);
    expect(node.port.posted[node.port.posted.length - 1]).toEqual({ type: 'start' });
    node.emit({ type: 'chunk', frame: 2000, samples: new Float32Array([1, 2, 3, 4]) });
    const secondStop = engine.stopCapture();
    node.emit({ type: 'stopped' });
    const secondCapture = await secondStop;
    expect(secondCapture).not.toBeNull();
    if (!secondCapture) throw new Error('expected second capture');
    expect(secondCapture.startFrame).toBe(2000);
    expect(Array.from(secondCapture.samples)).toEqual([1, 2, 3, 4]);

    engine.dispose();
    expect(env.disconnected).toContain('worklet');
    expect(env.disconnected).toContain('source');
  });

  it('fills frame gaps with silence and returns null when no chunks were captured', async () => {
    const env = makeAudioEnv();
    const engine = new AudioEngine();
    await engine.requestMic();
    expect(await engine.stopCapture()).toBeNull();

    await engine.startCapture();
    const node = env.workletNodes()[0];
    node.emit({ type: 'chunk', frame: 500, samples: new Float32Array([1, 2]) });
    node.emit({ type: 'chunk', frame: 505, samples: new Float32Array([3]) });
    const stopPromise = engine.stopCapture();
    node.emit({ type: 'stopped' });
    const capture = await stopPromise;
    expect(capture).not.toBeNull();
    if (!capture) throw new Error('expected capture');
    expect(capture.startFrame).toBe(500);
    expect(Array.from(capture.samples)).toEqual([1, 2, 0, 0, 0, 3]);

    await engine.startCapture();
    const emptyStop = engine.stopCapture();
    node.emit({ type: 'stopped' });
    await expect(emptyStop).resolves.toBeNull();
    engine.dispose();
  });

  it('rejects concurrent start and stop operations', async () => {
    const env = makeAudioEnv();
    const engine = new AudioEngine();
    await engine.requestMic();

    const firstStart = engine.startCapture();
    await expect(engine.startCapture()).rejects.toThrow(/already in progress/);
    await firstStart;

    const firstStop = engine.stopCapture();
    await expect(engine.stopCapture()).rejects.toThrow(/already in progress/);
    env.workletNodes()[0].emit({ type: 'stopped' });
    await expect(firstStop).resolves.toBeNull();
    engine.dispose();
  });

  it('reports unsupported worklets, load failures, and node init failures without breaking the mic', async () => {
    const env = makeAudioEnv();
    env.setWorkletSupported(false);
    const engine = new AudioEngine();
    await engine.requestMic();
    await expect(engine.startCapture()).rejects.toThrow(/not supported/);
    expect(engine.state).toBe('on');
    expect(env.workletNodes()).toHaveLength(0);
    engine.dispose();

    const env2 = makeAudioEnv();
    env2.setAddModuleShouldFail(true);
    const engine2 = new AudioEngine();
    await engine2.requestMic();
    await expect(engine2.startCapture()).rejects.toThrow(/module could not be loaded/);
    env2.setAddModuleShouldFail(false);
    await engine2.startCapture();
    expect(env2.addModuleCalls()).toHaveLength(2);
    engine2.dispose();

    const env3 = makeAudioEnv();
    env3.setNodeShouldFail(true);
    const engine3 = new AudioEngine();
    await engine3.requestMic();
    await expect(engine3.startCapture()).rejects.toThrow(/could not be initialised/);
    engine3.dispose();
  });

  it('disconnects partial capture graph and closes the port when wiring fails', async () => {
    const env = makeAudioEnv();
    env.setNodeConnectShouldFail(true);
    const engine = new AudioEngine();
    await engine.requestMic();
    await expect(engine.startCapture()).rejects.toThrow(/could not be initialised/);
    const node = env.workletNodes()[0];
    expect(node.port.closed).toBe(true);
    expect(env.disconnected).toEqual(expect.arrayContaining(['source', 'worklet', 'gain']));
    expect(engine.state).toBe('on');
    engine.dispose();
  });

  it('rejects stop on invalid chunks and processor errors without repeating the error', async () => {
    const env = makeAudioEnv();
    const engine = new AudioEngine();
    await engine.requestMic();
    await engine.startCapture();
    const node = env.workletNodes()[0];
    const stopPromise = engine.stopCapture();
    node.emit({ type: 'chunk', frame: 0, samples: new Float32Array([1]) });
    node.emit({ type: 'chunk', frame: 1, samples: 'bad' });
    await expect(stopPromise).rejects.toThrow(/invalid chunk/);
    expect(node.port.closed).toBe(true);
    expect(engine.state).toBe('on');
    await expect(engine.stopCapture()).resolves.toBeNull();
    engine.dispose();

    const env2 = makeAudioEnv();
    const engine2 = new AudioEngine();
    await engine2.requestMic();
    await engine2.startCapture();
    const node2 = env2.workletNodes()[0];
    node2.triggerProcessorError();
    await expect(engine2.stopCapture()).rejects.toThrow(/processor failed/);
    expect(node2.port.closed).toBe(true);
    await expect(engine2.stopCapture()).resolves.toBeNull();
    engine2.dispose();
  });

  it('rejects a pending stop on dispose and cleans up capture nodes', async () => {
    const env = makeAudioEnv();
    const engine = new AudioEngine();
    await engine.requestMic();
    await engine.startCapture();
    const node = env.workletNodes()[0];
    const stopPromise = engine.stopCapture();
    engine.dispose();
    await expect(stopPromise).rejects.toThrow(/disposed/);
    expect(node.port.closed).toBe(true);
    expect(env.disconnected).toContain('worklet');
    expect(env.trackStopCalls()).toBe(1);
    expect(env.closeCalls()).toBe(1);
    await expect(engine.stopCapture()).resolves.toBeNull();
    await expect(engine.startCapture()).rejects.toThrow(/not ready/);
  });
});
