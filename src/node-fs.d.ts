// Minimal ambient typing for test fixtures; @types/node is intentionally not a dependency.
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array;
}
