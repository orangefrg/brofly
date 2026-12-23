import { Vector3 } from 'three'
import type { flowAt } from './water.ts'

// Same world lattice as the near water mesh. The outer 4 m absorb outgoing
// waves. Recentring by whole cells preserves the overlapping wake exactly.
const pitch = 0.5
const half = 32
const width = 2 * half + 1
const size = width * width
const sponge = new Float32Array(size)
for (let k = 0; k < size; k++) {
  const edge = Math.max(Math.abs((k % width) - half), Math.abs(Math.floor(k / width) - half))
  sponge[k] = 20 * Math.max(0, (edge - 24) / 8) ** 2
}

// Height in metres at cell centres. The fluxes (m²/s) live at the east
// and south faces. Keeping fluxes on faces lets neighbours exchange equal
// volumes and makes the impermeable boundary at a dry cell explicit.
class Layer {
  height = new Float32Array(size)
  east = new Float32Array(size)
  south = new Float32Array(size)
  foam = new Float32Array(size)
}

function advect(field: Float32Array, k: number, u: number, v: number) {
  const here = field[k]
  return (
    here +
    Math.abs(u) * (field[k + (u > 0 ? -1 : 1)] - here) +
    Math.abs(v) * (field[k + (v > 0 ? -width : width)] - here)
  )
}

const limit = (x: number, bound: number) => Math.max(-bound, Math.min(bound, x))

class Patch {
  x = Infinity
  z = Infinity
  age = 0
  current = new Layer()
  next = new Layer()
  depth = new Float32Array(size)
  driftX = new Float32Array(size)
  driftZ = new Float32Array(size)

  center(x: number, z: number, flow: typeof flowAt, aircraft?: Vector3) {
    if (Math.max(Math.abs(x - this.x), Math.abs(z - this.z)) <= 6) return
    // Keep both wingtips inside the inner margin. Otherwise a pair of
    // widely spaced hits can shuttle the patch from side to side.
    if (aircraft && Math.max(Math.abs(x - aircraft.x), Math.abs(z - aircraft.z)) <= 5.75) {
      x = aircraft.x
      z = aircraft.z
    }
    const cx = Math.round(x / pitch) * pitch
    const cz = Math.round(z / pitch) * pitch
    const dx = (cx - this.x) / pitch
    const dz = (cz - this.z) / pitch
    const out = { x: 0, z: 0, depth: 0, foam: 0 }
    const { current, next } = this
    for (let j = 1; j < width - 1; j++) {
      for (let i = 1; i < width - 1; i++) {
        const k = i + j * width
        flow(cx + (i - half) * pitch, cz + (j - half) * pitch, out)
        // Short surface waves entrain only the upper layer in deep water.
        this.depth[k] = Math.min(1, out.depth)
        this.driftX[k] = out.x
        this.driftZ[k] = out.z
        const inside = i + dx > 0 && i + dx < width - 1 && j + dz > 0 && j + dz < width - 1
        const old = inside ? k + dx + dz * width : 0
        next.height[k] = current.height[old]
        next.east[k] = current.east[old]
        next.south[k] = current.south[old]
        next.foam[k] = current.foam[old]
      }
    }
    this.current = next
    this.next = current
    this.x = cx
    this.z = cz
  }

  deposit(x: number, z: number, impulse: Vector3) {
    this.age = 0
    // Spread the load over a 1.2 m radius, renormalising at a shoreline.
    const u = (x - this.x) / pitch + half
    const v = (z - this.z) / pitch + half
    const i0 = Math.round(u) - 2
    const j0 = Math.round(v) - 2
    const { depth, current } = this
    const weight = (i: number, j: number) =>
      Math.max(0, 1 - ((i - u) ** 2 + (j - v) ** 2) * (pitch / 1.2) ** 2) ** 2
    let total = 0
    for (let j = j0; j <= j0 + 4; j++)
      for (let i = i0; i <= i0 + 4; i++) if (depth[i + width * j]) total += weight(i, j)
    if (!total) return
    const strength = impulse.length()
    for (let j = j0; j <= j0 + 4; j++) {
      for (let i = i0; i <= i0 + 4; i++) {
        const k = i + width * j
        if (!depth[k]) continue
        const share = weight(i, j) / total
        const scale = share / (1000 * pitch * pitch)
        // Direct horizontal momentum plus the gradient of the vertical
        // pressure impulse. Approximate 35% coupling to surface waves,
        // with the remaining normal load transmitted to deeper water.
        const pressure = (-0.35 * impulse.y * scale) / pitch
        const east = 0.5 * impulse.x * scale
        const south = 0.5 * impulse.z * scale
        if (depth[k + 1]) current.east[k] += east + pressure * Math.min(depth[k], depth[k + 1])
        if (depth[k - 1]) current.east[k - 1] += east - pressure * Math.min(depth[k], depth[k - 1])
        if (depth[k + width]) current.south[k] += south + pressure * Math.min(depth[k], depth[k + width])
        if (depth[k - width])
          current.south[k - width] += south - pressure * Math.min(depth[k], depth[k - width])
        current.foam[k] = 1 - (1 - current.foam[k]) * Math.exp((-strength * share) / 9)
      }
    }
  }

