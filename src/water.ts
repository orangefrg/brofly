import { Vector3 } from 'three'
import { clamp, ease } from './flight.ts'
import type { FlightSim } from './simulation.ts'
import { bank, bedAt, bridgeZ, crossing, fade, pond, river, rng, WATER } from './terrain.ts'
import { WaterGrid } from './water-grid.ts'

const { sin, cos, sqrt, abs, floor, PI } = Math
const inPond = (x: number, z: number) => (x - pond.x) ** 2 + (z - pond.z) ** 2 <= pond.radius ** 2

// Flow is prescribed toward Pine Bend (−Z). At each section integrate h*u_z
// on the actual bed, including slower water in the shallows. The X component
// below follows the tangent of a lane at constant fractional channel width.
export const discharge = 950 // m³/s
const sectionPitch = 8
type Section = { center: number; radius: number; slope: number; widening: number; speed: number }
const sections = new Map<number, Section>()
const profile = (lane: number, depth: number) =>
  (1 - 0.78 * Math.min(1, lane * lane)) * fade(0, 2.5, depth)

function radiusAt(z: number) {
  const slope = (river(z + 2, true) - river(z - 2, true)) / 4
  return -bank(river(z, true), z, true) * sqrt(1 + slope * slope)
}

function section(z: number) {
  let line = sections.get(z)
  if (!line) {
    const center = river(z, true)
    const slope = (river(z + 2, true) - river(z - 2, true)) / 4
    const radius = radiusAt(z)
    const widening = (radiusAt(z + 4) - radiusAt(z - 4)) / 8
    let area = 0
    // Include a margin for flooded triangles outside the analytic banks.
    const dx = (2 * radius + 64) / 40
    for (let i = 0; i < 40; i++) {
      const offset = (i - 19.5) * dx
      const h = WATER - bedAt(center + offset, z)
      if (h > 0) area += dx * h * profile(offset / radius, h)
    }
    line = { center, radius, slope, widening, speed: -discharge / Math.max(1, area) }
    sections.set(z, line)
  }
  return line
}

type Flow = { x: number; z: number; depth: number; foam: number }
const piers = [-84, 84].map(crossing) // The outer two supports are on land.

function deflect(flow: Flow, x: number, z: number) {
  for (const pier of piers) {
    const dx = x - pier.x,
      dz = z - pier.z
    const distance2 = dx * dx + dz * dz
    if (distance2 > 55 ** 2) continue
    const { x: u, z: v } = flow
    const speed = Math.sqrt(u * u + v * v)
    if (!speed) continue
    // Streamlines around a cylinder stretched along the 11 m pier. Add
    // alternating shear lobes in its lee and a foam source at each shoulder.
    const along = (dx * u + dz * v) / speed
    const a = along / 6,
      b = (dz * u - dx * v) / (3.5 * speed)
    const r2 = a * a + b * b
    const obstacle = (1 - fade(42 ** 2, 55 ** 2, distance2)) / Math.max(1, r2 * r2)
    const lee = fade(4, 10, along) * (1 - fade(12, 45, along)) * Math.exp(-0.4 * b * b)
    const forward = (1 + (b * b - a * a) * obstacle) * (1 - 0.8 * lee) * fade(0, 1, r2)
    const lateral = -(7 / 6) * a * b * obstacle + 0.38 * lee * sin(0.48 * along)
    flow.x = forward * u - lateral * v
    flow.z = forward * v + lateral * u
    flow.foam = clamp(flow.foam + 1.4 * r2 * obstacle + lee)
  }
}

export function flowAt(x: number, z: number, out: Flow = { x: 0, z: 0, depth: 0, foam: 0 }) {
  out.depth = Math.max(0, WATER - bedAt(x, z))
  out.x = out.z = out.foam = 0
  if (!out.depth || inPond(x, z)) return out
  const start = floor(z / sectionPitch) * sectionPitch
  const a = section(start),
    b = section(start + sectionPitch)
  const u = (z - start) / sectionPitch
  const widthChange = b.radius - a.radius
  const lane = (x - a.center - u * (b.center - a.center)) / (a.radius + u * widthChange)
  const slope = a.slope + u * (b.slope - a.slope) + lane * (a.widening + u * (b.widening - a.widening))
  const weight = profile(lane, out.depth)
  out.z = (a.speed + u * (b.speed - a.speed)) * weight
  out.x = out.z * slope
  out.foam = 0.46 * (1 - weight) * fade(0, 0.65, out.depth)
  if (abs(z - bridgeZ) < 100) deflect(out, x, z)
  return out
}

