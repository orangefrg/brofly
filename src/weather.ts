import { Vector3 } from 'three'
import { clamp, ease } from './flight.ts'
import { fade, terrainAt, WATER } from './terrain.ts'
import {
  cloudAt,
  cloudExtinction,
  cloudThreshold,
  mistAt,
  mistExtinction,
  still,
  stormFactor,
  type Drift,
} from './sky-field.ts'

export type WeatherMode = 'steady' | 'valley' | 'microburst'

// Exponential-squared contrast falls to 5% at this optical distance.
export const contrastRange = Math.sqrt(Math.log(20)) / 1000
export const defaultSky = {
  hour: 17.5,
  cloudCover: 0.35,
  cloudBase: 2200 * 0.3048,
  clearKm: contrastRange / 0.000165,
  mist: 0,
  mistDepth: 30,
  humidity: null as number | null,
  linked: true,
  reducedFlash: false,
}
export type SkySettings = typeof defaultSky
export const fogDensity = (rain: number, clearKm = defaultSky.clearKm) =>
  contrastRange / clearKm + 0.000165 * 8 * rain * rain
export const visibilityKm = (rain: number, clearKm = defaultSky.clearKm) =>
  contrastRange / fogDensity(rain, clearKm)
export const runwayWaterMm = (rain: number) => 4 * rain * rain
export const planingDepthMm = 2.54

function environment(rain: number, settings: SkySettings) {
  const link = settings.linked ? ease(rain) : 0
  const cloudCover = settings.cloudCover + (1 - settings.cloudCover) * link
  const cloudBase = settings.cloudBase - Math.max(0, settings.cloudBase - 180) * link
  const cover = 1 - (1 - ease(cloudCover)) * (1 - 0.72 * ease(rain))
  const humidity = settings.humidity ?? clamp(0.46 + 0.53 * Math.sqrt(rain) + 0.38 * settings.mist)
  return {
    ...settings,
    rain,
    humidity,
    cloudCover,
    cloudBase,
    threshold: cloudThreshold(cloudCover),
    visibilityKm: visibilityKm(rain, settings.clearKm),
    fogDensity: fogDensity(rain, settings.clearKm),
    waterMm: runwayWaterMm(rain),
    cover,
    direct: 2.05 - 1.99 * cover,
    ambient: 0.65 + 0.28 * cover,
    exposure: 0.94 + 0.08 * cover,
  } as const
}
export type Environment = ReturnType<typeof environment>

export function rainAt(env: Environment, x: number, y: number, z: number, clouds: Drift = still) {
  return env.rain ? env.rain * stormFactor(x, y, z, env.cloudBase, env.threshold, clouds) : 0
}

export function airDensityAt(env: Environment, x: number, y: number, z: number, clouds: Drift) {
  return fogDensity(rainAt(env, x, y, z, clouds), env.clearKm)
}

export function extinctionAt(
  env: Environment,
  x: number,
  y: number,
  z: number,
  clouds: Drift,
  mist: Drift,
) {
  const deck = cloudAt(x, y, z, env.cloudBase, env.threshold, clouds)
  const ground = env.mist ? env.mist * mistAt(x, y, z, env.mistDepth, mist) : 0
  return airDensityAt(env, x, y, z, clouds) + cloudExtinction * deck + mistExtinction * ground
}

// Patch of rising air over a warm field with a broader, weaker ring of sink.
// The radial profile integrates to zero over the horizontal plane.
function thermal(dx: number, dz: number, radius: number, phase: number) {
  const r2 = (dx * dx + dz * dz) / (radius * radius)
  if (r2 > 20) return 0
  return (2.15 + 0.38 * Math.sin(phase)) * (1 - r2) * Math.exp(-r2)
}

// A training cell over the final approach. At 45 s a practice flight will be
// near the core. The cell continues to drift and pulse during a full trip.
function burst(x: number, z: number, height: number, time: number, wind: Vector3) {
  const t = time - 45
  const dx = x - 24 * Math.sin(t * 0.029)
  const dz = z - 1500 - 35 * Math.sin(t * 0.038)
  const radius = 335 + 20 * Math.sin(t * 0.05)
  const u = (dx * dx + dz * dz) / (2 * radius * radius)
  if (u > 20 || height > 1250) return

  // Axisymmetric impinging jet. Downward speed grows from zero at the
  // surface as F = 1 - (1 + h/H) exp(-h/H). Half its height derivative
  // times radius supplies the radial velocity. There is no singularity on
  // the axis. The outflow peaks one H above ground and fades aloft.
  const H = 38
  const h = height / H
  const decay = Math.exp(-h)
  const strength = (8.7 + 1.5 * Math.cos(t * 0.045)) * (1 - fade(340, 1250, height))
  const core = strength * Math.exp(-u)
  const radial = (0.5 * core * h * decay) / H
  wind.x += dx * radial
  wind.z += dz * radial
  wind.y -= core * (1 - u) * (1 - (1 + h) * decay)
}

