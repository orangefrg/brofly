import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { profiles } from '../src/quality.ts'
import { FlightSim } from '../src/simulation.ts'
import { isWater, terrainAt } from '../src/terrain.ts'
import { grassPatch, surfaceAir } from '../src/verge.ts'
import { Wake } from '../src/wake.ts'

test('verge clumps stay on the ground, off pavement and fixed across cell changes', () => {
  const patch = grassPatch(profiles.low)
  for (const z of [0, 20000]) {
    function margin(x: number) {
      const total = patch.update(new Vector3(x, 2, z - 256))
      const roots = patch.roots
      const overlap: number[] = []
      for (let i = 0; i < total; i++) {
        const east = roots.getX(i)
        const south = roots.getZ(i)
        assert.ok(Math.abs(east) > 19)
        assert.ok(east < 19 || east > 79 || south > z - 208 || south < z - 482)
        assert.ok(Math.abs(roots.getY(i) + 0.035 - terrainAt(east, south)) < 0.001)
        if (east < -19 && east > -24) overlap.push(east, south, roots.getW(i))
      }
      assert.ok(overlap.length > 0)
      return overlap
    }
    assert.deepEqual(margin(0), margin(13))
  }
  const total = patch.update(new Vector3(0, 1, 920))
  assert.ok(total > 0)
  for (let i = 0; i < total; i++) assert.equal(isWater(patch.roots.getX(i), patch.roots.getZ(i)), false)
})

test('local air map carries both wind directions, stationary propwash and no stale trail after restart', () => {
  const air = surfaceAir()
  const sim = new FlightSim()
  const wake = new Wake()
  sim.position.x = 22
  const pixels = air.map.image.data
  assert.ok(pixels)
  for (const speed of [-5, 5]) {
    sim.wind.x = speed
    air.update(0, sim, wake, true)
    assert.equal(pixels[0], 128 + 6 * speed)
    assert.equal(pixels[2], 0)
  }
  sim.wind.x = 0
  sim.input.throttle = sim.input.brake = 1
  for (let i = 0; i < 240; i++) {
    sim.step()
    wake.step(sim)
  }
  air.update(sim.time, sim, wake, true)
  const held = pixels.slice()
  assert.ok(held.some((value, i) => i % 4 === 2 && value > 100 && held[i - 1] > 200))
  air.update(sim.time, sim, wake, true)
  assert.deepEqual(pixels, held)
  const restart = new FlightSim(true)
  wake.step(restart)
  air.update(0, restart, wake, false)
  assert.ok(pixels.every((value) => value === 0))
  air.map.dispose()
})
