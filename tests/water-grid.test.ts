import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { DT, FlightSim } from '../src/simulation.ts'
import { bedAt, pond, shoreline, WATER } from '../src/terrain.ts'
import { flowAt, Water } from '../src/water.ts'

const { x, z } = pond

test('the water receives horizontal momentum and a downstroke drives a spreading wave', () => {
  const water = new Water()
  const { grid } = water
  assert.equal(grid.active, false)
  const impulse = new Vector3(54, -160, -82)
  grid.deposit(x + 0.12, z - 0.18, impulse)
  assert.deepEqual(grid.impulse, impulse)
  // Integrate actual fluid motion, independent of the impulse ledger.
  const momentum = new Vector3()
  for (let u = -2; u <= 2; u += 0.5) {
    for (let v = -2; v <= 2; v += 0.5) {
      const sample = water.sample(x + u, z + v, 0)!
      momentum.addScaledVector(sample.velocity, 1000 * 0.5 ** 2) // one metre moving depth
    }
  }
  assert.ok(Math.abs(momentum.x - impulse.x) < 1e-4)
  assert.ok(Math.abs(momentum.z - impulse.z) < 1e-4)
  assert.ok(water.sample(x, z, 0)!.velocity.y < 0)
  grid.step(DT)
  const surface = water.sample(x + 0.25, z, DT)!
  assert.ok(surface.height < WATER && surface.normal.y < 1)
  assert.equal(water.heightAt(x + 0.25, z, DT), surface.height)
})

test('a calm pond redistributes water, damps incoming loads and goes quiet at the patch edges', () => {
  const { grid } = new Water()
  grid.deposit(x, z, new Vector3(0, -300, 0))
  function measure() {
    let volume = 0,
      peak = 0,
      radius = 0
    for (let i = -16; i <= 16; i += 0.5) {
      for (let j = -16; j <= 16; j += 0.5) {
        const h = grid.sample(x + i, z + j)
        if (Math.abs(h) > peak) {
          peak = Math.abs(h)
          radius = Math.hypot(i, j)
        }
        volume += h * 0.25
      }
    }
    return { volume, peak, radius }
  }
  for (let i = 0; i < 20; i++) grid.step(DT)
  const onset = measure()
  assert.ok(Math.abs(onset.volume) < 1e-6 && onset.peak > 0.02)
  assert.ok(grid.foamAt(x, z) > 0.5)
  for (let i = 20; i < 240; i++) grid.step(DT)
  const ring = measure()
  assert.ok(ring.radius > 4 && ring.peak < onset.peak / 10)
  for (let i = 240; i < 840; i++) grid.step(DT)
  assert.ok(grid.active && measure().peak < 0.0001)
  assert.ok(grid.foamAt(x, z) < 0.001)
  grid.step(1.1)
  assert.ok(!grid.active && grid.impulse.y === -300)
})

test('the prescribed current advects foam and the grid retains world coordinates on recenter', () => {
  const sim = new FlightSim()
  const { water } = sim
  const { grid } = water
  const crossing = 1010
  grid.deposit(0, crossing, new Vector3(0, -120, -15))
  for (let i = 0; i < 120; i++) water.step(sim, DT)
  let sum = 0,
    cx = 0,
    cz = 0
  for (let i = -8; i <= 8; i += 0.5) {
    for (let j = -8; j <= 8; j += 0.5) {
      const foam = grid.foamAt(i, crossing + j)
      sum += foam
      cx += i * foam
      cz += j * foam
    }
  }
  const flow = flowAt(0, crossing)
  assert.ok(Math.hypot(cx / sum - flow.x, cz / sum - flow.z) < 0.02)
  const original = water.sample(1, crossing - 1, 1)
  const foam = grid.foamAt(1, crossing - 1)
  grid.deposit(8.3, crossing - 7.4, new Vector3(1, -2, 3))
  assert.deepEqual(water.sample(1, crossing - 1, 1), original)
  assert.equal(grid.foamAt(1, crossing - 1), foam)
  grid.deposit(34, crossing - 20, new Vector3(1, -2, 3))
  assert.equal(grid.foamAt(1, crossing - 1), 0)
  assert.equal(grid.sample(1, crossing - 1), 0)
  water.reset(sim)
  assert.ok(!grid.active && grid.impulse.length() === 0)
})

test('a hard strike beside the bank stays bounded and cannot transmit flux onto land', () => {
  const water = new Water()
  const { grid } = water
  const bank = shoreline(1010, 1)
  const hit = bank - 0.2
  grid.deposit(hit, 1010, new Vector3(4200, -8000, -2500))
  for (let i = 0; i < 120; i++) {
    for (let px = Math.floor(bank) - 3; px < bank + 3; px += 0.5) {
      const surface = water.sample(px, 1010, i * DT)
      if (bedAt(px, 1010) >= WATER) {
        assert.equal(surface, null)
        assert.equal(grid.sample(px, 1010), 0)
        assert.equal(grid.foamAt(px, 1010), 0)
      } else {
        assert.ok(surface && surface.height >= WATER - surface.depth)
        assert.ok(surface.velocity.length() < 4 && Math.abs(surface.height - WATER) < 0.41)
      }
    }
    grid.step(DT)
  }
})

test('a steady distributed load converges to a bounded depression at 120 and 240 Hz', () => {
  function settle(dt: number) {
    const { grid } = new Water()
    const load = new Vector3(0, (-10300 * dt) / 12, 0)
    const heights: number[] = []
    for (let tick = 1; tick <= 3 / dt; tick++) {
      for (const side of [-0.25, 0.25]) {
        for (let j = 0; j < 6; j++) grid.deposit(x + side, z + (j - 2.5) * 0.75, load)
      }
      grid.step(dt)
      if (tick % (0.25 / dt) === 0) heights.push(grid.sample(x, z))
    }
    return heights
  }
  const full = settle(DT),
    half = settle(DT / 2)
  assert.ok(
    full.length === 12 && full.every((h, i) => h < 0 && h > -0.1 && Math.abs(h - half[i]) < 0.002),
  )
  assert.ok(Math.abs(full[11] - full[7]) < 0.001)
})
