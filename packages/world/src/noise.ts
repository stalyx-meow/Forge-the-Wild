// Inputs are signed tile or lattice coordinates. The unsigned result is stable across runtimes.
export function hash(seed: number, x: number, y: number, channel: number): number {
  let bits = seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca77) ^ Math.imul(channel, 0xc2b2ae3d);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  bits = Math.imul(bits ^ (bits >>> 15), 0x846ca68b);
  return (bits ^ (bits >>> 16)) >>> 0;
}

export const randomAt = (seed: number, x: number, y: number, channel: number) =>
  hash(seed, x, y, channel) / 0x100000000;

export function noise(seed: number, x: number, y: number, period: number, channel: number): number {
  const x0 = Math.floor(x / period), y0 = Math.floor(y / period);
  const fraction = (value: number, base: number) => value / period - base;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const tx = smooth(fraction(x, x0)), ty = smooth(fraction(y, y0));
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const top = mix(randomAt(seed, x0, y0, channel), randomAt(seed, x0 + 1, y0, channel), tx);
  const bottom = mix(randomAt(seed, x0, y0 + 1, channel), randomAt(seed, x0 + 1, y0 + 1, channel), tx);
  return mix(top, bottom, ty);
}
