import assert from 'node:assert/strict'
import test from 'node:test'
import { BufferAttribute, PerspectiveCamera, Vector3 } from 'three'
import { captureTimes, createCapture, crosswinds } from '../src/capture.ts'
import { profiles } from '../src/quality.ts'
import { DT, FlightSim, groundAt } from '../src/simulation.ts'
import { createSpray } from '../src/spray.ts'
import { pond, WATER } from '../src/terrain.ts'
import { Wake } from '../src/wake.ts'

test('the wake uses engine slipstream and the signed strip loads on each wing', () => {
  const sim = new FlightSim(true)
  sim.input.roll = 1
  for (let i = 0; i < 20; i++) sim.step()
  assert.ok(sim.propwash > 0)
  assert.notEqual(sim.wingLoads.left, sim.wingLoads.right)
  for (const side of [-1, 1]) {
    const strips = sim.sections.filter((section) => section.side === side)
    const load = strips.reduce((sum, section) => sum + section.lift, 0)
    assert.equal(side < 0 ? sim.wingLoads.left : sim.wingLoads.right, load)
  }
  const wake = new Wake()
  wake.step(sim)
  assert.ok(!wake.active)
})

test('parked wash extends aft without advancing the launch state', () => {
  const sim = new FlightSim()
  const wake = new Wake()
  const { x, z } = sim.position
  const air = new Vector3()
  wake.step(sim, 30)
  assert.ok(wake.sample(x, z + 6, air).z > 4)
  assert.equal(wake.sample(x, z - 6, air).length(), 0)
  assert.equal(sim.time, 0)
  assert.equal(sim.fuel, sim.initialFuel)
  sim.surfaces.rpm = 0
  sim.step()
  wake.step(sim)
  assert.equal(wake.sample(x, z + 6, air).length(), 0)
})

test('a low pass leaves an asymmetric footprint that weakens with height, drifts and fades', () => {
  function footprint(height: number, wind: number) {
    const sim = new FlightSim()
    sim.position.y += height
    sim.wind.set(wind, 0, 0)
    sim.time = DT
    sim.aero.propwash = 12
    sim.wingLoads.left = 5100
    sim.wingLoads.right = 1700
    const wake = new Wake()
    const air = new Vector3()
    wake.step(sim)
    const sample = (x: number, z: number) => wake.sample(x, sim.position.z + z, air)
    assert.ok(-sample(-3.5, 2).x > sample(3.5, 2).x)
    const initial = sample(0, 2).z
    sim.position.y += 30
    sim.time += 0.5
    wake.step(sim)
    const drifted = sample(wind * 0.5, 6.5).z
    assert.ok(drifted > 0 && drifted < initial)
    assert.equal(sample(-wind * 0.5, 6.5).z, 0)
    sim.time += 1.1
    wake.step(sim)
    assert.ok(!wake.active)
    return initial
  }
  for (const wind of [-8, 8]) assert.ok(footprint(0, wind) > footprint(3, wind))
})

const camera = new PerspectiveCamera()

// Hold the airframe fixed and let the actual tire solver find each contact.
function probe(rain: number, speed = 30, wind = 0, tire = 0, detail = 1) {
  const sim = new FlightSim()
  sim.weather.rain = rain
  sim.velocity.z = -speed
  sim.wind.set(wind, 0, 0)
  sim.time = DT
  sim.gearState.evaluate(sim, DT)
  sim.gearState.wheels.forEach((wheel, i) => {
    if (i !== tire) wheel.unload()
  })
  const effect = createSpray(profiles.low)
  effect.setDetail(detail)
  const { attributes, drawRange } = effect.mesh.geometry
  function draw() {
    effect.update(sim, camera)
    const count = drawRange.count / 6
    const centers = Array.from(
      { length: count },
      (_, i) => (attributes.position.getX(4 * i) + attributes.position.getX(4 * i + 2)) / 2,
    )
    let opacity = 0
    for (let i = 0; i < count; i++) opacity += attributes.color.getW(4 * i)
    return { count, centers, opacity }
  }
  const contact = draw()
  const wheel = sim.gearState.wheels[tire]
  if (contact.count) {
    const offsets = contact.centers.map((x) => x - wheel.point.x)
    assert.ok(Math.min(...offsets) < 0 && Math.max(...offsets) > 0)
    assert.ok(offsets.every((x) => Math.abs(x) < 0.075))
  }
  wheel.unload()
  sim.time += 0.25
  const airborne = draw()
  sim.time += 1
  assert.equal(draw().count, 0)
  return { contact, airborne }
}

