export const TAU = Math.PI * 2

export const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x))
export const lerp = (a: number, b: number, w: number) => a + (b - a) * w

/** Progress of `t` through the span from `start` to `end`, 0 to 1. */
export const seg = (t: number, start: number, end: number) => clamp((t - start) / (end - start))
export const smooth = (x: number) => x * x * x * (x * (6 * x - 15) + 10)
export const ease = (t: number, start: number, end: number) => smooth(seg(t, start, end))

/** Rises to 1 halfway through the span and falls back to 0. */
export const bell = (t: number, start: number, end: number) => Math.sin(Math.PI * ease(t, start, end))

/** Height of a ballistic hop, `height` at its peak. */
export const hop = (t: number, start: number, end: number, height: number) => {
  const u = seg(t, start, end)
  return height * 4 * u * (1 - u)
}

/** Damped oscillation that starts at 0, for anything that settles after an impact. */
export const ring = (t: number, amplitude: number, frequency = 16, decay = 6) =>
  t <= 0 ? 0 : amplitude * Math.exp(-decay * t) * Math.sin(frequency * t)
