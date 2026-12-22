// Analytic replay in meters. The pose depends only on the playhead so a slow
// renderer never changes the trajectory, gear timing or camera for a comparison.
export const LOOP = 90
export const TOUCHDOWN = 78
export const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v))
export function ease(n: number) {
  const t = clamp(n)
  return t * t * (3 - 2 * t)
}

export function flightAt(seconds: number) {
  const t = clamp(seconds, 0, LOOP)
  const approach = Math.max(0, TOUCHDOWN - t)
  const roll = Math.max(0, t - TOUCHDOWN)
  const speed = 32 * (1 - roll / 12) + (11 * approach) / TOUCHDOWN
  const z = -108 + approach * (32 + (5.5 * approach) / TOUCHDOWN) - 32 * roll * (1 - roll / 24)
  const align = ease((t - 4) / 43)
  const x = 185 * (align - 1)
  const yaw = -Math.atan2(((185 * 6) / 43) * clamp((t - 4) / 43) * (1 - clamp((t - 4) / 43)), speed || 1)
  const bank =
    -0.16 * Math.sin(2 * Math.PI * clamp((t + 7) / 52)) + 0.015 * Math.sin(t * 1.5) * ease(approach / 8)
  const height = (z + 108 < 98 ? Math.max(0, z + 108) ** 2 / 196 : z + 108 - 49) * 0.058
  const pitch =
    0.008 +
    0.054 * ease((t - 73) / 4) -
    0.062 * ease(roll / 2) +
    0.006 * Math.cos(t * 1.3) * ease(approach / 4)
  const wheelHeight = 1.35 + 0.4 * Math.sin(pitch)
  const orbit = ease((t - 14) / 11) - ease((t - 25) / 13)
  const camYaw =
    -0.43 * (1 - ease((t - 1) / 13)) +
    orbit * 1.28 -
    0.18 * Math.sin(t * 0.21) * ease(approach / 15) +
    0.85 * ease(roll / 11)
  return {
    t,
    speed,
    x,
    y: wheelHeight + height,
    z,
    height,
    yaw,
    pitch,
    bank,
    camYaw,
    rollout: ease(roll / 2),
  }
}

export type View = { yaw: number; elevation: number; zoom: number; mode: 'Director' | 'Chase' | 'Side' }
export const defaultView = (): View => ({ yaw: 0, elevation: 0, zoom: 1, mode: 'Director' })
