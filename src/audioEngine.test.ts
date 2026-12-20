import { describe, expect, it } from 'vitest';
import { classifyMicError } from './audioEngine';

const namedError = (name: string) => Object.assign(new Error(name), { name });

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
