// Meters, +Y up, -Z toward Pine Bend. The collision surface and visible route
// share a fixed triangulation, independent of the renderer and quality preset.
export const WATER = -4.25
export const TILE = 1024
export const SPAN = 12 * TILE
export const routeStart = -6144
export const routeLength = 32768
export const routePitch = 32
export const strips = [0, 20000] as const
export type Point = { x: number; z: number }
export type Tree = Point & { size: number; pine: boolean }
export type Barn = Point & { yaw: number; width: number; depth: number; height: number }
const { sin, cos, abs, hypot } = Math

export function rng(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}
export function fade(a: number, b: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
export function lerp(a: Point, b: Point, t: number) {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t }
}

export function river(z: number, playable = false) {
  const v = z - 1010
  const lower = -820 * Math.tanh(v / 425) + 200 * sin(v * 0.0035) + 120 * sin(v * 0.0011) - 0.13 * v
  if (!playable || z < 3200) return lower
  // The upper reach skirts the ridge through the western valley and crosses
  // the route again between the pass and the departure airfield.
  const upper =
    1240 * Math.tanh((z - 14900) / 1740) +
    321 * sin(z * 0.00184) +
    127 * sin(z * 0.0037) -
    510 * fade(0, 1, 1 - abs(z - 9950) / 2800)
  return lower + (upper - lower) * fade(3200, 5900, z)
}
export const bridgeZ = 1430,
  bridgeX = river(bridgeZ),
  angle = Math.PI / 6
export function crossing(t: number) {
  return { x: bridgeX + t * cos(angle), z: bridgeZ + t * sin(angle) }
}
function inRoad(x: number, z: number) {
  return abs((z - bridgeZ) * cos(angle) - (x - bridgeX) * sin(angle)) < 20 && abs(x - bridgeX) < 950
}
export function bank(x: number, z: number, playable = false) {
  const slope = (river(z + 2, playable) - river(z - 2, playable)) / 4
  return (
    abs(x - river(z, playable)) / Math.sqrt(1 + slope * slope) -
    86 -
    17 * sin(z * 0.006) -
    5 * cos(z * 0.037)
  )
}
function fieldDistance(z: number) {
  return Math.min(abs(z + 550), abs(z - 19450))
}
export function ground(x: number, z: number, playable = false) {
  const along = Math.max(-z - 1450, z - (playable ? 20700 : 3050), 0)
  const foothills = fade(1100, 5250, hypot(x, along * 1.3))
  const folds = sin(0.004 * x + 0.003 * z) * 0.45 + cos(0.0061 * z - 0.002 * x) * 0.32
  const ripples = sin(x * 0.018 + z * 0.004) * cos(z * 0.016) + 0.33 * sin(0.05 * x - 0.031 * z)
  const roughness = 0.83 + folds * 0.38 + sin(x * 0.0012 + sin(z * 0.0016)) * 0.28 + ripples * 0.055
  const pass = playable ? 94 * fade(0, 1, 1 - abs(z - 10000 - 328 * sin(x * 0.0018)) / 2450) : 0
  const hill = 690 * foothills * roughness + pass
  const valley = Math.max(0, 10 + folds * 10 + ripples * 1.9 + sin(z * 0.006 + x * 0.0036) * 4)
  const center = playable
    ? fade(0, 610, Math.max(abs(x) - 186, fieldDistance(z) - 1240))
    : fade(0, 520, Math.max(abs(x) - 132, z - 275, -z - 1410))
  const d = bank(x, z, playable)
  return (
    WATER -
    6 +
    fade(-17, 17, d) * 8 +
    fade(-7, 88, d) * (-WATER - 2 + center * valley) +
    hill * fade(0, 1100, d)
  )
}

// Cache only queried vertices. Physics can run alone without constructing the
// region, and renderer initialization fills the rest once for the whole trip.
const columns = SPAN / routePitch + 1
let heights: Float32Array | undefined
export function routeVertex(x: number, z: number) {
  const i = (x + SPAN / 2) / routePitch,
    j = (z - routeStart) / routePitch
  if (i < 0 || i >= columns || j < 0 || j > routeLength / routePitch) return ground(x, z, true)
  heights ??= new Float32Array(columns * (routeLength / routePitch + 1)).fill(NaN)
  const key = j * columns + i
  if (Number.isNaN(heights[key])) heights[key] = ground(x, z, true)
  return heights[key]
}
function surface(x: number, z: number) {
  const a = Math.floor(x / routePitch) * routePitch
  const b = Math.floor(z / routePitch) * routePitch
  const u = (x - a) / routePitch,
    v = (z - b) / routePitch
  // PlaneGeometry splits the cell along the (0,1) to (1,0) diagonal.
  const left = routeVertex(a, b + routePitch),
    right = routeVertex(a + routePitch, b)
  if (u + v <= 1) return routeVertex(a, b) * (1 - u - v) + left * v + right * u
  return routeVertex(a + routePitch, b + routePitch) * (u + v - 1) + left * (1 - u) + right * (1 - v)
}

