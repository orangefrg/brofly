import assert from 'node:assert/strict'
import test from 'node:test'
import type { Vector3 } from 'three'
import { DEG, DT, FlightSim } from '../src/simulation.ts'

// Freeze the airframe in axial flow, with no engine torque or gyroscopic moment.
function windTunnel() {
  const sim = new FlightSim(false, 1, true)
  sim.orientation.identity()
  sim.wind.set(0, 0, 0)
  sim.velocity.set(0, 0, -30)
  sim.airspeed = 30
  sim.driveTorque = sim.surfaces.rpm = sim.surfaces.elevator = 0
  const { aero } = sim
  function sample(steps = 1, thrust = 0) {
    for (let i = 0; i < steps; i++) aero.evaluate(sim, sim.orientation, sim.velocity, 1.225, thrust, DT)
  }
  function gust(offset: Vector3, speed: number) {
    const p = offset.clone().add(sim.position)
    sim.weather.sample = (x, y, z, _time, _base, out) =>
      out.set(Math.hypot(x - p.x, y - p.y, z - p.z) < 0.01 ? speed : 0, 0, 0)
  }
  return { sim, aero, sample, gust }
}

test('three tapered fin strips and one rudder share the reference area and sample local propwash', () => {
  const { aero, sample } = windTunnel()
  const { finSections, rudder } = aero
  assert.equal(finSections.length, 3)
  const [base, middle, tip] = finSections
  assert.ok(base.offset.y < middle.offset.y && middle.offset.y < tip.offset.y)
  assert.ok(base.area > middle.area && middle.area > tip.area)
  const fixed = finSections.reduce((sum, s) => sum + s.fixedArea, 0)
  assert.ok(Math.abs(fixed + rudder.area - 1.94) < 1e-8)
  assert.ok(Math.abs(rudder.area - 1.94 / 4) < 1e-8)
  sample(1, 1800)
  assert.ok(base.propwash > middle.propwash && middle.propwash > tip.propwash)
  assert.ok(base.speed > middle.speed && middle.speed > tip.speed)
  assert.ok(rudder.propwash > 0 && rudder.speed > 30)
})

test('propeller swirl pushes the tail right at zero angle of attack and right rudder opposes it', () => {
  const { sim, aero, sample } = windTunnel()
  sim.surfaces.rpm = 2200
  sim.alpha = 0
  sim.omega.set(0, 0, 0)
  sample(1, 1800)
  const [base, middle, tip] = aero.finSections
  assert.ok(base.swirl > tip.swirl && middle.swirl > tip.swirl && tip.swirl >= 0)
  assert.ok(aero.rudder.swirl > 0 && aero.force.x > 0 && aero.moment.y > 0)
  sim.surfaces.rudder = 1
  sample(1, 1800)
  assert.ok(aero.moment.y < 0)
  sim.surfaces.rudder = 0
  for (const thrust of [0, -300]) {
    sample(1, thrust)
    assert.ok([...aero.finSections, aero.rudder].every((s) => s.swirl === 0))
    assert.ok(Math.abs(aero.moment.y) < 1e-8)
  }
})

test('at fixed thrust the swirl depends on shaft speed and weakens as airspeed rises', () => {
  const { sim, aero, sample } = windTunnel()
  sample(1, 1800)
  assert.equal(aero.rudder.swirl, 0)
  assert.ok(aero.rudder.propwash > 0)
  sim.surfaces.rpm = 2200
  sample(1, 1800)
  const slow = aero.rudder.swirl
  sim.velocity.z = -60
  sim.airspeed = 60
  sample(1, 1800)
  assert.ok(aero.rudder.swirl > 0 && aero.rudder.swirl < slow)
})

test('opposing local wind cancels swirl on the fin and rudder while axial propwash remains', () => {
  const { sim, aero, sample } = windTunnel()
  sim.surfaces.rpm = 2200
  sample(1, 1800)
  const tail = [...aero.finSections, aero.rudder]
  const counterflow = tail.map((s) => ({ point: s.offset.clone().add(sim.position), x: -s.swirl }))
  sim.weather.sample = (x, y, z, _time, _base, out) => {
    const wind = counterflow.find(({ point: p }) => Math.hypot(x - p.x, y - p.y, z - p.z) < 0.01)
    return out.set(wind?.x ?? 0, 0, 0)
  }
  sample(1, 1800)
  assert.ok(tail.every((s) => Math.abs(s.lift) < 1e-8))
  assert.ok(aero.rudder.propwash > 0 && Math.abs(aero.moment.y) < 1e-8)
})

test('a crosswind at the fin tip produces yaw and roll, then local separation without a wing stall', () => {
  const { aero, gust, sample } = windTunnel()
  const [base, middle, tip] = aero.finSections
  sample()
  gust(tip.offset, 40)
  sample()
  const initial = tip.separation
  assert.ok(aero.force.x > 0 && aero.moment.y > 0 && aero.moment.z < 0)
  sample(120)
  assert.ok(tip.stalled && tip.separation > initial)
  assert.ok([base, middle, aero.rudder].every((s) => !s.stalled && s.wind.x === 0))
  assert.equal(aero.stalledArea, 0)
  assert.equal(aero.separated, 0)
  gust(tip.offset, 0)
  sample()
  assert.ok(tip.stalled)
  sample(120)
  assert.ok(!tip.stalled && tip.separation < 0.01)
})

test('rudder travel and side force reverse with the pedals, and the neutral fin damps yaw', () => {
  for (const sign of [-1, 1]) {
    const { sim, aero, sample, gust } = windTunnel()
    const { rudder } = aero
    sim.surfaces.rudder = sign
    sample()
    assert.ok(Math.abs(rudder.deflection * DEG - sign * 28) < 1e-8)
    assert.ok(sign * rudder.offset.x > 0 && sign * rudder.lift > 0)
    assert.ok(sign * aero.force.x < 0 && sign * aero.moment.y < 0)
    const yaw = aero.moment.y
    gust(rudder.offset, 4)
    sample()
    assert.ok(rudder.wind.x === 4 && aero.moment.y > yaw)
    assert.ok(aero.finSections.every((s) => s.wind.x === 0))
    sim.surfaces.rudder = 0
    gust(rudder.offset, 0)
    sim.omega.y = sign * 0.4
    sample()
    assert.ok(sim.omega.y * aero.moment.y < 0)
  }
})
