import assert from 'node:assert/strict'
import test from 'node:test'
import { DT, FlightSim } from '../src/simulation.ts'
import { bedAt, crossing, pond, river, shoreline, TILE, WATER } from '../src/terrain.ts'
import { discharge, flowAt, trains, Water, waterSample, waveFrequency } from '../src/water.ts'

test('a floating marker follows both river crossings and every intervening bend', () => {
  const water = new Water(),
    marker = waterSample()
  let z = 24000,
    x = river(z, true)
  let crossings = 0
  // One-second midpoint steps from above Mill Field to below Pine Bend.
  for (let second = 0; second < 30000 && z > -4000; second++) {
    const here = water.sample(x, z, second, marker)
    assert.ok(here && here.body === 'river' && here.velocity.z < 0)
    const mid = water.sample(x + here.velocity.x / 2, z + here.velocity.z / 2, second + 0.5, marker)
    assert.ok(mid)
    const next = x + mid.velocity.x
    if (next * x < 0) crossings++
    x = next
    z += mid.velocity.z
    assert.ok(Math.abs(x - river(z, true)) < 0.5)
  }
  assert.ok(z <= -4000)
  assert.equal(crossings, 2)
})

test('river discharge follows its cross-section with slow banks and eddies behind both piers', () => {
  const water = new Water()
  assert.equal(water.sample(0, 0, 1), null)
  for (const z of [1010, 3500, 7800, 12000, 15300, 19700]) {
    const center = river(z, true)
    let volume = 0
    for (let x = center - 240; x < center + 240; x += 0.25) {
      const f = flowAt(x, z)
      volume -= 0.25 * f.z * f.depth
    }
    assert.ok(Math.abs(volume / discharge - 1) < 0.01)
    for (const side of [-1, 1]) {
      const x = shoreline(z, side) - side
      const bank = flowAt(x, z)
      assert.ok(bank.depth > 0 && bank.depth < 1)
      assert.ok(Math.abs(bank.z) < -0.2 * flowAt(center, z).z)
      assert.equal(water.sample(x, z, 0)?.depth, WATER - bedAt(x, z))
    }
  }
  for (const span of [-84, 84]) {
    const { x, z } = crossing(span)
    const left = flowAt(x - 9, z + 3),
      right = flowAt(x - 1, z + 9)
    assert.ok(left.x * 0.8 + left.z * 0.6 < 0)
    assert.ok(right.x * 0.8 + right.z * 0.6 > 0)
    assert.ok(flowAt(x + 6, z - 8).foam > 0.65)
  }
})

test('the calm pond has no imposed current, surface tilt, drift or vertical oscillation', () => {
  const water = new Water()
  for (const t of [0, 1, 120, 600]) {
    const p = water.sample(pond.x, pond.z, t)
    assert.ok(p && p.body === 'pond')
    assert.equal(p.height, WATER)
    assert.deepEqual(p.normal.toArray(), [0, 1, 0])
    assert.equal(p.velocity.length(), 0)
  }
})

test('measured surface periods follow finite depth and the Doppler shift of the river', () => {
  const sim = new FlightSim()
  sim.wind.set(11, 0, 0)
  sim.water.reset(sim)
  const wave = trains[0] // dominant eastward train
  const period = (x: number, z: number) => {
    const flow = flowAt(x, z)
    const k = wave.k,
      current = flow.x * wave.x + flow.z * wave.z
    const omega = waveFrequency(k, flow.depth, current)
    assert.ok(Math.abs((omega - k * current) ** 2 - 9.81 * k * Math.tanh(k * flow.depth)) < 1e-12)
    // Time rising mean-level crossings within the first coherent group.
    const times: number[] = []
    let before = 0
    for (let i = 0; i <= 5 / DT; i++) {
      const h = sim.water.heightAt(x, z, i * DT) - WATER
      if (before < 0 && h >= 0) times.push((i - h / (h - before)) * DT)
      before = h
    }
    assert.ok(times.length >= 2)
    const measured = (times.at(-1)! - times[0]) / (times.length - 1)
    // Weaker oblique trains also contribute to the observed elevation.
    assert.ok(Math.abs((measured * omega) / (2 * Math.PI) - 1) < 0.04)
    return measured
  }
  const deep = period(pond.x, pond.z)
  const shallow = period(pond.x + 86, pond.z)
  assert.ok(shallow > 1.3 * deep)
  assert.ok(period(0, 1010) < 0.8 * deep)
})

