import {
  bank,
  bedAt,
  fade,
  layout,
  routeLength,
  routePitch,
  routeStart,
  SPAN,
  WATER,
} from './terrain.ts'

// A five-metre lane is narrower than a single atlas pixel. Store signed
// distance to each of the two road directions on the 32 m grid. Interpolate
// first and take the absolute value afterwards to resolve even narrow lanes.
// The second pair adds a penalty outside each band, avoiding false crossings
// where two unrelated roads with opposite signs would meet.
const columns = 1 + SPAN / routePitch
const rows = 1 + routeLength / routePitch
const unit = 0.5 // half-metres in a signed byte
const reach = 127 * unit
const laneRadius = 2.5
const shoulder = 0.4
let roads: Int8Array | undefined
function roadGrid() {
  if (roads) return roads
  const grid = new Int8Array(4 * columns * rows)
  for (let k = 0; k < grid.length; k += 4) grid[k + 2] = grid[k + 3] = 127
  for (const [a, b] of layout(true).roads) {
    const dx = b.x - a.x,
      dz = b.z - a.z
    // The parcel generator orders segments eastward or southward.
    const east = Math.abs(dx) > Math.abs(dz)
    const start = east ? a.x : a.z
    const length = east ? dx : dz
    const slope = (east ? dz : dx) / length
    const cosine = length / Math.hypot(dx, dz)
    for (let p = Math.ceil(start / routePitch) * routePitch; p < start + length; p += routePitch) {
      const center = (east ? a.z : a.x) + (p - start) * slope
      const radius = reach / cosine
      for (
        let q = Math.ceil((center - radius) / routePitch) * routePitch;
        q <= center + radius;
        q += routePitch
      ) {
        const i = ((east ? p : q) + SPAN / 2) / routePitch
        const j = ((east ? q : p) - routeStart) / routePitch
        if (i < 0 || i >= columns || j < 0 || j >= rows) continue
        const k = 4 * (j * columns + i) + (east ? 0 : 1)
        grid[k] = Math.round((cosine * (q - center)) / unit)
        grid[k + 2] = 0
      }
    }
  }
  roads = grid
  return grid
}

export const laneGrid = { columns, reach, laneRadius, shoulder, roadGrid }

// Height bands in route metres, shared with the playable ground material.
export const uplandBand = [26, 125] as const
export const rockBand = [300, 500] as const
export const snowBand = [800, 880] as const

function laneDistance(x: number, z: number) {
  const u = (x + SPAN / 2) / routePitch,
    v = (z - routeStart) / routePitch
  if (u < 0 || v < 0 || u >= columns - 1 || v >= rows - 1) return Infinity
  const i = Math.floor(u),
    j = Math.floor(v)
  const lower = u + v - i - j <= 1
  const du = lower ? u - i : i + 1 - u
  const dv = lower ? v - j : j + 1 - v
  const step = lower ? 4 : -4
  const k = 4 * (j * columns + i + (lower ? 0 : columns + 1))
  const grid = roadGrid()
  const sample = (a: number) =>
    grid[a] * (1 - du - dv) + grid[a + step] * du + grid[a + columns * step] * dv
  const d = Math.min(Math.abs(sample(k)) + sample(k + 2), Math.abs(sample(k + 1)) + sample(k + 3))
  return d * unit
}

const airfieldEdge = (x: number, dz: number) => Math.max(Math.abs(x) - 139, -1410 - dz, dz - 259)

// Grass uses the same triangles as the material, with 40 cm for blade spread.
export function onLane(x: number, z: number) {
  const dz = z > 10000 ? z - 20000 : z
  if (airfieldEdge(x, dz) < 0) return false
  return laneDistance(x, z) <= laneRadius + shoulder && bank(x, z, true) > 40
}

// The bridge approaches are wider than the farm lanes. The 11 m carriageway
// has graded shoulders extending to the edge of the 16 m painted footprint.
function approachCover(x: number, z: number) {
  let distance = Infinity
  for (const [a, b] of layout(true).approaches) {
    if (z < Math.min(a.z, b.z) - 8 || z > Math.max(a.z, b.z) + 8) continue
    const dx = b.x - a.x,
      dz = b.z - a.z
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)))
    distance = Math.min(distance, Math.hypot(x - a.x - t * dx, z - a.z - t * dz))
  }
  return 1 - fade(5.5, 8, distance)
}

// Maximum departure from the terrain triangles in metres, after smoothing
// over a tire footprint. The waves below have a combined amplitude of one.
export const relief = {
  runway: 0.0004,
  road: 0.009,
  grass: 0.021,
  sand: 0.028,
  snow: 0.031,
  shore: 0.035,
  field: 0.074,
  rough: 0.115,
  rock: 0.135,
} as const
export const maxRelief = Math.max(...Object.values(relief))
const mix = (a: number, b: number, t: number) => a * (1 - t) + b * t

// Blend amplitudes in metres across material edges. An abrupt switch in the
// height of a bump would create a fictitious step when a tire crosses it.
export function groundRoughnessAt(x: number, z: number, height = bedAt(x, z)) {
  const dz = z > 10000 ? z - 20000 : z
  const edge = airfieldEdge(x, dz)
  if (edge <= 0) {
    // Both paved margins and the apron share the runway finish. Only the
    // striped inner lawn is mown short. Avoid building the road grid here.
    const strip = Math.max(Math.abs(x) - 19, Math.abs(dz + 550) - 550)
    const apron = Math.max(Math.abs(x - 49) - 30, Math.abs(dz + 345) - 136.5)
    const lawn = Math.max(Math.abs(x) - 96, -1380 - dz, dz - 230)
    const grass = mix(relief.grass, relief.field, fade(-2, 2, lawn))
    return mix(relief.runway, grass, fade(0, 2, Math.min(strip, apron)))
  }

  // The low sandy margin gives way to the gravel shelf above the water.
  const shelf = mix(relief.sand, relief.shore, fade(0.35, 0.85, height - WATER))
  if (height <= WATER + 1.1) return shelf
  const upland = mix(relief.rough, relief.rock, fade(...rockBand, height))
  const summit = mix(upland, relief.snow, fade(...snowBand, height))
  const land = mix(relief.field, summit, fade(...uplandBand, height))
  const d = laneDistance(x, z)
  const lane =
    d < laneRadius + shoulder
      ? (1 - fade(laneRadius - shoulder, laneRadius + shoulder, d)) * fade(36, 44, bank(x, z, true))
      : 0
  const road = Math.max(lane * fade(0, 2, edge), approachCover(x, z))
  return mix(shelf, mix(land, relief.road, road), fade(1.1, 2.8, height - WATER))
}

// The tire rides four overlapping undulations spaced roughly 45° apart.
// Different wavelengths with similar peak slopes give each wheel a distinct
// track without a privileged heading. Use the bed for gradients and impact
// speeds. Only the contact depth includes the thin runway overlay.
export function wheelHeightAt(x: number, z: number, base = bedAt(x, z)) {
  const bump =
    0.33 * Math.sin(2.91 * x + 0.51 * z) +
    0.28 * Math.sin(2.02 * x + 2.87 * z) +
    0.22 * Math.sin(4.38 * z - 0.77 * x) +
    0.17 * Math.sin(3.31 * z - 4.72 * x)
  return base + groundRoughnessAt(x, z, base) * bump
}
