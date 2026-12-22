import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { condensation, createAirflow } from '../src/airflow.ts'
import { exhaustPoints, wingtipPoints } from '../src/airframe-points.ts'
import { createCapture } from '../src/capture.ts'
import { profiles } from '../src/quality.ts'
import { DT, FlightSim } from '../src/simulation.ts'

const camera = new PerspectiveCamera()

test('condensation responds to strip pressure, local speed, panel travel and separated flow', () => {
  const sim = new FlightSim(true)
  const strip = sim.sections[1]
  const panel = strip.panel!
  strip.speed = 30
  strip.lift = 350 * strip.area
  const sample = () => condensation(strip, sim.density, 1)
  const clean = sample()
  panel.deflection = Math.PI / 6
  assert.ok(sample() > clean && clean > 0)
  assert.equal(condensation(strip, sim.density, 0.7), 0)
  strip.separation = 1
  assert.ok(sample() < clean)
  strip.separation = 0
  panel.separation = 1
  assert.ok(sample() < clean)
  panel.separation = 0
  strip.speed = 8
  assert.equal(sample(), 0)
  strip.speed = 30
  strip.lift = 0
  assert.equal(sample(), 0)
})

test('the same stall produces asymmetric vapor only in humid air, independent of the training view', () => {
  const effect = createAirflow(profiles.balanced)
  const { geometry } = effect.mesh
  const { puff, tint } = geometry.attributes
  for (const name of ['stall', 'stall-humid'] as const) {
    const flight = createCapture(name)
    const sim = flight.sim
    flight.advanceTo(7, effect.step)
    assert.ok(sim.stall && sim.sections[5].separation > 0.9 && sim.sections[11].separation < 0.1)
    effect.update(sim, camera)
    assert.ok(!effect.training.visible)
    assert.equal(effect.counts.condensation > 0, name === 'stall-humid')
    assert.equal(effect.counts.condensation + effect.counts.exhaust, geometry.instanceCount)
    let left = 0,
      right = 0
    const body = new Vector3()
    const inverse = sim.orientation.clone().invert()
    for (let i = 0; i < geometry.instanceCount; i++) {
      if (tint.getZ(i) < 0.5) continue // dark exhaust
      body.fromBufferAttribute(puff, i).sub(sim.position).applyQuaternion(inverse)
      if (body.x < 0) left += tint.getW(i)
      else right += tint.getW(i)
    }
    if (name === 'stall-humid') {
      assert.ok(right > 0 && right > 2 * left)
      body.fromBufferAttribute(puff, 0).sub(sim.position).applyQuaternion(inverse)
      assert.ok(body.distanceTo(new Vector3(...wingtipPoints[1])) < 0.002)
    } else assert.equal(left + right, 0)
    const n = geometry.instanceCount
    effect.update(sim, camera, sim.time, true)
    assert.ok(effect.training.visible)
    assert.equal(geometry.instanceCount, n)
    const { color } = effect.training.geometry.attributes
    const stride = color.count / 21
    assert.ok(color.getX(5 * stride) > 0.9 && color.getZ(11 * stride) > 0.9)
  }
})

test('parked training follows actual deflections before the first solver step', () => {
  const sim = new FlightSim()
  const effect = createAirflow(profiles.low)
  const { position } = effect.training.geometry.attributes
  const stride = position.count / 21
  function trace() {
    effect.update(sim, camera, 2, true)
    // At the trailing edge (one chord) each line is halfway through.
    const at = (i: number) => i * stride + (stride - 2) / 2
    return [position.getY(at(1)), position.getY(at(3)), position.getY(at(14)), position.getX(at(19))]
  }
  const before = trace()
  Object.assign(sim.input, { pitch: 1, roll: 1, yaw: 1, flaps: 1 })
  assert.deepEqual(trace(), before)
  sim.actuate(3, true)
  const after = trace()
  assert.ok(after[0] < before[0] && after[1] < before[1])
  assert.ok(after[2] > before[2] && after[3] > before[3])
  assert.equal(sim.time, 0)
  assert.equal(sim.fuel, sim.initialFuel)
})

