import { describe, expect, it } from 'vitest';
import { decodeWav } from './wav';

const writeAscii = (bytes: Uint8Array, offset: number, text: string): void => {
  for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
};

const makeWav = (
  samples: number[],
  overrides: {
    audioFormat?: number;
    channels?: number;
    sampleRate?: number;
    bitsPerSample?: number;
    dataSize?: number;
    riff?: string;
  } = {},
): Uint8Array => {
  const dataBytes = samples.length * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  writeAscii(bytes, 0, overrides.riff ?? 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(bytes, 8, 'WAVE');
  writeAscii(bytes, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, overrides.audioFormat ?? 1, true);
  view.setUint16(22, overrides.channels ?? 1, true);
  view.setUint32(24, overrides.sampleRate ?? 48000, true);
  view.setUint32(28, ((overrides.sampleRate ?? 48000) * (overrides.bitsPerSample ?? 16)) / 8, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, overrides.bitsPerSample ?? 16, true);
  writeAscii(bytes, 36, 'data');
  view.setUint32(40, overrides.dataSize ?? dataBytes, true);
  samples.forEach((sample, i) => {
    view.setInt16(44 + i * 2, sample, true);
  });
  return bytes;
};

const sampleData = (bytes: Uint8Array): number[] => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = (bytes.length - 44) / 2;
  return Array.from({ length: count }, (_, i) => view.getInt16(44 + i * 2, true));
};

describe('decodeWav', () => {
  it('decodes mono 16-bit PCM samples to -1..1 float', () => {
    const bytes = makeWav([0, 32767, -32768, 16384], { sampleRate: 48000 });
    const decoded = decodeWav(bytes);
    expect(decoded.sampleRate).toBe(48000);
    expect(Array.from(decoded.samples)).toEqual([0, 32767 / 32768, -1, 0.5]);
  });

  it('skips unknown chunks and respects odd-chunk padding', () => {
    const base = makeWav([100, -100]);
    const fmt = base.slice(12, 36);
    const data = base.slice(36);
    const junkPayload = new Uint8Array([1, 2, 3, 4, 5]);
    const bytes = new Uint8Array(12 + fmt.length + 8 + junkPayload.length + 1 + data.length);
    bytes.set(base.slice(0, 12), 0);
    let offset = 12;
    bytes.set(fmt, offset);
    offset += fmt.length;
    writeAscii(bytes, offset, 'JUNK');
    new DataView(bytes.buffer).setUint32(offset + 4, junkPayload.length, true);
    bytes.set(junkPayload, offset + 8);
    offset += 8 + junkPayload.length + 1;
    bytes.set(data, offset);
    const decoded = decodeWav(bytes);
    expect(Array.from(decoded.samples)).toEqual(sampleData(base).map((v) => v / 32768));
  });

  it('rejects non-RIFF headers and short files', () => {
    expect(() => decodeWav(new Uint8Array(4))).toThrow(/too short/);
    expect(() => decodeWav(makeWav([0], { riff: 'NOPE' }))).toThrow(/RIFF\/WAVE/);
  });

  it('rejects unsupported encodings and channel counts', () => {
    expect(() => decodeWav(makeWav([0], { audioFormat: 3 }))).toThrow(/PCM/);
    expect(() => decodeWav(makeWav([0], { channels: 2 }))).toThrow(/mono/);
    expect(() => decodeWav(makeWav([0], { bitsPerSample: 8 }))).toThrow(/16-bit/);
  });

  it('rejects truncated, odd, or missing data chunks', () => {
    expect(() => decodeWav(makeWav([0], { dataSize: 100 }))).toThrow(/truncated/);
    expect(() => decodeWav(makeWav([0], { dataSize: 1 }))).toThrow(/odd/);
    const bytes = makeWav([0]);
    writeAscii(bytes, 36, 'junk');
    expect(() => decodeWav(bytes)).toThrow(/missing data/);
  });
});
