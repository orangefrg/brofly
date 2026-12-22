// Meters, +Y up, -Z toward Pine Bend. The collision surface and visible route
// share a fixed triangulation, independent of the renderer and quality preset.
export const WATER = -4.25
// A closed basin east of the final approach, clear of farms and roads.
// The radius bounds the wetted triangles, including the irregular rim.
export const pond = { x: 480, z: 3488, radius: 150 } as const
export const TILE = 1024
export const SPAN = 12 * TILE
export const routeStart = -6144
export const routeLength = 32768
export const routePitch = 32
export const strips = [0, 20000] as const
export type Point = { x: number; z: number }
export type Tree = Point & { size: number; pine: boolean }
export type Barn = Point & { yaw: number; width: number; depth: number; height: number }
export type Building = Barn & { bottom: number; eaves: number }
export type House = Building & { setback: number }
export type Boulder = Point & { y: number; radius: number }
export type Roadside = Point & { yaw: number } & (
    { kind: 'tractor' | 'lamp'; y: number } | { kind: 'fence'; posts: number[] }
  )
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
// Each bridge approach bends to meet the nearest farm lane. Keep those
// short connectors in the layout so wheels follow the painted road.
function bridgeRoads(roads: [Point, Point][]) {
  const segments: [Point, Point][] = []
  for (const sign of [-1, 1]) {
    const a = crossing(sign * 160),
      b = crossing(sign * 1090)
    let end = b,
      distance = Infinity
    for (const [p] of roads) {
      const d = hypot(b.x - p.x, b.z - p.z)
      if (d < distance) {
        distance = d
        end = p
      }
    }
    segments.push([a, b], [b, end])
  }
  return segments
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
  const elevation =
    WATER -
    6 +
    fade(-17, 17, d) * 8 +
    fade(-7, 88, d) * (-WATER - 2 + center * valley) +
    hill * fade(0, 1100, d)
  if (!playable || abs(x - pond.x) > 192 || abs(z - pond.z) > 192) return elevation
  const u = (x - pond.x) * 1.16,
    v = z - pond.z
  const r = hypot(u + 9 * sin(v / 34), v) + 6 * cos((u - v) / 28)
  const basin = WATER - 3.2 + 5.4 * fade(62, 132, r)
  return basin + (elevation - basin) * fade(130, 180, r)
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
export function bedAt(x: number, z: number) {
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
  return Math.max(WATER, bedAt(x, z))
}
export function runway(x: number, z: number) {
  if (Math.abs(x) > 17) return null
  if (z <= 0 && z >= -1100) return 'Pine Bend'
  if (z <= 20000 && z >= 18900) return 'Mill Field'
  return null
}
export const groundAt = (x: number, z: number) => (runway(x, z) ? 0.055 : terrainAt(x, z))
// The wheels can only compress on pavement or solid terrain. Navigation,
// camera clearance and ground effect use the mean free surface above.
export const solidAt = (x: number, z: number) => (runway(x, z) ? 0.055 : bedAt(x, z))

export function isWater(x: number, z: number) {
  return bedAt(x, z) < WATER
}

// Locate the wet/dry crossing on the same triangles as the gear probes.
// A steep bend can put it several metres from the analytic river bank.
export function shoreline(z: number, side: number) {
  const mid = river(z, true)
  let lo = 0,
    hi = 300
  for (let i = 0; i < 13; i++) {
    const d = (lo + hi) / 2
    if (isWater(mid + side * d, z)) lo = d
    else hi = d
  }
  return mid + side * hi
}

// Solid outcrops are sparse and persist independently of the graphics tier.
// Small pebbles and flexible reeds are just ground cover.
function shoreRocks() {
  const random = rng(871)
  const outcrops: Boulder[] = []
  for (const side of [-1, 1]) {
    for (let z = routeStart + 12; z < routeStart + routeLength - 12; z += 30 + 135 * random()) {
      const n = 2 + Math.floor(random() * 6)
      for (let i = 0; i < n; i++) {
        const p = z + random() * 14 - 7
        const x = shoreline(p, side) + side * (0.45 + random() * 6)
        if (Math.abs(x) < 190 && fieldDistance(p) < 2160) continue
        const y = terrainAt(x, p)
        if (y <= WATER || y > WATER + 2.5) continue
        const radius = 0.55 + random() ** 2 * 1.6
        outcrops.push({ x, y: y - radius * 0.13, z: p, radius })
      }
    }
  }
  return outcrops
}

// Local X follows the lane. Local +Z points from the house to the road.
export function offset(p: Point & { yaw: number }, x: number, z: number) {
  return { x: p.x + x * cos(p.yaw) + z * sin(p.yaw), z: p.z - x * sin(p.yaw) + z * cos(p.yaw) }
}
function building(lot: Barn, playable = true): Building {
  if (!playable) return { ...lot, bottom: 0, eaves: lot.height }
  const y = terrainAt(lot.x, lot.z)
  let low = y,
    high = y
  // Some of the older farm plots straddle a steep triangle edge. Extend
  // their foundations below the downhill wall without burying the eaves.
  for (let i = -2; i <= 2; i++) {
    for (let j = -2; j <= 2; j++) {
      const p = offset(lot, (i * lot.width) / 4, (j * lot.depth) / 4)
      const ground = terrainAt(p.x, p.z)
      low = Math.min(low, ground)
      high = Math.max(high, ground)
    }
  }
  return { ...lot, bottom: low - 0.65, eaves: Math.max(high + 0.65, y + lot.height) }
}
export const ridge = (b: Building) => b.eaves + b.depth * 0.26 + 0.23

// The layout is independent of canvas painting, so collision queries can run
// before the scene loads. Its generator always consumes the same random stream.
type Field = { a: Point; b: Point; c: Point; d: Point; color: number; rows: boolean }
function buildLayout(playable: boolean) {
  const rand = rng(1089),
    fields: Field[] = []
  const start = playable ? routeStart : -5100
  const end = playable ? routeStart + routeLength : 7168
  const trees: Tree[] = [],
    farms: Building[] = []
  const roads: [Point, Point][] = []
  const lanes: [Point, Point][] = []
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
        const before = farms.length
        for (let k = 0; k < 5; k++) {
          const p = lerp(a, b, 0.2 + k * 0.13)
          const x = p.x + sin(yaw) * (23 + (k % 2) * 38),
            z = p.z + cos(yaw) * (23 + (k % 2) * 38)
          if (abs(x) < 191 || bank(x, z, playable) < 105 || inRoad(x, z)) continue
          const width = 13 + rand() * 11,
            height = 5 + rand() * 4,
            depth = 10 + rand() * 5
          farms.push(building({ x, z, yaw, width, height, depth }, playable))
        }
        if (farms.length > before) lanes.push([a, b])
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
  return {
    trees,
    farms,
    fields,
    roads,
    approaches: bridgeRoads(roads),
    shadows,
    lanes,
    houses: [] as House[],
    roadside: [] as Roadside[],
    boulders: playable ? shoreRocks() : [],
  }
}

type Layout = ReturnType<typeof buildLayout>
type Obstacle = Tree | Building | Roadside | Boulder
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

// Place the new row on the opposite verge to the original farm complex.
// Reject obstructed lots without moving existing trees, roads or buildings.
const margin = { fence: 3.9, tractor: 2.6, lamp: 1.8 }
function clearance(o: Obstacle) {
  if ('size' in o) return o.size * 0.28
  if ('width' in o) return hypot(o.width, o.depth) / 2 + 0.75
  if ('radius' in o) return o.radius
  return margin[o.kind]
}
function room(p: Point, radius: number) {
  if (abs(p.x) < 185 + radius || bank(p.x, p.z, true) < 90 + radius || inRoad(p.x, p.z)) return false
  const k = key(p.x, p.z)
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const cell = obstacles.get(k + i + j * 256)
      if (!cell) continue
      for (const o of cell) {
        if (abs(p.x - o.x) > 30 || abs(p.z - o.z) > 30) continue
        if (hypot(p.x - o.x, p.z - o.z) < clearance(o) + radius) return false
      }
    }
  return true
}

