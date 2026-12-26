/*
 * 16-bit sound as the speech engine wants it (D193). Always copied first: what comes from another process may be a
 * view on a larger buffer, starting at any byte (a Buffer's own `slice` would not copy).
 */
export function floats(bytes: Uint8Array): Float32Array {
  const pcm = new Int16Array(new Uint8Array(bytes).buffer);
  return Float32Array.from(pcm, (x) => x / 32768);
}