test('spray starts at each loaded wheel without braking and fades downwind after liftoff', () => {
  assert.equal(probe(0).contact.count, 0)
  assert.equal(probe(1, 0).contact.count, 0)
  assert.ok(probe(1).contact.count > probe(0.5).contact.count)
  assert.ok(probe(1, 30, 0, 0, 0).contact.count < probe(1).contact.count)
  assert.ok(probe(0.5).contact.opacity < probe(1).contact.opacity)
  assert.ok(probe(1, 10).contact.opacity < probe(1).contact.opacity)
  for (const tire of [0, 1, 2]) {
    const west = probe(1, 30, -6, tire)
    const east = probe(1, 30, 6, tire)
    assert.ok(west.contact.count > 1)
    assert.ok(east.airborne.count > 0 && east.airborne.count <= east.contact.count)
    assert.ok(east.airborne.opacity < east.contact.opacity)
    const drift = east.airborne.centers.map((x, i) => x - west.airborne.centers[i])
    assert.ok(drift.every((x) => x > 0))
    assert.ok(Math.max(...drift) > 1)
  }
})

test('pauses and backward seeks reproduce the wheel fans and wing sheets exactly', () => {
  const capture = createCapture('approach')
  const effect = createSpray(profiles.balanced)
  const g = effect.mesh.geometry
  function frame(t: number) {
    capture.advanceTo(t, effect.step)
    effect.update(capture.sim, camera)
    const n = (g.drawRange.count / 6) * 4
    return {
      positions: g.attributes.position.array.slice(0, n * 3),
      colors: g.attributes.color.array.slice(0, n * 4),
      bases: g.attributes.sprayBase.array.slice(0, n),
      counts: { ...effect.counts },
    }
  }
  const touchdown = frame(101)
  assert.ok(touchdown.positions.length > 0)
  assert.deepEqual(frame(101), touchdown)
  frame(110)
  const flare = frame(100)
  assert.equal(flare.counts.wheel, 0)
  assert.ok(flare.counts.wing > 0)
  for (let i = 1; i < 30; i++) frame(100 + i / 30)
  assert.deepEqual(frame(101), touchdown)
})

test('sustained heavy spray stays in the allocated pool and submits only live quads', () => {
  const capture = createCapture('west-100')
  const effect = createSpray(profiles.balanced)
  const { attributes, drawRange, index } = effect.mesh.geometry
  assert.ok(
    attributes.position instanceof BufferAttribute &&
      attributes.color instanceof BufferAttribute &&
      attributes.sprayBase instanceof BufferAttribute,
  )
  const capacity = attributes.position.count
  for (const t of [102, 104, 108, 112]) {
    capture.advanceTo(t, effect.step)
    effect.update(capture.sim, camera)
    const vertices = (drawRange.count * 4) / 6
    assert.equal(attributes.position.count, capacity)
    assert.ok(vertices > 0 && vertices <= capacity)
    assert.ok(index && drawRange.count <= index.count)
    assert.deepEqual(attributes.position.updateRanges, [{ start: 0, count: vertices * 3 }])
    assert.deepEqual(attributes.color.updateRanges, [{ start: 0, count: vertices * 4 }])
    assert.deepEqual(attributes.sprayBase.updateRanges, [{ start: 0, count: vertices }])
    const { wheel, prop, wing } = effect.counts
    assert.equal(vertices, 4 * (wheel + prop + wing))
    if (t === 102) assert.ok(vertices / 4 > 2000)
  }
})

test('the six crosswind landings separate airborne sheets from wheel spray at first contact', () => {
  for (const name of crosswinds) {
    const capture = createCapture(name)
    const effect = createSpray(profiles.balanced)
    const depth = name.endsWith('-0') ? 0 : name.endsWith('-50') ? 1 : 4
    function draw(time: number) {
      capture.advanceTo(time, effect.step)
      effect.update(capture.sim, camera)
      return effect.counts.wheel
    }
    const contactTick = name.startsWith('east') ? 12095 : 12096
    assert.equal(draw((contactTick - 1) * DT), 0, name)
    assert.equal(effect.counts.wing > 0, depth > 0, name)
    assert.equal(draw(contactTick * DT) > 0, depth > 0, name)
    draw(100.825)
    const first = capture.snapshot()
    assert.equal(first.runwayWaterMm, depth)
    assert.equal(first.environment.waterMm, depth)
    assert.deepEqual(
      first.wheels.map((wheel) => wheel.loadN > 0),
      name.startsWith('east') ? [true, false, false] : [false, true, false],
      name,
    )
    assert.equal(draw(102) > 0, depth > 0, name)
    assert.ok(
      capture.snapshot().wheels.every((wheel) => wheel.loadN > 0),
      name,
    )
    assert.equal(draw(capture.duration), 0, name)
    assert.equal(effect.mesh.geometry.drawRange.count, 0, name)
    assert.equal(capture.sim.end?.title, 'Arrived', name)
  }
})

