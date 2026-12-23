import * as T from 'three/webgpu'
import { bedAt, bridgeZ, fade, pond, river, routeLength, routeStart, WATER } from './terrain.ts'
import { flowAt, type Water } from './water.ts'

// All pitches divide the 32 m terrain grid. The same diagonal and *signed*
// depth at each vertex give an exact waterline, even on steep triangles.
// Keep the grid in world space so switching a patch never changes its UVs.
const coarse = 8
const reach = 512
const pitch = 0.5
const cells = 64
const half = (cells * pitch) / 2
const width = cells + 1

function geometry(position: Float32Array, flow: Float32Array, index: number[], inset = false) {
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(position, 3))
  g.setAttribute('stream', new T.BufferAttribute(flow, 4))
  // Negative values mark the distant reaches for clipping. Only the
  // displaced patch carries the evolving 0..1 contact foam.
  g.setAttribute(
    'contactFoam',
    new T.BufferAttribute(new Float32Array(position.length / 3).fill(inset ? 0 : -1), 1),
  )
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function fillCell(index: number[], a: number, b: number) {
  index.push(a, b, a + 1, b, b + 1, a + 1)
}

// Bound each row separately instead of spanning a whole curve with a
// rectangle. The terrain occludes the small dry margin at either side.
function section(start: number, pool: boolean) {
  const step = !pool && start <= bridgeZ && start + reach > bridgeZ ? 2 : coarse
  const end = start + (pool ? 2 * Math.ceil(pond.radius / coarse) * coarse : reach)
  const positions: number[] = [],
    stream: number[] = [],
    triangles: number[] = []
  let last = 0,
    left = 0,
    right = 0
  for (let z = start; z <= end; z += step) {
    const mid = pool ? pond.x : river(z, true)
    const slope = pool ? 0 : (river(z + 2, true) - river(z - 2, true)) / 4
    const span = pool ? pond.radius : 112 * Math.hypot(1, slope) + 40
    const low = Math.floor((mid - span) / step)
    const high = Math.ceil((mid + span) / step)
    const row = positions.length / 3
    for (let i = low; i <= high; i++) {
      const x = i * step
      positions.push(x, WATER, z)
      const depth = WATER - bedAt(x, z)
      const u = depth > 0 && !pool ? flowAt(x, z) : null
      stream.push(u?.x ?? 0, u?.z ?? 0, depth, u?.foam ?? 0)
    }
    for (let i = Math.max(left, low); i < Math.min(right, high); i++) {
      const a = last + i - left,
        b = row + i - low
      if (Math.max(stream[4 * a + 2], stream[4 * a + 6], stream[4 * b + 2], stream[4 * b + 6]) > 0)
        fillCell(triangles, a, b)
    }
    last = row
    left = low
    right = high
  }
  return geometry(new Float32Array(positions), new Float32Array(stream), triangles)
}

export function waterSections() {
  const sections = [section(pond.z - Math.ceil(pond.radius / coarse) * coarse, true)]
  for (let z = routeStart; z < routeStart + routeLength; z += reach) sections.push(section(z, false))
  return sections
}

// Replace a square of the distant mesh at low altitude. A continuous
// envelope (centred on the aircraft, not the snapped grid origin) goes
// flat before reaching any changing edge. All presets run the same patch.
export function contactMesh() {
  const triangles: number[] = []
  for (let j = 0; j < cells; j++) {
    for (let i = 0; i < cells; i++) {
      const k = j * width + i
      fillCell(triangles, k, k + width)
    }
  }
  const size = width * width
  const pos = new Float32Array(size * 3)
  const stream = new Float32Array(size * 4)
  const g = geometry(pos, stream, triangles, true)
  const { position, normal, contactFoam } = g.attributes
  for (const a of [position, normal, contactFoam, g.attributes.stream])
    (a as T.BufferAttribute).setUsage(T.DynamicDrawUsage)
  const center = new T.Vector2(Infinity, Infinity)
  const bounds = new T.Vector3(0, 0, 0)
  let hadFoam = false
  function update(water: Water, time: number, plane: T.Vector3) {
    const { x, y, z } = plane
    const cx = Math.round(x / coarse) * coarse,
      cz = Math.round(z / coarse) * coarse
    if (
      y > WATER + 62 ||
      (Math.abs(x - river(z, true)) > 310 && Math.hypot(x - pond.x, z - pond.z) > pond.radius + 30)
    ) {
      bounds.z = 0
      center.set(Infinity, Infinity)
      return false
    }
    if (cx !== center.x || cz !== center.y) {
      center.set(cx, cz)
      let wet = false
      for (let j = 0, k = 0; j < width; j++) {
        const pz = cz + j * pitch - half
        for (let i = 0; i < width; i++, k++) {
          const px = cx + i * pitch - half
          const depth = WATER - bedAt(px, pz)
          position.setXYZ(k, px, WATER, pz)
          if (depth > 0) wet = true
          const u = depth > 0 ? flowAt(px, pz) : null
          g.attributes.stream.setXYZW(k, u?.x ?? 0, u?.z ?? 0, depth, u?.foam ?? 0)
        }
      }
      g.attributes.stream.needsUpdate = true
      bounds.set(cx, cz, wet ? half : 0)
    }
    if (!bounds.z) return false
    const weight = 1 - fade(28, 62, y - WATER)
    const active = water.grid.active
    for (let k = 0; k < size; k++) {
      const px = pos[k * 3],
        pz = pos[k * 3 + 2]
      const r2 = (px - x) ** 2 + (pz - z) ** 2
      const blend = r2 < 144 && stream[k * 4 + 2] > 0 ? weight * (1 - fade(49, 144, r2)) : 0
      pos[k * 3 + 1] = blend ? WATER + (water.heightAt(px, pz, time) - WATER) * blend : WATER
      if (active || hadFoam) contactFoam.setX(k, active && blend ? blend * water.grid.foamAt(px, pz) : 0)
    }
    if (active || hadFoam) contactFoam.needsUpdate = true
    hadFoam = active
    // Central differences are enough here. Edges have zero displacement.
    for (let k = 0; k < size; k++) {
      const p = 3 * k + 1
      const nx = (pos[p - 3] ?? WATER) - (pos[p + 3] ?? WATER)
      const nz = (pos[p - 3 * width] ?? WATER) - (pos[p + 3 * width] ?? WATER)
      normal.setXYZ(k, nx, 2 * pitch, nz)
    }
    position.needsUpdate = normal.needsUpdate = true
    return true
  }
  return { geometry: g, bounds, update }
}