export function terrainAt(x: number, z: number) {
  return Math.max(WATER, surface(x, z))
}
export function runway(x: number, z: number) {
  if (Math.abs(x) > 17) return null
  if (z <= 0 && z >= -1100) return 'Pine Bend'
  if (z <= 20000 && z >= 18900) return 'Mill Field'
  return null
}
export const groundAt = (x: number, z: number) => (runway(x, z) ? 0.055 : terrainAt(x, z))

export function isWater(x: number, z: number) {
  return surface(x, z) < WATER
}

// The layout is independent of canvas painting, so collision queries can run
// before the scene loads. Its generator always consumes the same random stream.
type Field = { a: Point; b: Point; c: Point; d: Point; color: number; rows: boolean }
function buildLayout(playable: boolean) {
  const rand = rng(1089),
    fields: Field[] = []
  const start = playable ? routeStart : -5100
  const end = playable ? routeStart + routeLength : 7168
  const trees: Tree[] = [],
    farms: Barn[] = []
  const roads: [Point, Point][] = []
  function grid(i: number, j: number) {
    return {
      x: i * 212 + 154 * sin(j * 0.58) + 72 * cos(i * 0.93 + j * 0.22) + 33 * sin(j * 2.1 + i * 0.17),
      z: j * 265 + 147 * sin(i * 0.31) + 89 * sin(j * 0.94) + 28 * cos(i * 0.94 + j * 0.39),
    }
  }
  function plant(x: number, z: number, size: number, pine: boolean) {
    if (
      (playable
        ? abs(x) < 185 && fieldDistance(z) < 2150
        : (abs(x) < 155 && z > -1450 && z < 305) || (abs(x) < 75 && z >= 305 && z < 650)) ||
      bank(x, z, playable) < 21 ||
      inRoad(x, z) ||
      abs(x) > 4200 ||
      z > (playable ? 24700 : 5450) ||
      z < (playable ? -4700 : -3900)
    )
      return
    trees.push({ x, z, size, pine })
  }
  function hedge(a: Point, b: Point) {
    const n = Math.floor(hypot(a.x - b.x, a.z - b.z) / 10)
    const pine = rand() > 0.75
    for (let k = 0; k < n; k++) {
      if (rand() < 0.23) continue
      const t = lerp(a, b, k / n)
      plant(t.x + rand() * 9, t.z + rand() * 9, 5 + rand() * 10, pine)
    }
  }
  function orchard(a: Point, b: Point, c: Point, d: Point) {
    const pine = rand() > 0.4
    for (let k = 0; k < 65; k++) {
      const t = rand()
      const p = lerp(lerp(a, b, t), lerp(c, d, t), rand())
      plant(p.x, p.z, 10 + rand() * 13, pine)
    }
  }

  function field(a: Point, b: Point, c: Point, d: Point) {
    fields.push({ a, b, c, d, color: Math.floor(rand() * 14), rows: rand() > 0.58 })
  }
  for (let i = -31; i < 31; i++)
    for (let j = playable ? -25 : -21; j <= (playable ? 102 : 28); j++) {
      const a = grid(i, j),
        b = grid(i + 1, j),
        c = grid(i, j + 1),
        d = grid(i + 1, j + 1)
      const split = 0.25 + rand() * 0.48
      if (rand() < 0.38) {
        field(a, b, c, d)
      } else if (rand() < 0.45) {
        const l = lerp(a, b, split),
          m = lerp(c, d, split)
        field(a, l, c, m)
        field(l, b, m, d)
      } else {
        const l = lerp(a, c, split),
          m = lerp(b, d, split)
        field(a, b, l, m)
        field(l, m, c, d)
      }
      const roadX = j % 3 === 0,
        roadZ = i % 4 === 0
      if (roadX) roads.push([a, b])
      if (roadZ) roads.push([a, c])
      if (abs(a.x) > 3900 || a.z < (playable ? -4700 : -3650) || a.z > (playable ? 24700 : 5000))
        continue
      if (rand() < 0.21) hedge(a, b)
      if (rand() < 0.16) hedge(a, c)
      if (rand() < 0.085) orchard(a, b, c, d)
      // Set the farm's ridge lines parallel to the adjacent lane.
      if (
        roadX &&
        rand() < 0.21 &&
        abs(a.x) < 2000 &&
        a.z > (playable ? -4100 : -2500) &&
        a.z < (playable ? 23900 : 3900)
      ) {
        const yaw = -Math.atan2(b.z - a.z, b.x - a.x)
        for (let k = 0; k < 5; k++) {
          const p = lerp(a, b, 0.2 + k * 0.13)
          const x = p.x + sin(yaw) * (23 + (k % 2) * 38),
            z = p.z + cos(yaw) * (23 + (k % 2) * 38)
          if (abs(x) < 191 || bank(x, z, playable) < 105 || inRoad(x, z)) continue
          farms.push({
            x,
            z,
            yaw,
            width: 13 + rand() * 11,
            height: 5 + rand() * 4,
            depth: 10 + rand() * 5,
          })
        }
      }
    }

  for (const r of [-1, 1]) {
    for (let z = start; z < end; z += 8) {
      const width = Math.sqrt(1 + ((river(z + 2, playable) - river(z - 2, playable)) / 4) ** 2)
      const x = river(z, playable) + r * (110 + 17 * sin(z * 0.006)) * width
      for (let k = 0; k < 3; k++) {
        const tx = x + r * (22 + rand() * rand() * 80)
        plant(tx, z + rand() * 14, 7 + rand() * 13, rand() > 0.8)
      }
    }
  }
  const shadows = Array.from({ length: playable ? 452 : 170 }, () => ({
    x: rand() * SPAN - 6144,
    z: rand() * (playable ? routeLength : SPAN) + (playable ? routeStart : -5120),
    radius: rand() * 600 + 200,
  }))
  return { trees, farms, fields, roads, shadows }
}