export class Weather {
  mode: WeatherMode = 'steady'
  // Independent amplitude controls, normalized to [0, 1].
  gusts = 0
  turbulence = 0
  private settings = { ...defaultSky }
  private conditions = environment(0, this.settings)
  configure(sky: SkySettings) {
    const bounded = (v: number, fallback: number, lo = 0, hi = 1) =>
      Number.isFinite(v) ? clamp(v, lo, hi) : fallback
    this.settings = {
      hour: bounded(sky.hour, defaultSky.hour, 0, 24) % 24,
      cloudCover: bounded(sky.cloudCover, defaultSky.cloudCover),
      cloudBase: bounded(sky.cloudBase, defaultSky.cloudBase, 0, 12000 * 0.3048),
      clearKm: bounded(sky.clearKm, defaultSky.clearKm, 0.1, 50),
      mist: bounded(sky.mist, 0),
      mistDepth: bounded(sky.mistDepth, defaultSky.mistDepth, 1, 200),
      humidity: sky.humidity === null || !Number.isFinite(sky.humidity) ? null : clamp(sky.humidity),
      linked: sky.linked,
      reducedFlash: sky.reducedFlash,
    }
    this.conditions = environment(this.rain, this.settings)
  }
  visibilityAt(x: number, y: number, z: number, clouds = still, mist = still) {
    return contrastRange / extinctionAt(this.conditions, x, y, z, clouds, mist)
  }
  get environment() {
    return this.conditions
  }
  get rain() {
    return this.conditions.rain
  }
  set rain(value: number) {
    this.conditions = environment(Number.isFinite(value) ? clamp(value) : 0, this.settings)
  }
  get fogDensity() {
    return this.conditions.fogDensity
  }
  get waterMm() {
    return this.conditions.waterMm
  }

  // Sample in world meters (+Y up, -Z toward Pine Bend) at simulation seconds.
  // Both vectors are m/s. Use the wind-only path below in the solver so
  // evaluating every wing section needs no allocation.
  sampleEnvironment(
    x: number,
    y: number,
    z: number,
    time: number,
    base: Vector3,
    clouds = still,
    mist = still,
  ) {
    const fogDensity = extinctionAt(this.conditions, x, y, z, clouds, mist)
    return {
      ...this.conditions,
      localRain: rainAt(this.conditions, x, y, z, clouds),
      fogDensity,
      visibilityKm: contrastRange / fogDensity,
      wind: this.sample(x, y, z, time, base, new Vector3()),
    }
  }

  sample(x: number, y: number, z: number, time: number, base: Vector3, out: Vector3): Vector3 {
    out.copy(base)
    const variable = this.gusts > 0 || this.turbulence > 0
    if (this.mode === 'steady' && !variable) return out

    const ground = terrainAt(x, z)
    const height = Math.max(0, y - ground)
    if (variable) {
      // Advect the field with the ambient wind. Ground friction damps horizontal
      // motion and the surface blocks vertical flow. Some variability persists
      // above the valley layer, including at the spin practice altitude.
      const east = x - time * base.x
      const south = z - time * base.z
      const strength = 1 - 0.35 * fade(500, 2000, height)
      const horizontal = strength * (0.35 + 0.65 * fade(0, 55, height))
      const vertical = strength * fade(0, 20, height)

      if (this.gusts > 0) {
        // 175–365 m wavelengths change the flow over the whole aircraft.
        const amplitude = 4 * Math.min(1, this.gusts)
        const broad = amplitude * Math.sin(east * 0.014 + south * 0.01 + 0.46 * time)
        const gust = amplitude * Math.sin(east * 0.021 - south * 0.029 + 0.83 * time)
        out.x += horizontal * (0.78 * broad + 0.36 * gust)
        out.z += horizontal * (0.96 * gust - 0.43 * broad)
        out.y += vertical * 0.18 * gust
      }
      if (this.turbulence > 0) {
        // Smaller, differently oriented eddies can load one wing before the other.
        const amplitude = Math.min(1, this.turbulence)
        const eddy = Math.sin(east * 0.11 + south * 0.064 - 1.32 * time + y * 0.037)
        const swirl = Math.sin(east * 0.19 - south * 0.14 + 2.15 * time - y * 0.078)
        const ripple = Math.sin(east * 0.31 + south * 0.29 - 3.73 * time + y * 0.126)
        out.x += amplitude * horizontal * (0.8 * eddy + 0.46 * swirl - 0.23 * ripple)
        out.z += amplitude * horizontal * (1.2 * eddy - 0.36 * swirl + 0.21 * ripple)
        out.y += amplitude * vertical * (1.4 * eddy + 0.8 * swirl + 0.4 * ripple)
      }
    }
    if (this.mode === 'steady' || height >= 1550) return out

    // Average over several terrain cells to respond to hills, not individual
    // triangle edges. Reversing the ambient wind swaps lift and sink.
    const span = 224
    const riseX = terrainAt(x + span, z) - terrainAt(x - span, z)
    const riseZ = terrainAt(x, z + span) - terrainAt(x, z - span)
    const slopeFlow = (base.x * riseX + base.z * riseZ) / (2 * span)
    const ridge = 2.4 * Math.tanh(2 * slopeFlow) * (1 - fade(140, 900, height))

    // Convective columns lean downwind with altitude. Cool river air adds
    // sink over the water, with a gradual transition across the banks.
    const drift = Math.min(height * 0.12, 75)
    const tx = x - base.x * drift
    const tz = z - base.z * drift
    const phase = 0.074 * time
    const convection =
      thermal(tx - 50, tz - 12600, 180, phase) +
      thermal(tx + 25, tz - 5700, 255, phase + 1.6) +
      thermal(tx - 1020, tz - 7800, 220, phase + 4) +
      thermal(tx + 920, tz - 16400, 185, phase + 2.8) -
      0.55 * (1 - fade(WATER, 0, ground))

    out.y += (1 - fade(420, 1550, height)) * fade(0, 35, height) * (ridge + convection)

    if (this.mode === 'microburst') burst(x, z, height, time, out)
    return out
  }
}