function populate({ lanes, houses, roadside }: Layout) {
  const random = rng(4749)
  function add(o: Roadside) {
    roadside.push(o)
    insert(o)
  }
  function homestead(road: Point & { yaw: number }) {
    const { yaw } = road
    const setback = 16 + random() * 8
    const lot = offset(road, 0, -setback)
    if (!room(lot, 9)) return
    const width = 10 + 4 * random(),
      depth = 7 + 3 * random(),
      height = random() < 0.48 ? 3.7 : 6.1
    const house = { ...building({ ...lot, yaw, width, depth, height }), setback }
    if (house.eaves - house.bottom - height >= 2.1) return
    // Old hedgerows occasionally cross the lane. Keep a path to the door.
    for (let z = 0; z < setback - depth / 2; z += 2) {
      if (!room(offset(road, 0, -z), 1.8)) return
    }
    houses.push(house)
    insert(house)
    // Two runs leave an opening for the path from the front door.
    for (const side of [-1, 1]) {
      const fence = { ...offset(road, side * 6.75, -8), yaw }
      if (!room(fence, margin.fence)) continue
      const posts = [-3.75, -1.25, 1.25, 3.75].map((x) => {
        const p = offset(fence, x, 0)
        return terrainAt(p.x, p.z)
      })
      add({ ...fence, kind: 'fence', posts })
    }
  }
  function park(road: Point & { yaw: number }) {
    const tractor = { ...offset(road, 0, 9), yaw: road.yaw }
    if (!room(tractor, margin.tractor)) return
    const y = terrainAt(tractor.x, tractor.z)
    // Park only on level shoulders. Sink the tyre contact patches slightly.
    for (const x of [-2, 2]) {
      for (const z of [-1, 1]) {
        const p = offset(tractor, x, z)
        if (abs(terrainAt(p.x, p.z) - y) >= 0.09) return
      }
    }
    add({ ...tractor, kind: 'tractor', y })
  }
  for (const [a, b] of lanes) {
    const yaw = -Math.atan2(b.z - a.z, b.x - a.x)
    const length = hypot(b.z - a.z, b.x - a.x)
    const count = Math.floor(length / 32)
    for (let i = 1; i < count; i++) {
      const road = { ...lerp(a, b, i / count), yaw }
      homestead(road)
      if (i % 2) {
        const lamp = offset(road, -12, -4.7)
        if (room(lamp, margin.lamp)) add({ ...lamp, yaw, kind: 'lamp', y: terrainAt(lamp.x, lamp.z) })
      } else park(road)
    }
  }
}
export function layout(playable: boolean) {
  if (!playable) return buildLayout(false)
  if (!route) {
    route = buildLayout(true)
    route.trees.forEach(insert)
    route.farms.forEach(insert)
    route.boulders.forEach(insert)
    populate(route)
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

function roadsideTop(o: Roadside, x: number, z: number) {
  const a = abs(x),
    b = abs(z)
  if (o.kind === 'fence') {
    if (a > 3.83 || b > 0.08) return -Infinity
    const t = Math.max(0, Math.min(3, (x + 3.75) / 2.5)),
      post = Math.round(t)
    if (abs(t - post) <= 0.032) return o.posts[post] + 1.24
    if (b > 0.045) return -Infinity
    const i = Math.floor(t)
    const rise = o.posts[i + 1] - o.posts[i]
    return o.posts[i] + rise * (t - i) + 1 + 0.06 * hypot(1, rise / 2.5)
  }
  if (o.kind === 'lamp') {
    if (a <= 0.12 && b <= 0.12) return o.y + 5.6
    if (a <= 0.07 && z > 0 && z < 1.45) return o.y + 5.6
    if (a <= 0.21 && abs(z - 1.45) <= 0.38) return o.y + 5.6
    return -Infinity
  }
  if (abs(x + 0.84) <= 0.87 && b <= 0.92) return o.y + 2.88
  if (abs(x - 0.97) <= 1.16 && b <= 0.68) return o.y + 1.55
  if (b >= 0.59 && b <= 1.17) {
    const rear = x < 0,
      radius = rear ? 0.88 : 0.61
    const dx = x - (rear ? -1.22 : 1.36)
    if (abs(dx) <= radius) return o.y - 0.09 + radius + Math.sqrt(radius * radius - dx * dx)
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
        } else if ('radius' in o) {
          const d2 = dx * dx + dz * dz
          if (d2 < o.radius * o.radius)
            top = Math.max(top, o.y + 0.63 * Math.sqrt(o.radius * o.radius - d2))
        } else {
          const a = dx * cos(o.yaw) - dz * sin(o.yaw)
          const b = dx * sin(o.yaw) + dz * cos(o.yaw)
          if ('kind' in o) {
            top = Math.max(top, roadsideTop(o, a, b))
          } else if (abs(a) <= o.width / 2 + 0.5 && abs(b) <= o.depth / 2 + 0.5) {
            const chimney = abs(a - o.width * 0.29) <= 0.4 && abs(b) <= 0.4
            top = Math.max(top, ridge(o) + (chimney ? 1.25 : -0.52 * abs(b)))
          }
        }
      }
    }
  return top
}
