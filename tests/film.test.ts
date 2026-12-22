import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera } from 'three'
import { profiles } from '../src/quality.ts'
import { DT, FlightSim, groundAt } from '../src/simulation.ts'
import { createSpray } from '../src/spray.ts'
import { bedAt, river, strips, WATER } from '../src/terrain.ts'

// Let the film evolve at the normal solver cadence without moving the probes.
function advance(sim: FlightSim, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.time += DT
    sim.film.step(sim, DT)
  }
}

test('both strips start at the selected depth, then accumulate and drain only on flight ticks', () => {
  const s = new FlightSim()
  for (const rain of [1, 0, 0.5]) {
    s.weather.rain = rain
    for (const t of strips) {
      assert.equal(s.film.depthAt(2, t - 200), 4 * rain * rain)
    }
  }
  s.input.brake = 1
  s.step()
  const initial = s.film.depthAt(2, -200)
  s.weather.rain = 1
  assert.equal(s.film.depthAt(2, -200), initial)
  s.step()
  assert.ok(s.film.depthAt(2, -200) > initial && s.film.depthAt(2, -200) < 4)
  advance(s, 90)
  const patches = strips.map((t) => s.film.depthAt(2, t - 200))
  assert.notEqual(patches[0], patches[1])
  s.weather.rain = 0
  assert.deepEqual(
    strips.map((t) => s.film.depthAt(2, t - 200)),
    patches,
  )
  advance(s, 100)
  for (const t of strips) assert.equal(s.film.depthAt(2, t - 200), 0)
})

test('runoff follows crossfall, gutters and slopes while depressions stay still and shrink', () => {
  const s = new FlightSim()
  const f = s.film
  s.weather.rain = 1
  advance(s, 120)
  assert.ok(f.runoffAt(6, -200).x > 0 && f.runoffAt(-6, -200).x < 0)
  assert.ok(f.runoffAt(18, -200).z > 0 && f.runoffAt(18, -184).z < 0)
  assert.equal(f.runoffAt(0, -200).x, 0)
  assert.equal(f.runoffAt(18, -200).x, 0)
  assert.deepEqual(f.runoffAt(5.8, -208.6), { x: 0, z: 0 })
  assert.deepEqual(f.runoffAt(40, -900), { x: 0, z: 0 })
  const v = f.runoffAt(2200, -900)
  assert.ok(bedAt(2200 + v.x, -900 + v.z) < bedAt(2200, -900))

  s.weather.rain = 0
  function wetArea() {
    let area = 0
    for (let x = -16; x <= 16; x++) {
      for (let z = -400; z < -100; z++) {
        if (f.depthAt(x, z)) area++
      }
    }
    return area
  }
  advance(s, 30)
  const first = wetArea()
  assert.ok(first > 0 && first < 33 * 300)
  advance(s, 15)
  const second = wetArea()
  assert.ok(second > 0 && second < first)
  advance(s, 35)
  assert.equal(wetArea(), 0)
})

test('grass, soil and rock lose water at different rates and wind accelerates drying', () => {
  const dry = new FlightSim()
  const damp = new FlightSim()
  for (const s of [dry, damp]) {
    s.weather.rain = 1
    advance(s, 5)
    for (const type of ['grass', 'soil', 'rock'] as const) {
      assert.ok(s.film.depthAt(40, -900, type) > s.film.depthAt(2200, -900, type))
    }
    s.weather.rain = 0
  }
  damp.wind.setScalar(0)
  dry.wind.x = 15
  advance(dry, 20)
  advance(damp, 20)
  const depth = (s: FlightSim, type: 'grass' | 'soil' | 'rock') => s.film.depthAt(40, -900, type)
  assert.ok(depth(dry, 'grass') < depth(damp, 'grass'))
  assert.ok(depth(damp, 'soil') > depth(damp, 'grass'))
  assert.ok(depth(damp, 'grass') > depth(damp, 'rock'))
})

test('each tire regains grip and stops throwing spray as its own patch dries', () => {
  const s = new FlightSim()
  s.position.set(4.25, s.position.y, -209)
  s.velocity.z = -30
  s.weather.rain = 1
  const [left, right, nose] = s.gearState.wheels
  const grip = (wheel: typeof left) => wheel.gripLimit / wheel.load
  function probe(seconds: number) {
    advance(s, seconds)
    s.gearState.evaluate(s, DT)
    for (const w of [left, right, nose]) {
      assert.ok(w.load > 0)
      assert.equal(w.waterMm, s.film.depthAt(w.point.x, w.point.z))
    }
  }
  probe(120)
  assert.ok(s.gearState.aquaplaning && right.waterMm > left.waterMm)
  s.weather.rain = 0
  probe(30)
  assert.equal(grip(left), 0.76)
  assert.ok(grip(right) < grip(nose) && grip(nose) < grip(left))
  probe(10)
  assert.equal(grip(nose), 0.76)
  assert.ok(grip(right) < 0.76)
  const effect = createSpray(profiles.low)
  const camera = new PerspectiveCamera()
  const g = effect.mesh.geometry
  effect.update(s, camera)
  assert.equal(effect.wake, s.wake)
  assert.ok(g.drawRange.count > 0)
  for (let i = 0; i < g.drawRange.count / 6; i++) {
    const x = (g.attributes.position.getX(4 * i) + g.attributes.position.getX(4 * i + 2)) / 2
    assert.ok(Math.abs(x - right.point.x) < 0.075)
  }
  probe(15)
  assert.equal(grip(right), 0.76)
  effect.update(s, camera)
  assert.equal(g.drawRange.count, 0)
})

test('uniform mode reproduces the dry, 1 mm and 4 mm full-brake landing rolls', () => {
  for (const [rain, meters] of [
    [0, 126.92],
    [0.5, 176.89],
    [1, 297.95],
  ]) {
    const s = new FlightSim(true)
    s.film.uniform = true
    s.weather.rain = rain
    s.assists = false
    s.wind.setScalar(0)
    s.pitch = 0
    s.orientation.identity()
    s.position.set(0, groundAt(0, -120) + 1.353, -120)
    s.velocity.set(0, -1, -30)
    Object.assign(s.input, { throttle: 0, spoilers: 1, brake: 1 })
    while (!s.end && s.time < 40) {
      s.step()
      for (const w of s.gearState.wheels) {
        if (w.load) assert.equal(w.waterMm, s.weather.waterMm)
      }
    }
    assert.equal(s.end?.title, 'Arrived')
    assert.ok(Math.abs(-120 - s.position.z - meters) < 0.1)
  }
})

test('a wheel crossing the free surface cannot load the suspension or gain tire grip', () => {
  const s = new FlightSim()
  s.weather.rain = 1
  s.position.set(river(1000, true), WATER + 1.25, 1000)
  s.velocity.set(0, -1, -30)
  s.gearState.evaluate(s, DT)
  for (const w of s.gearState.wheels) {
    assert.ok(w.point.y < WATER && w.point.y > bedAt(w.point.x, w.point.z))
    assert.equal(s.film.depthAt(w.point.x, w.point.z), 0)
    assert.ok(!w.contact && !w.load && !w.gripLimit)
  }
  assert.equal(s.gearState.force.length(), 0)
})