// Intrinsic angular frequency plus the Doppler shift from the current in
// the propagation direction. k is in radians per metre, h in metres.
export function waveFrequency(k: number, h: number, current: number) {
  return sqrt(9.81 * k * Math.tanh(k * h)) + k * current
}

// A fixed directional spectrum allows a wind reversal to reweight existing
// trains without rotating their wave vectors about an arbitrary world origin.
const seed = rng(5819)
export const trains = Array.from({ length: 8 }, (_, i) => {
  const heading = ((i + 0.18 * (seed() - 0.5)) * PI) / 4
  const k = (2 * PI) / (5.3 + 4.8 * seed())
  return {
    x: cos(heading),
    z: sin(heading),
    k,
    phase: 2 * PI * seed(),
    duration: 14 + 5 * seed(),
  }
})

// A train is coherent over a finite group. Accumulating the Doppler shift
// over an entire flight would shear waves on bends into subpixel stripes.
// Overlap independently seeded groups rather than resetting to a common
// reference frequency, which would cancel small current and depth shifts.
function groupAt(index: number, time: number) {
  const { phase, duration } = trains[index]
  const group = floor(time / duration + 0.5)
  const age = time - group * duration
  const other = group + Math.sign(age)
  const offset = (n: number) => phase + n * (index + 1.37) + n * n * 2.399963
  const f = clamp((abs(age) / duration - 0.36) / 0.28)
  return {
    age,
    phase: offset(group),
    next: offset(other),
    interval: (other - group) * duration,
    blend: ease(f),
    rate: (6 * f * (1 - f) * Math.sign(age)) / (0.28 * duration),
  }
}

// Static unobstructed upwind distance for each train. Cache only the nearby
// lattice, then blend the four surrounding values so there is no tile seam.
const fetchPitch = 8
const fetchCache = new Map<number, Float32Array>()
function fetchAt(i: number, j: number) {
  const key = i + 4096 * j
  let exposure = fetchCache.get(key)
  if (!exposure) {
    const x = i * fetchPitch,
      z = j * fetchPitch
    exposure = new Float32Array(trains.length)
    for (let n = 0; n < trains.length; n++) {
      const dir = trains[n]
      let distance = 0
      while (distance < 256 && bedAt(x - distance * dir.x, z - distance * dir.z) < WATER)
        distance += fetchPitch
      exposure[n] = sqrt(distance / 256)
    }
    if (fetchCache.size >= 4096) fetchCache.clear()
    fetchCache.set(key, exposure)
  }
  return exposure
}

export type WaterSample = {
  body: 'pond' | 'river'
  depth: number // undisturbed depth to the triangulated bed
  height: number // displaced free surface, MSL
  normal: Vector3
  velocity: Vector3 // world m/s, including wave orbital motion
}
export function waterSample(): WaterSample {
  return {
    body: 'river',
    depth: 0,
    height: WATER,
    normal: new Vector3(0, 1, 0),
    velocity: new Vector3(),
  }
}

export class Water {
  readonly grid = new WaterGrid(flowAt)
  private flight?: FlightSim
  private readonly wind = new Vector3()
  private readonly air = new Vector3()
  private readonly flow: Flow = { x: 0, z: 0, depth: 0, foam: 0 }
  private rain = 0
  private groupTime = NaN
  private groups: ReturnType<typeof groupAt>[] = []

  reset(sim: FlightSim) {
    this.grid.reset()
    this.flight = sim
    this.wind.copy(sim.wind)
    this.rain = sim.weather.rain
  }

  step(sim: FlightSim, dt: number) {
    if (this.flight !== sim) this.reset(sim)
    this.grid.step(dt, sim.position)
    this.wind.lerp(sim.wind, -Math.expm1(-dt / 1.8))
    this.rain += (sim.weather.rain - this.rain) * -Math.expm1(-dt / 0.35)
  }

