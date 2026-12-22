import * as T from 'three/webgpu'
import { fade, groundAt, obstacleAt, routePitch, routeVertex, strips, WATER } from './terrain.ts'
import type { Water } from './water.ts'

export const nearSpan = 54
const lifetime = 0.18
const apron = groundAt(0, 0)

// Match the runway shoulders and the aprons that extend beyond the tire model.
function surface(x: number, z: number) {
  for (const threshold of strips) {
    const along = threshold - z
    if (
      (Math.abs(x) <= 19 && along >= 0 && along <= 1100) ||
      (Math.abs(x - 49) <= 30 && Math.abs(along - 345) <= 136.5)
    )
      return apron
  }
  return groundAt(x, z)
}

function wrap(value: number) {
  return (value - Math.floor(value) - 0.5) * nearSpan
}

// Reconstruct just the last 180 ms of the near batch. This also works on a
// seek, with no simulation or camera history. Only a small subset of the
// drops can be within one bounce of the ground in any frame.
export function rainImpacts(seeds: Float32Array) {
  const hits = new T.InstancedBufferAttribute(new Float32Array(seeds.length), 4)
  hits.setUsage(T.DynamicDrawUsage)
  const local = new T.Vector3()
  function update(
    count: number,
    eye: T.Vector3,
    ahead: T.Vector3,
    shift: T.Vector3,
    wind: T.Vector3,
    plane: T.Vector3,
    toBody: T.Matrix3,
    water?: Water,
    time = 0,
  ) {
    const fall = 13 - wind.y
    const x0 = eye.x + ahead.x
    const y0 = eye.y + ahead.y
    const z0 = eye.z + ahead.z
    // Bound the complete footprint on the collision grid first. On flat
    // pavement this rejects over 95% of drops with a single height test.
    const half = nearSpan / 2
    const left = Math.floor((x0 - half) / routePitch) * routePitch
    const back = Math.floor((z0 - half) / routePitch) * routePitch
    let low = Infinity,
      high = -Infinity
    for (let z = back; z < z0 + half + routePitch; z += routePitch) {
      for (let x = left; x < x0 + half + routePitch; x += routePitch) {
        const h = Math.max(WATER, routeVertex(x, z))
        low = Math.min(low, h)
        high = Math.max(high, h)
      }
    }
    const waves = low === WATER && water ? 0.15 : 0
    low -= lifetime * fall + waves
    high += apron + waves
    if (fall <= 0 || y0 - half > high || y0 + half < low) return 0
    let drawn = 0
    for (let i = 0; i < 4 * count; i += 4) {
      const y = y0 + wrap(seeds[i + 1] + shift.y)
      if (y < low || y > high) continue
      const x = x0 + wrap(seeds[i] + shift.x)
      const z = z0 + wrap(seeds[i + 2] + shift.z)
      const dt = (surface(x, z) - y) / fall
      if (dt < -waves / fall || dt > lifetime + waves / fall) continue

      // Undo the incoming world velocity up to first contact. Never use
      // shutter velocity here: orbiting the camera must not sweep splashes.
      const px = x - wind.x * dt
      const pz = z - wind.z * dt
      const height = surface(px, pz)
      const py = height === WATER && water ? water.heightAt(px, pz, time - dt) : height
      const age = (py - y) / fall
      if (age < 0 || age > lifetime || obstacleAt(px, pz) > py) continue
      if (Math.abs(px - plane.x) < 6 && Math.abs(pz - plane.z) < 6 && plane.y - py < 4) {
        const p = local.set(px - plane.x, py - plane.y, pz - plane.z).applyMatrix3(toBody)
        // Keep the area shaded by the parked fuselage and wings dry.
        if (
          (Math.abs(p.x) < 0.65 && p.z > -2.8 && p.z < 4.6) ||
          (Math.abs(p.x) < 5.5 && Math.abs(p.z + 0.14) < 1 - Math.abs(p.x) * 0.09)
        )
          continue
      }
      const u = age / lifetime
      const angle = seeds[i + 3] * 2 * Math.PI
      const edge = Math.max(Math.abs(x - x0), Math.abs(y - y0), Math.abs(z - z0))
      const opacity = (1 - u) * (1 - fade(0.43, 0.5, edge / nearSpan))
      // A short ballistic bounce, with most of the horizontal momentum
      // lost to the surface and a small radial kick.
      hits.setXYZW(
        drawn++,
        px - eye.x + age * (wind.x * 0.09 + Math.cos(angle) * 0.55),
        py - eye.y + 0.013 + 4.905 * age * (lifetime - age),
        pz - eye.z + age * (wind.z * 0.09 + Math.sin(angle) * 0.55),
        opacity,
      )
    }
    if (drawn) {
      hits.clearUpdateRanges()
      hits.addUpdateRange(0, drawn * 4)
      hits.needsUpdate = true
    }
    return drawn
  }
  return { hits, update }
}