test('training uses separate paired ribbons with continuous tangents and moving highlights', () => {
  const flight = createCapture('stall')
  const effect = createAirflow(profiles.high)
  flight.advanceTo(7, effect.step)
  const sim = flight.sim
  effect.update(sim, camera, sim.time, true)
  const g = effect.training.geometry
  const { position, flowTangent, uv, color } = g.attributes
  const stride = position.count / 21
  assert.equal(g.index?.count, 21 * (stride / 2 - 1) * 6)
  assert.ok(effect.training.material.depthTest && !effect.training.material.depthWrite)
  const v = new Vector3()
  for (let i = 0; i < position.count; i += 2) {
    assert.equal(uv.getX(i), -1)
    assert.equal(uv.getX(i + 1), 1)
    assert.equal(uv.getY(i), uv.getY(i + 1))
    assert.ok(v.fromBufferAttribute(flowTangent, i).length() > 0.001)
    if (i % stride === 0 || i % stride === stride - 2) assert.equal(color.getW(i), 0)
  }
  const edges = uv.array.slice()
  effect.update(sim, camera, sim.time, true)
  assert.deepEqual(uv.array, edges)
  flight.advanceTo(7.1, effect.step)
  effect.update(sim, camera, sim.time, true)
  assert.notDeepEqual(uv.array, edges)
})

test('both exhaust jets follow power, wind and slipstream, with no fresh smoke when windmilling', () => {
  function jet(power: number, wind: number, wash: number) {
    const sim = new FlightSim()
    sim.time = DT
    sim.powerKW = power
    sim.wind.set(wind, 0, 0)
    sim.aero.propwash = wash
    const effect = createAirflow(profiles.low)
    const g = effect.mesh.geometry
    const { puff, tint } = g.attributes
    effect.update(sim, camera)
    assert.deepEqual(effect.counts, { exhaust: 2, condensation: 0 })
    assert.equal(g.instanceCount, 2)
    for (const [i, outlet] of exhaustPoints.entries()) {
      const origin = new Vector3(...outlet).applyQuaternion(sim.orientation).add(sim.position)
      assert.ok(origin.distanceTo(new Vector3().fromBufferAttribute(puff, 1 - i)) < 0.002)
    }
    const opacity = tint.getW(0)
    sim.fuel = 0
    sim.time += 0.15
    assert.ok(!sim.running && sim.surfaces.rpm > 0)
    effect.update(sim, camera)
    assert.equal(g.instanceCount, 2)
    assert.ok(tint.getW(0) < opacity)
    const pos = new Vector3().fromBufferAttribute(puff, 0)
    sim.time += 0.5
    effect.update(sim, camera)
    assert.equal(g.instanceCount, 0)
    assert.deepEqual(effect.counts, { exhaust: 0, condensation: 0 })
    return { opacity, pos }
  }
  const idle = jet(4, 0, 0)
  const full = jet(110, 6, 30)
  assert.ok(full.opacity > idle.opacity)
  assert.ok(full.pos.x - idle.pos.x > 0.8 && full.pos.z - idle.pos.z > 2)
})

test('the parked exhaust uses a disposable clock and reproduces its live window on rewind', () => {
  const sim = new FlightSim()
  sim.wind.set(4, 0, 1)
  const effect = createAirflow(profiles.balanced)
  const g = effect.mesh.geometry
  function frame(time: number) {
    effect.update(sim, camera, time)
    assert.ok(effect.counts.exhaust > 0 && !effect.counts.condensation)
    return g.attributes.puff.array.slice(0, 4 * g.instanceCount)
  }
  const jump = frame(12)
  assert.deepEqual(frame(12), jump)
  for (let t = 11; t < 12; t += 1 / 30) frame(t)
  assert.deepEqual(frame(12), jump)
  assert.equal(sim.time, 0)
  assert.equal(sim.fuel, sim.initialFuel)
})

test('bounded airflow history survives pause, launch, backward seek and skipped renders', () => {
  const flight = createCapture('approach')
  const effect = createAirflow(profiles.high)
  const g = effect.mesh.geometry
  const capacity = g.attributes.puff.count
  function frame(t: number) {
    flight.advanceTo(t, effect.step)
    effect.update(flight.sim, camera)
    assert.ok(g.instanceCount > 0 && g.instanceCount <= capacity)
    return [g.attributes.puff, g.attributes.shape, g.attributes.tint].map((a) =>
      a.array.slice(0, a.itemSize * g.instanceCount),
    )
  }
  effect.update(flight.sim, camera, 18)
  const first = frame(1)
  assert.deepEqual(frame(1), first)
  frame(4)
  for (let i = 0; i < 30; i++) frame(i / 30)
  assert.deepEqual(frame(1), first)
  effect.setDetail(0)
  assert.ok(frame(2)[0].length < first[0].length)
  assert.equal(g.attributes.puff.count, capacity)
})