  private waves(x: number, z: number, time: number, flow: Flow, velocity?: Vector3) {
    const weather = this.flight?.weather
    const wind =
      weather && (weather.mode !== 'steady' || weather.gusts || weather.turbulence)
        ? weather.sample(x, WATER, z, time, this.wind, this.air)
        : this.wind
    const speed = sqrt(wind.x * wind.x + wind.z * wind.z)
    if (speed < 0.05) return 0
    if (time !== this.groupTime) {
      this.groupTime = time
      for (let n = 0; n < trains.length; n++) this.groups[n] = groupAt(n, time)
    }
    const i = floor(x / fetchPitch),
      j = floor(z / fetchPitch)
    const u = x / fetchPitch - i,
      v = z / fetchPitch - j
    const a = fetchAt(i, j),
      b = fetchAt(i + 1, j)
    const c = fetchAt(i, j + 1),
      d = fetchAt(i + 1, j + 1)
    const scale = 0.062 * fade(0, 11, speed) * fade(0, 3, flow.depth)
    let height = 0
    for (let n = 0; n < trains.length; n++) {
      const wave = trains[n]
      const alignment = (wind.x * wave.x + wind.z * wave.z) / speed
      if (alignment <= 0) continue
      const fetch = (a[n] * (1 - u) + b[n] * u) * (1 - v) + (c[n] * (1 - u) + d[n] * u) * v
      const amplitude = scale * alignment * alignment * alignment * alignment * fetch
      const current = flow.x * wave.x + flow.z * wave.z
      const omega = waveFrequency(wave.k, flow.depth, current)
      const group = this.groups[n]
      const kx = wave.k * (wave.x * x + wave.z * z) - omega * group.age
      const phase = kx + group.phase
      const next = kx + group.next + omega * group.interval
      const first = sin(phase),
        second = group.blend ? sin(next) : first
      const elevation = amplitude * (first + group.blend * (second - first))
      height += elevation
      if (velocity) {
        const intrinsic = omega - wave.k * current
        const orbital = (elevation * 9.81 * wave.k) / intrinsic
        velocity.x += wave.x * orbital
        velocity.z += wave.z * orbital
        velocity.y +=
          amplitude *
          (group.rate * (second - first) -
            intrinsic * ((1 - group.blend) * cos(phase) + group.blend * cos(next)))
      }
    }
    return height
  }

  // Bounded disturbances are driven by weather and 120 Hz airflow packets.
  // Neither the count of rendered drops nor the drawing cadence enters here.
  private displacement(x: number, z: number, time: number, flow: Flow, velocity?: Vector3) {
    let height = this.waves(x, z, time, flow, velocity)
    const edge = fade(0, 0.55, flow.depth)
    if (this.rain > 0.001) {
      const i = Math.round(x / 3),
        j = Math.round(z / 3)
      const seed = Math.imul(i, 0x3adf675b) ^ Math.imul(j, 0x77b1d4a9) ^ 0x43e512
      const phase = time * 1.45 + (seed >>> 16) / 65536
      const age = phase - floor(phase)
      const dx = x - i * 3 + ((seed & 255) - 127) / 480
      const dz = z - j * 3 + (((seed >>> 8) & 255) - 127) / 480
      const r = sqrt(dx * dx + dz * dz) - 0.88 * age
      const pulse = 1 - 10 * r * r
      if (pulse > 0) {
        const wave = sin(2 * PI * age),
          envelope = 4 * age * (1 - age)
        const gain = 0.005 * edge * this.rain * pulse
        height += gain * pulse * wave * envelope
        if (velocity) {
          const rate = 2 * PI * cos(2 * PI * age) * envelope + 4 * (1 - 2 * age) * wave
          velocity.y += gain * 1.45 * (35.2 * r * wave * envelope + pulse * rate)
        }
      }
    }
    const wake = this.flight?.wake
    if (wake?.active) {
      const wash = wake.sample(x, z, this.air)
      const strength = clamp((wash.x * wash.x + wash.z * wash.z) / 170)
      if (strength > 0) {
        const phase = 3.2 * x + 2.3 * z - 12 * time
        height += edge * strength * (0.008 * sin(phase) - 0.012)
        if (velocity) velocity.y -= edge * strength * 0.096 * cos(phase)
      }
    }
    if (this.grid.active) {
      height += edge * this.grid.sample(x, z, velocity && this.air.set(0, 0, 0))
      if (velocity) velocity.addScaledVector(this.air, edge)
    }
    return WATER + height
  }

  // Fast path for mesh vertices. A dry vertex lies beneath the land.
  heightAt(x: number, z: number, time: number) {
    const flow = flowAt(x, z, this.flow)
    return flow.depth ? this.displacement(x, z, time, flow) : WATER
  }

  sample(x: number, z: number, time: number, out = waterSample()) {
    const flow = flowAt(x, z, this.flow)
    if (!flow.depth) return null
    out.body = inPond(x, z) ? 'pond' : 'river'
    out.depth = flow.depth
    out.velocity.set(flow.x, 0, flow.z)
    out.height = this.displacement(x, z, time, flow, out.velocity)
    // Include gradients of fetch, depth, wave packets and wash, not only
    // the sinusoidal carrier. The scratch flow can be reused from here on.
    const d = 0.025
    out.normal
      .set(
        this.heightAt(x - d, z, time) - this.heightAt(x + d, z, time),
        2 * d,
        this.heightAt(x, z - d, time) - this.heightAt(x, z + d, time),
      )
      .normalize()
    return out
  }
}