  step(dt: number) {
    this.age += dt
    const { depth, current, next, driftX, driftZ } = this
    const { east, south, height, foam } = current
    const scale = dt / pitch
    // Symplectic linear shallow-water step, with first-order upwind
    // transport by the prescribed river flow. No transport across land.
    for (let k = width + 1; k < size - width - 1; k++) {
      const h = depth[k]
      if (!h) {
        next.east[k] = next.south[k] = next.height[k] = next.foam[k] = 0
        continue
      }
      const u = scale * driftX[k]
      const v = scale * driftZ[k]
      const decay = 1 / (1 + dt * (1.25 + sponge[k]))
      const hx = Math.min(h, depth[k + 1])
      const hz = Math.min(h, depth[k + width])
      const fx = advect(east, k, u, v) + 9.81 * scale * hx * (height[k] - height[k + 1])
      const fz = advect(south, k, u, v) + 9.81 * scale * hz * (height[k] - height[k + width])
      next.east[k] = limit(decay * fx, 2 * hx)
      next.south[k] = limit(decay * fz, 2 * hz)
      next.foam[k] = decay * advect(foam, k, u, v)
      next.height[k] = advect(height, k, u, v)
    }
    for (let k = width + 1; k < size - width - 1; k++) {
      if (!depth[k]) continue
      const net = next.east[k - 1] - next.east[k] + next.south[k - width] - next.south[k]
      const displaced = (next.height[k] + scale * net) / (1 + dt * sponge[k])
      next.height[k] = limit(displaced, 0.4 * depth[k])
    }
    this.current = next
    this.next = current
  }

  private addVelocity(k: number, weight: number, velocity: Vector3) {
    if (!this.depth[k]) return
    const { east, south } = this.current
    // A fresh deposit can arrive between solver steps in centimetres of
    // water. Bound the sampled flow even before the next flux limiter.
    const scale = 0.5 / this.depth[k]
    velocity.x += weight * limit(scale * (east[k] + east[k - 1]), 2)
    velocity.z += weight * limit(scale * (south[k] + south[k - width]), 2)
    const net = east[k - 1] - east[k] + south[k - width] - south[k]
    velocity.y += weight * limit(net / pitch, 2)
  }

  sample(x: number, z: number, field: Float32Array, velocity?: Vector3) {
    const u = (x - this.x) / pitch + half
    const v = (z - this.z) / pitch + half
    if (u < 0 || v < 0 || u >= width - 1 || v >= width - 1) return 0
    const i = Math.floor(u)
    const j = Math.floor(v)
    const k = i + width * j
    // Match the diagonal used by the contact mesh.
    const a = 1 - (u - i) - (v - j)
    const corner = a > 0 ? k : k + width + 1
    const b = a > 0 ? u - i : j + 1 - v
    const c = a > 0 ? v - j : i + 1 - u
    if (velocity) {
      this.addVelocity(corner, Math.abs(a), velocity)
      this.addVelocity(k + 1, b, velocity)
      this.addVelocity(k + width, c, velocity)
    }
    return Math.abs(a) * field[corner] + b * field[k + 1] + c * field[k + width]
  }
}

export class WaterGrid {
  readonly impulse = new Vector3()
  private patch?: Patch
  private aircraft?: Vector3
  private readonly flow: typeof flowAt

  constructor(flow: typeof flowAt) {
    this.flow = flow
  }

  get active() {
    return !!this.patch
  }

  reset() {
    this.impulse.set(0, 0, 0)
    this.patch = undefined
    this.aircraft = undefined
  }

  deposit(x: number, z: number, impulse: Vector3) {
    if (!impulse.lengthSq()) return
    this.impulse.add(impulse)
    const patch = (this.patch ??= new Patch())
    patch.center(x, z, this.flow, this.aircraft)
    patch.deposit(x, z, impulse)
  }

  step(dt: number, aircraft?: Vector3) {
    this.aircraft = aircraft
    if (!this.patch || dt <= 0) return
    if (this.patch.age + dt >= 8) {
      this.patch = undefined
      return
    }
    const steps = Math.ceil(dt * 60)
    for (let i = 0; i < steps; i++) this.patch.step(dt / steps)
  }

  sample(x: number, z: number, velocity?: Vector3) {
    const patch = this.patch
    return patch ? patch.sample(x, z, patch.current.height, velocity) : 0
  }

  foamAt(x: number, z: number) {
    const patch = this.patch
    return patch ? patch.sample(x, z, patch.current.foam) : 0
  }
}
