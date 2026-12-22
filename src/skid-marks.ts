import * as T from 'three/webgpu'
import type { FlightSim } from './simulation'

// All three tires share a ring of short, feathered strips in one draw.
export function createSkidMarks() {
  const capacity = 512
  const positions = new T.BufferAttribute(new Float32Array(capacity * 8 * 3), 3)
  const normals = new T.BufferAttribute(new Float32Array(positions.array.length), 3)
  for (let i = 0; i < normals.count; i++) normals.setY(i, 1)
  const colors = new T.BufferAttribute(new Uint8Array(capacity * 8 * 4).fill(255), 4, true)
  const geometry = new T.BufferGeometry()
  const indices: number[] = []
  for (let i = 0; i < capacity; i++) {
    for (let j = i * 8; j < i * 8 + 3; j++) indices.push(j, j + 1, j + 4, j + 4, j + 1, j + 5)
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', positions)
  geometry.setAttribute('normal', normals)
  geometry.setAttribute('color', colors)
  geometry.setDrawRange(0, 0)
  const mesh = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      color: 0x101217,
      transparent: true,
      depthWrite: false,
      vertexColors: true,
      opacity: 0.48,
    }),
  )
  mesh.frustumCulled = false
  mesh.visible = false
  const samples = Array.from({ length: 3 }, () => ({ point: new T.Vector3(), alpha: 0, valid: false }))
  let flight: FlightSim | undefined
  let time = 0,
    cursor = 0,
    count = 0

  function edge(index: number, point: T.Vector3, x: number, z: number, alpha: number) {
    for (let j = 0; j < 4; j++) {
      const offset = (j - 1.5) / 1.5
      positions.setXYZ(index + j, point.x + x * offset, point.y + 0.008, point.z + z * offset)
      colors.setW(index + j, j === 0 || j === 3 ? 0 : alpha)
    }
  }

  function update(sim: FlightSim) {
    const reset = flight !== sim || sim.time < time
    if (!reset && sim.time === time) return
    if (reset) {
      cursor = count = 0
      geometry.setDrawRange(0, 0)
    }
    const gap = reset || sim.time - time > 0.12
    flight = sim
    time = sim.time
    let changed = false
    for (let i = 0; i < samples.length; i++) {
      const prev = samples[i]
      const wheel = sim.gearState.wheels[i]
      if (!wheel.paved || wheel.load <= 0) {
        prev.valid = false
        continue
      }
      const point = wheel.point
      const alpha = wheel.skid * Math.min(1, wheel.load / 1400)
      if (prev.valid && !gap && (alpha > 0.04 || prev.alpha > 0.04)) {
        const dx = point.x - prev.point.x,
          dz = point.z - prev.point.z
        const length = Math.sqrt(dx * dx + dz * dz)
        // Keep a complete two-wheel braking run in the pool at high frame rates.
        if (length < 0.45) continue
        if (length < 6) {
          const scale = (i === 2 ? 0.057 : 0.073) / length
          edge(cursor * 8, prev.point, -dz * scale, dx * scale, prev.alpha)
          edge(cursor * 8 + 4, point, -dz * scale, dx * scale, alpha)
          cursor = (cursor + 1) % capacity
          count = Math.min(capacity, count + 1)
          changed = true
        }
      }
      prev.point.copy(point)
      prev.alpha = alpha
      prev.valid = true
    }
    if (changed) {
      positions.needsUpdate = colors.needsUpdate = true
      geometry.setDrawRange(0, count * 18)
    }
    mesh.visible = count > 0 && sim.position.y < 150
  }
  return { mesh, update }
}
