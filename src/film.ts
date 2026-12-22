import { clamp } from './flight.ts'
import type { FlightSim } from './simulation.ts'
import { bedAt, fade, isWater, strips } from './terrain.ts'
import type { Weather } from './weather.ts'

const land = ['grass', 'soil', 'rock'] as const
type Land = (typeof land)[number]
type Surface = 'pavement' | Land

// A virtual crown drains the level collision surface to gutters 18 m from
// the centreline. The apron falls back toward the east gutter. Inlets every
// 48 m reverse the along-gutter grade. Each strip has its own low spots.
// The airport shader evaluates the same profile in world coordinates.
export function pavementAt(x: number, z: number) {
  const side = Math.abs(x)
  const apron = x > 18
  const gutter = 1 - fade(0.35, 2, Math.abs(side - 18))
  const along = Math.sin((z * Math.PI) / 24)
  const fall = clamp(x * 1.8, -1, 1) * (apron ? -1 : 1)
  const rough =
    0.48 * Math.sin(x * 0.74 + z * 0.31) +
    0.35 * Math.sin(x * 1.53 - z * 0.54) +
    0.17 * Math.sin(x * 0.27 + z * 1.3)
  const hollow =
    rough +
    0.4 * Math.sin(x * 0.31 - z * 0.18) +
    0.16 * Math.sin(3 * x + 2.6 * z) * Math.sin(1.37 * x - 4.53 * z) +
    0.07 * Math.sin(9 * x - 13.67 * z)
  return {
    sheet: 0.96 - 0.08 * fade(5, 17, side) + 0.14 * rough + 0.4 * gutter,
    // Height of this patch above a local depression floor in millimetres.
    // The gutter itself stays open even when adjacent pools are full.
    lip: 2 * Math.max(gutter, clamp(1.36 - 1.1 * hollow)),
    x: fall * (1 - gutter) * (0.76 - 0.16 * rough),
    z: -gutter * clamp(4 * along, -1, 1),
  }
}

// One input for both airfields: precipitation is uniform at ground level.
// Interpolate between the level and 25% grade responses. Ground materials
// differ in infiltration and surface drainage rates (per simulation second).
const rates = {
  grass: { infiltration: 0.045, flat: 0.01, steep: 0.045 },
  soil: { infiltration: 0.024, flat: 0.021, steep: 0.086 },
  rock: { infiltration: 0, flat: 0.085, steep: 0.24 },
}
function slopeAt(x: number, z: number) {
  return {
    x: bedAt(x - 0.5, z) - bedAt(x + 0.5, z),
    z: bedAt(x, z - 0.5) - bedAt(x, z + 0.5),
  }
}
function surfaceAt(x: number, z: number): Surface {
  for (const t of strips) {
    if (Math.abs(x) <= 19 && z <= t && z >= t - 1100) return 'pavement'
    if (x > 19 && x <= 79 && z <= t - 208.5 && z >= t - 481.5) return 'pavement'
  }
  return 'grass'
}

export class GroundFilm {
  // Reproduce the old instantaneous water and wet-grip curves in test runs.
  uniform = false
  private weather!: Weather
  private started = false
  private readonly strip = { base: 0, sheet: 0, level: 0, speed: 0 }
  private readonly depths = { grass: [0, 0], soil: [0, 0], rock: [0, 0] }

  reset(sim: FlightSim) {
    this.weather = sim.weather
    this.started = false
  }

  // The parked preview follows menu edits. Once flying only solver ticks
  // can wet or dry the surface, including time accelerated by the pilot.
  get pavement() {
    if (this.started && !this.uniform) return this.strip
    return { base: this.weather.waterMm, sheet: 0, level: 0, speed: 0 }
  }

  step(sim: FlightSim, dt: number) {
    if (dt <= 0) return
    const target = sim.weather.waterMm
    const p = this.strip
    if (!this.started || this.uniform) {
      p.base = target
      p.sheet = p.level = p.speed = 0
      for (const type of land) {
        const r = rates[type]
        this.depths[type][0] = (target * 0.025) / (r.infiltration + r.flat)
        this.depths[type][1] = (target * 0.025) / (r.infiltration + r.steep)
      }
      this.started = true
      if (this.uniform) return
    }

    // A thin mobile sheet replaces the initial steady depth over several
    // seconds. Water below a depression's rim drains much more slowly.
    const humidity = sim.weather.environment.humidity
    const drying = target ? 0 : 0.003 + (1 - humidity) * (0.024 + 0.001 * sim.wind.length())
    const sheet = Math.max(0, p.base + p.sheet + dt * ((target - p.base - p.sheet) / 8 - drying))
    p.base = Math.min(sheet, p.base * Math.max(0, 1 - dt / 8))
    p.sheet = sheet - p.base
    p.level = Math.max(0, p.level + dt * ((target * 0.5 - p.level) / (target ? 12 : 65) - drying))
    p.speed = 0.45 * Math.sqrt(p.sheet / 4)

    for (const type of land) {
      const d = this.depths[type]
      const r = rates[type]
      const input = 0.025 * target - drying
      d[0] = Math.max(0, d[0] + dt * (input - (r.infiltration + r.flat) * d[0]))
      d[1] = Math.max(0, d[1] + dt * (input - (r.infiltration + r.steep) * d[1]))
    }
  }

  landDepth(type: Land, slope: number) {
    if (this.uniform) return this.weather.waterMm
    const t = clamp(4 * slope)
    if (!this.started) {
      const r = rates[type]
      return (
        this.weather.waterMm *
        0.025 *
        ((1 - t) / (r.infiltration + r.flat) + t / (r.infiltration + r.steep))
      )
    }
    const [flat, steep] = this.depths[type]
    return flat + t * (steep - flat)
  }

  // Vertical film thickness (mm). Open water never supplies a ground film.
  depthAt(x: number, z: number, type: Surface = surfaceAt(x, z)) {
    if (isWater(x, z)) return 0
    if (type === 'pavement') {
      const p = this.pavement
      if (!p.sheet && !p.level) return p.base
      const patch = pavementAt(x, z)
      return p.base + p.sheet * patch.sheet + Math.max(0, p.level - patch.lip)
    }
    const slope = slopeAt(x, z)
    return this.landDepth(type, Math.hypot(slope.x, slope.z))
  }

  // Horizontal surface velocity (m/s). Pools stay still as their edges
  // retreat. Only the mobile sheet follows crossfall, gutters or hillsides.
  runoffAt(x: number, z: number, type: Surface = surfaceAt(x, z)) {
    if (isWater(x, z)) return { x: 0, z: 0 }
    if (type === 'pavement') {
      const p = this.pavement
      const patch = pavementAt(x, z)
      if (!p.speed || p.level > patch.lip) return { x: 0, z: 0 }
      return { x: p.speed * patch.x, z: p.speed * patch.z }
    }
    const grade = slopeAt(x, z)
    const slope = Math.hypot(grade.x, grade.z)
    const speed = 0.35 * clamp(slope * 4) * clamp(this.landDepth(type, slope))
    if (!speed) return { x: 0, z: 0 }
    return { x: (grade.x * speed) / slope, z: (grade.z * speed) / slope }
  }
}
