import * as T from 'three/webgpu'
import { TILE } from './terrain.ts'

// Store a root and a height (16 bytes) instead of a transform per instance.
// Tile membership, variation and growth direction never depend on draw order.
const width = TILE / 4
type Stand = { x: number; z: number; roots: Float32Array }

type Add = (x: number, y: number, z: number, size: number) => void
export function instanceTiles(plant: (add: Add) => void) {
  const groups = new Map<number, number[]>()
  plant((x, y, z, size) => {
    const key = Math.floor(x / width) + 256 * Math.floor(z / width)
    let group = groups.get(key)
    if (!group) groups.set(key, (group = []))
    group.push(x, y, z, size)
  })
  const center = (v: number) => (Math.floor(v / width) + 0.5) * width
  return Array.from(groups.values(), (g) => ({
    x: center(g[0]),
    z: center(g[2]),
    roots: Float32Array.from(g),
  }))
}

// Each band includes an apron beyond both ends of its crossfade. Refresh
// before the eye can reach the apron, including on orbit, reversal or seek.
// Only one eighth of the distant stands normally refresh on any one frame.
export function instanceStream(tiles: Stand[], start: number, end: number, pad: number) {
  const span = Math.ceil((2 * (end + pad)) / width) + 1
  // The densest possible square bounds allocation even on a direct teleport.
  const capacity = tiles
    .map((t) => t.roots.length)
    .sort((a, b) => b - a)
    .slice(0, span * span)
    .reduce((sum, n) => sum + n, 0)
  const roots = new T.InstancedBufferAttribute(new Float32Array(capacity), 4)
  // DynamicDrawUsage forces an upload on every Three render pass. Here only
  // a changed version should upload, and only through the last live instance.
  const center = new T.Vector3(Infinity, 0, 0)
  let count = 0,
    range = 0
  function update(eye: T.Vector3, limit = end, scheduled = true) {
    const moved = center.distanceToSquared(eye)
    if (limit === range && moved < (pad * (scheduled ? 0.55 : 1)) ** 2) return count
    center.copy(eye)
    range = limit
    count = 0
    const min2 = Math.max(0, start - pad) ** 2
    const max2 = (limit + pad) ** 2
    for (const tile of tiles) {
      const dx = Math.max(0, Math.abs(tile.x - eye.x) - width / 2)
      const dz = Math.max(0, Math.abs(tile.z - eye.z) - width / 2)
      if (dx * dx + dz * dz > max2) continue
      const a = tile.roots
      for (let k = 0; k < a.length; k += 4) {
        const d2 = (eye.x - a[k]) ** 2 + (eye.y - a[k + 1]) ** 2 + (eye.z - a[k + 2]) ** 2
        if (d2 < min2 || d2 > max2) continue
        roots.setXYZW(count++, a[k], a[k + 1], a[k + 2], a[k + 3])
      }
    }
    roots.clearUpdateRanges()
    if (count) {
      roots.addUpdateRange(0, count * 4)
      roots.needsUpdate = true
    }
    return count
  }
  return { roots, update }
}