// Hold a loaded wing one metre above wheel contact. Only the solver's
// footprint can disturb water here. Braking and tire speed are irrelevant.
function lowPass(x: number, z: number, rain: number, prop = 32, left = 6200, right = 6200) {
  const sim = new FlightSim(true)
  sim.position.set(x, groundAt(x, z) + 2.35, z)
  sim.wind.setScalar(0)
  sim.weather.rain = rain
  sim.water.reset(sim)
  sim.time = DT
  sim.aero.propwash = prop
  sim.wingLoads.left = left
  sim.wingLoads.right = right
  sim.film.step(sim, DT)
  sim.wake.step(sim)
  sim.gearState.evaluate(sim, DT)
  assert.ok(sim.gearState.wheels.every((wheel) => !wheel.contact))
  const effect = createSpray(profiles.low)
  effect.update(sim, camera)
  assert.equal(effect.counts.wheel, 0)
  const { attributes, drawRange } = effect.mesh.geometry
  const drops = Array.from({ length: drawRange.count / 6 }, (_, i) => {
    const j = 4 * i
    const p = attributes.position
    return {
      x: (p.getX(j) + p.getX(j + 2)) / 2,
      y: (p.getY(j) + p.getY(j + 2)) / 2,
      z: (p.getZ(j) + p.getZ(j + 2)) / 2,
      base: attributes.sprayBase.getX(j),
      opacity: attributes.color.getW(j),
    }
  })
  return { sim, drops, counts: effect.counts }
}

test('slipstream and wing sheets depend on the local pavement, grass or soil film', () => {
  const strengths = []
  for (const x of [0, 40, 118]) {
    assert.equal(lowPass(x, -600, 0).drops.length, 0)
    const { drops, counts } = lowPass(x, -600, 1)
    assert.ok(counts.prop && counts.wing)
    assert.ok(drops.some((p) => p.x < x - 2) && drops.some((p) => p.x > x + 2))
    assert.ok(drops.some((p) => Math.abs(p.x - x) < 1))
    strengths.push(drops.reduce((sum, p) => sum + p.opacity, 0))
  }
  const [pavement, grass, soil] = strengths
  assert.ok(pavement > soil && soil > grass && grass > 0)
  const prop = lowPass(0, -600, 1, 32, 0, 0)
  assert.ok(prop.counts.prop && !prop.counts.wing)
  assert.ok(prop.drops.every((p) => Math.abs(p.x) < 1 && p.z > -600))
  const asymmetric = lowPass(0, -600, 1, 0, -2000, 6200)
  assert.ok(asymmetric.counts.wing && !asymmetric.counts.prop)
  assert.ok(asymmetric.drops.every((p) => p.x > 2))
})

test('open water emits at the displaced surface without rainfall or a wheel strike', () => {
  const { sim, drops, counts } = lowPass(pond.x, pond.z, 0)
  assert.ok(counts.prop && counts.wing)
  for (const p of drops) {
    assert.ok(Math.abs(p.base - sim.water.heightAt(p.x, p.z, sim.time)) < 0.001)
    assert.ok(p.y > p.base && p.y < p.base + 0.05)
  }
  const capture = createCapture('skim')
  const effect = createSpray(profiles.balanced)
  capture.advanceTo(4.8, effect.step)
  effect.update(capture.sim, camera)
  assert.equal(capture.sim.end, null)
  assert.equal(effect.counts.wheel, 0)
  assert.ok(effect.counts.wing > 0)
  const { attributes, drawRange } = effect.mesh.geometry
  for (let i = 0; i < drawRange.count / 6; i++)
    assert.ok(Math.abs(attributes.sprayBase.getX(i * 4) - WATER) < 0.15)
})

test('free rolling, liftoff and gear-up flight leave distinct spray sources', () => {
  const effect = createSpray(profiles.balanced)
  const takeoff = createCapture('wet-takeoff')
  takeoff.advanceTo(captureTimes['wet-takeoff'], effect.step)
  effect.update(takeoff.sim, camera)
  assert.equal(takeoff.sim.input.brake, 0)
  assert.ok(effect.counts.wheel && effect.counts.prop && effect.counts.wing)
  takeoff.advanceTo(20, effect.step)
  effect.update(takeoff.sim, camera)
  assert.equal(effect.mesh.geometry.drawRange.count, 0)
  const pass = createCapture('low-pass')
  pass.advanceTo(captureTimes['low-pass'], effect.step)
  effect.update(pass.sim, camera)
  assert.equal(effect.counts.wheel, 0)
  assert.ok(effect.counts.wing > 0)
  pass.advanceTo(pass.duration, effect.step)
  effect.update(pass.sim, camera)
  assert.equal(effect.mesh.geometry.drawRange.count, 0)
})
