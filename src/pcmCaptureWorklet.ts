// AudioWorklet global scope: captures raw mono input before ANALYSIS_GAIN as ~4096-sample chunks.
const PROCESSOR_NAME = 'pcm-capture';
const CHUNK_SIZE = 4096;
const RENDER_QUANTUM = 128;

interface ChunkPayload {
  type: 'chunk';
  frame: number;
  samples: Float32Array;
}

class PcmCaptureProcessor extends AudioWorkletProcessor {
  private capturing = false;
  private chunk = new Float32Array(CHUNK_SIZE);
  private chunkLength = 0;
  private chunkStartFrame = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent) => {
      const data: unknown = event.data;
      if (typeof data !== 'object' || data === null || !('type' in data)) return;
      if (data.type === 'start') {
        this.chunk = new Float32Array(CHUNK_SIZE);
        this.chunkLength = 0;
        this.capturing = true;
      } else if (data.type === 'stop') {
        if (this.capturing) {
          this.flush();
          this.capturing = false;
        }
        this.port.postMessage({ type: 'stopped' });
      }
    };
  }

  process(inputs: Float32Array[][]): boolean {
    if (!this.capturing) return true;
    const input = inputs[0];
    const channel = input.length > 0 ? input[0] : undefined;
    const length = channel?.length ?? RENDER_QUANTUM;

    let offset = 0;
    while (offset < length) {
      if (this.chunkLength === 0) this.chunkStartFrame = currentFrame + offset;
      const take = Math.min(CHUNK_SIZE - this.chunkLength, length - offset);
      if (channel) {
        for (let i = 0; i < take; i++) {
          this.chunk[this.chunkLength + i] = channel[offset + i];
        }
      } else {
        this.chunk.fill(0, this.chunkLength, this.chunkLength + take);
      }
      this.chunkLength += take;
      offset += take;
      if (this.chunkLength === CHUNK_SIZE) this.flush();
    }
    return true;
  }

  private flush(): void {
    if (this.chunkLength === 0) return;
    const samples =
      this.chunkLength === CHUNK_SIZE ? this.chunk : this.chunk.slice(0, this.chunkLength);
    const payload: ChunkPayload = {
      type: 'chunk',
      frame: this.chunkStartFrame,
      samples,
    };
    this.port.postMessage(payload, [samples.buffer]);
    this.chunk = new Float32Array(CHUNK_SIZE);
    this.chunkLength = 0;
  }
}

registerProcessor(PROCESSOR_NAME, PcmCaptureProcessor);