type Layout = ReturnType<typeof buildLayout>
type Obstacle = Tree | Barn
const cellSize = 96
const key = (x: number, z: number) => Math.floor(x / cellSize) + Math.floor(z / cellSize) * 256
let route: Layout | undefined
const obstacles = new Map<number, Obstacle[]>()
function insert(o: Obstacle) {
  const k = key(o.x, o.z)
  let cell = obstacles.get(k)
  if (!cell) obstacles.set(k, (cell = []))
  cell.push(o)
}
export function layout(playable: boolean) {
  if (!playable) return buildLayout(false)
  if (!route) {
    route = buildLayout(true)
    route.trees.forEach(insert)
    route.farms.forEach(insert)
  }
  return route
}

function structures(x: number, z: number) {
  // Keep footprints in step with airport.ts for both runway offsets.
  for (const threshold of strips) {
    const dz = z - threshold
    if (
      abs(x - 62) <= 16.5 &&
      abs(dz + 348) < 113 &&
      abs(dz + 252 - 48 * Math.round((dz + 252) / 48)) <= 16.5
    )
      return 11.35 - abs(x - 62) * 0.138
    if (abs(x - 42) < 4.5 && abs(dz + 191) < 4.5) return 14.75
    if (abs(x + 34) < 0.4 && abs(dz + 61) < 0.4) return 6.5
  }
  const u = abs((x - bridgeX) * cos(angle) + (z - bridgeZ) * sin(angle))
  const v = abs((z - bridgeZ) * cos(angle) - (x - bridgeX) * sin(angle))
  if (u <= 195 && v <= 6.6) {
    return u <= 84 ? 12 + 24 * (1 - (u / 84) ** 2) : 12.3
  }
  return -Infinity
}

/** Return the height MSL of the highest collision proxy or -Infinity. */
export function obstacleAt(x: number, z: number) {
  let top = structures(x, z)
  // Runways and clearways have no natural obstacles.
  if (abs(x) < 170 && fieldDistance(z) < 2125) return top
  if (!route) layout(true)
  const k = key(x, z)
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cell = obstacles.get(k + i + j * 256)
      if (!cell) continue
      for (const o of cell) {
        const dx = x - o.x,
          dz = z - o.z
        if (abs(dx) > 18 || abs(dz) > 18) continue
        if ('size' in o) {
          const r = o.size * (o.pine ? 0.19 : 0.253)
          const d2 = dx * dx + dz * dz
          if (d2 < r * r)
            top = Math.max(top, terrainAt(o.x, o.z) - 0.8 + o.size * (0.965 - (0.21 * d2) / (r * r)))
        } else {
          const a = abs(dx * cos(o.yaw) - dz * sin(o.yaw))
          const b = abs(dx * sin(o.yaw) + dz * cos(o.yaw))
          if (a < o.width / 2 + 0.5 && b < o.depth / 2 + 0.5) {
            top = Math.max(top, terrainAt(o.x, o.z) + o.height + 0.26 * o.depth + 0.23 - 0.52 * b)
          }
        }
      }
    }
  return top
}