test('a shorter fetch suppresses the same wind near its upwind bank', () => {
  const sim = new FlightSim()
  sim.wind.set(11, 0, 0)
  sim.water.reset(sim)
  const energy = (x: number) => {
    let sum = 0
    for (let i = 0; i < 360; i++) sum += (sim.water.heightAt(x, pond.z, i / 60) - WATER) ** 2
    return sum
  }
  assert.ok(energy(pond.x + 60) > 3 * energy(pond.x - 60))
})

test('wave phase survives section and tile seams, overlapping groups and wind changes', () => {
  const sim = new FlightSim()
  sim.wind.set(9, 0, 4)
  const water = sim.water
  water.reset(sim)
  for (const z of [TILE, 1432, 15 * TILE]) {
    const x = river(z, true) + 46
    for (const t of [trains[0].duration / 2, 602.7]) {
      const h = water.heightAt(x, z, t)
      for (const delta of [-1e-6, 1e-6]) {
        assert.ok(Math.abs(water.heightAt(x, z + delta, t) - h) < 1e-6)
        assert.ok(Math.abs(water.heightAt(x, z, t + delta) - h) < 1e-6)
      }
      const p = water.sample(x, z, t)!
      assert.equal(p.height, h)
      assert.ok(Math.abs(p.normal.length() - 1) < 1e-10)
    }
  }
  const h = water.heightAt(pond.x, pond.z, 600)
  sim.wind.negate()
  water.step(sim, DT)
  assert.ok(Math.abs(water.heightAt(pond.x, pond.z, 600) - h) < 0.002)
  sim.wind.set(0, 0, 0)
  for (let tick = 0; tick < 12 / DT; tick++) water.step(sim, DT)
  assert.equal(water.heightAt(pond.x, pond.z, 612), WATER)
})

test('rain and a low pass independently disturb the pond without rendered particles or contact', () => {
  const rain = new FlightSim()
  rain.wind.set(0, 0, 0)
  rain.weather.rain = 1
  rain.water.reset(rain)
  let peak = 0
  for (let i = 0; i < 120; i++) {
    for (let dz = -3; dz <= 3; dz++) {
      const p = rain.water.sample(pond.x, pond.z + dz, i * DT)!
      peak = Math.max(peak, Math.abs(p.height - WATER))
      assert.ok(p.velocity.length() < 0.15)
    }
  }
  assert.ok(peak > 0.002 && peak <= 0.005)
  rain.weather.rain = 0
  for (let i = 0; i < 360; i++) rain.water.step(rain, DT)
  assert.equal(rain.water.heightAt(pond.x, pond.z, 3), WATER)

  const pass = new FlightSim(true)
  pass.wind.set(0, 0, 0)
  pass.position.set(pond.x, WATER + 2.4, pond.z)
  pass.step()
  assert.ok(pass.wake.active && pass.height > 0 && !pass.grounded && !pass.end)
  assert.ok(pass.water.heightAt(pond.x, pond.z + 3, pass.time) < WATER - 0.0001)
  assert.equal(pass.water.heightAt(pond.x + 32, pond.z + 3, pass.time), WATER)
  pass.position.y += 100
  for (let i = 0; i < 200; i++) pass.step()
  assert.equal(pass.water.heightAt(pond.x, pond.z + 3, pass.time), WATER)
})
