import { clamp, ease } from './flight.ts'
import { fade, rng, terrainAt, WATER } from './terrain.ts'

export type Drift = { x: number; y: number }
export const still = { x: 0, y: 0 }
export const cloudThickness = 260
export const rainFadeStart = 0.7
export const cloudScale = 2700
export const cloudExtinction = 0.014
export const mistExtinction = 0.008
export const noiseSize = 256

// Bake the same wrapped texels for the CPU visibility probe and GPU samplers.
// The histogram makes the cover control measure area at mid-deck, even
// though the sum of noise octaves is far from uniformly distributed.
function bakeNoise() {
  const size = noiseSize
  const rand = rng(419)
  const field = new Float32Array(size * size)
  let gain = 0.65
  for (let n = 4; n <= size; n *= 2) {
    const grid = Float32Array.from({ length: n * n }, rand)
    const at = (x: number, z: number) => grid[(x % n) + (z % n) * n]
    for (let j = 0; j < size; j++) {
      const z = (j * n) / size
      const b = Math.floor(z)
      const v = ease(z - b)
      for (let i = 0; i < size; i++) {
        const x = (i * n) / size
        const a = Math.floor(x)
        const u = ease(x - a)
        const top = at(a, b) * (1 - u) + at(a + 1, b) * u
        const bottom = at(a, b + 1) * (1 - u) + at(a + 1, b + 1) * u
        field[i + j * size] += gain * (top * (1 - v) + bottom * v - 0.5)
      }
    }
    gain *= 0.59
  }
  return Uint8Array.from(field, (x) => 255 * clamp(x + 0.5))
}
export const skyNoise = bakeNoise()
const sorted = skyNoise.slice().sort()
export function cloudThreshold(cover: number) {
  const i = clamp(1 - cover) * (sorted.length - 1)
  const a = Math.floor(i)
  const b = Math.ceil(i)
  return (
    (sorted[a] + (sorted[b] - sorted[a]) * (i - a)) / 255 +
    0.11 * (ease((0.04 - cover) / 0.04) - ease((cover - 0.96) / 0.04))
  )
}

export function noiseAt(u: number, v: number) {
  const x = u * noiseSize - 0.5
  const z = v * noiseSize - 0.5
  const i = Math.floor(x)
  const j = Math.floor(z)
  const row = (n: number) => {
    const k = (n & 255) * noiseSize
    return skyNoise[k + (i & 255)] * (1 - (x - i)) + skyNoise[k + ((i + 1) & 255)] * (x - i)
  }
  return (row(j) * (1 - (z - j)) + row(j + 1) * (z - j)) / 255
}

// Match the density functions in cloud-density.ts, including the half-texel offset
// implicit in linear texture filtering. Wind displacement is in world metres.
function columnAt(x: number, h: number, z: number, threshold: number, drift: Drift) {
  const u = (x - drift.x) / cloudScale
  const v = (z - drift.y) / cloudScale
  const grain = noiseAt(u * 4.3 + h * 0.19, v * 4.3 - h * 0.11)
  const shape = noiseAt(u, v) + (grain - 0.5) * 0.14 - threshold
  const top = 0.58 + 0.42 * fade(-0.06, 0.34, shape)
  return { shape, top }
}

export function cloudAt(x: number, y: number, z: number, base: number, threshold: number, drift: Drift) {
  const h = (y - base) / cloudThickness
  if (h <= 0 || h >= 1) return 0
  const { shape, top } = columnAt(x, h, z, threshold, drift)
  const profile = fade(0, 0.14, h) * (1 - fade(0.48, top, h))
  return fade(-0.04, 0.09, shape - (1 - profile) * 0.09) * profile
}

// Rain falls below the deck even when the mist ends well below cloud base.
// Only the upper part of the moving column cuts off precipitation.
export function stormFactor(
  x: number,
  y: number,
  z: number,
  base: number,
  threshold: number,
  drift: Drift,
) {
  const h = (y - base) / cloudThickness
  if (h <= 0.58 * rainFadeStart) return 1
  if (h >= 1) return 0
  const { top } = columnAt(x, h, z, threshold, drift)
  return 1 - fade(top * rainFadeStart, top, h)
}

// Sample neighbouring slopes to distinguish a sheltered hollow or the foot
// of a ridge from an exposed crest. River water supplies a separate boost.
export function mistPool(x: number, z: number, ground: number) {
  const east = terrainAt(x + 64, z),
    west = terrainAt(x - 64, z)
  const north = terrainAt(x, z - 64),
    south = terrainAt(x, z + 64)
  const bowl = fade(0, 12, (east + west + north + south) * 0.25 - ground)
  const slope = fade(4, 70, Math.hypot(east - west, north - south))
  const river = 1 - fade(WATER, 0, ground)
  return Math.min(1, 0.54 + 0.24 * bowl + 0.13 * slope + 0.38 * river)
}

export function mistAt(x: number, y: number, z: number, depth: number, drift: Drift) {
  const ground = terrainAt(x, z)
  const h = (y - ground) / depth
  if (h >= 1) return 0
  const wisp = noiseAt((x - drift.x) / 338, (z - drift.y) / 175)
  return mistPool(x, z, ground) * (0.45 + 0.95 * wisp) * (1 - fade(0, 1, h))
}
