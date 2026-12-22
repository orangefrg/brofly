import assert from 'node:assert/strict'
import test from 'node:test'
import { FlightMotion } from '../src/flight-motion.ts'
import { DT, FlightSim } from '../src/simulation.ts'

function runUp() {
  const sim = new FlightSim()
  sim.input.brake = 1
  sim.wind.set(0, 0, 0)
  function advance(seconds: number) {
    for (let i = 0; i < Math.round(seconds / DT); i++) sim.step()
    assert.ok(sim.grounded && Math.abs(sim.velocity.z) < 0.01)
    const { driveTorque, powerKW, thrust, propwash } = sim
    return {
      driveTorque,
      powerKW,
      rpm: sim.surfaces.rpm,
      thrust,
      propwash,
      swirl: sim.aero.rudder.swirl,
    }
  }
  return { sim, advance }
}

test('shaft power, torque, RPM, thrust, axial wash and swirl lag throttle steps', () => {
  const { sim, advance } = runUp()
  const idle = advance(2)
  sim.input.throttle = 1
  const opening = advance(DT)
  const rising = advance(0.15)
  const full = advance(5)
  sim.input.throttle = 0
  const closing = advance(DT)
  const falling = advance(0.15)
  const settled = advance(5)
  for (const key of ['driveTorque', 'powerKW', 'rpm', 'thrust', 'propwash', 'swirl'] as const) {
    const midpoint = (idle[key] + full[key]) / 2
    assert.ok(opening[key] < midpoint && closing[key] > midpoint, key)
    assert.ok(opening[key] < rising[key] && rising[key] < full[key], key)
    assert.ok(closing[key] > falling[key] && falling[key] > settled[key], key)
  }
})

test('takeoff assist counters left yaw with rudder and leaves steering to the pilot', () => {
  function roll(assists: boolean) {
    const sim = new FlightSim()
    sim.wind.set(0, 0, 0)
    sim.assists = assists
    sim.input.throttle = 1
    for (let i = 0; i < 8 / DT; i++) sim.step()
    assert.ok(sim.grounded && sim.aero.rudder.swirl > 0)
    assert.equal(sim.surfaces.steering, 0)
    return sim
  }
  const manual = roll(false)
  const assisted = roll(true)
  assert.equal(manual.surfaces.rudder, 0)
  assert.ok(manual.heading < 0 && manual.position.x < -1)
  assert.ok(assisted.surfaces.rudder > 0 && Math.abs(assisted.position.x) < 0.5)
  assisted.input.yaw = -0.25
  for (let i = 0; i < 0.25 / DT; i++) assisted.step()
  assert.equal(assisted.surfaces.rudder, -0.25)
  assert.equal(assisted.surfaces.steering, -0.25)
})

test('the visible prop turns clockwise at shaft speed while the throttle opens', () => {
  const { sim, advance } = runUp()
  const motion = new FlightMotion()
  sim.input.throttle = 1
  let phase = 0
  for (let i = 0; i < 1 / DT; i++) {
    const { rpm } = advance(DT)
    motion.advance(sim)
    phase -= (rpm * DT * Math.PI) / 30
    assert.ok(Math.abs(Math.sin(motion.phase) - Math.sin(phase)) < 1e-8)
    assert.ok(Math.abs(Math.cos(motion.phase) - Math.cos(phase)) < 1e-8)
  }
})

test('propwash strengthens with shaft speed and falls off toward both wing and stabilizer tips', () => {
  const { sim, advance } = runUp()
  sim.input.throttle = 0.5
  advance(5)
  const roots = []
  for (const sections of [sim.sections, sim.aero.tailSections]) {
    for (const side of [-1, 1]) {
      const strips = sections.filter((s) => s.side === side)
      const root = strips[0]
      const tip = strips.at(-1)!
      assert.ok(root.propwash > tip.propwash && root.speed > tip.speed)
      roots.push({ root, wash: root.propwash })
    }
  }
  sim.input.throttle = 1
  advance(5)
  for (const { root, wash } of roots) assert.ok(root.propwash > wash)
  const flap = sim.aero.panels.find((p) => p.kind === 'flap')!
  const aileron = sim.aero.panels.find((p) => p.kind === 'aileron')!
  assert.ok(flap.propwash > 0 && flap.propwash < sim.sections[0].propwash)
  assert.equal(aileron.propwash, 0)
})

// Hold thrust and the wind field fixed so the moment differences isolate
// shaft reaction and gyroscopic precession from the aerodynamic damping.
test('clockwise shaft torque rolls left and rotating the prop axis couples pitch and yaw', () => {
  function moment(rpm: number, torque: number, pitch: number, yaw: number) {
    const sim = new FlightSim(false, 1, true)
    sim.orientation.identity()
    sim.wind.set(0, 0, 0)
    sim.velocity.set(0, 0, -30)
    sim.airspeed = 30
    sim.omega.set(pitch, -yaw, 0)
    sim.surfaces.rpm = rpm
    sim.driveTorque = torque
    sim.aero.evaluate(sim, sim.orientation, sim.velocity, 1.225, 0, DT)
    return sim.aero.moment
  }
  const reaction = moment(2000, 300, 0, 0).sub(moment(0, 0, 0, 0))
  assert.ok(Math.abs(reaction.z - 300) < 1e-8)
  assert.equal(reaction.x, 0)
  assert.equal(reaction.y, 0)
  for (const sign of [-1, 1]) {
    // The prop retains angular momentum even when the engine is off.
    const pitch = (rpm: number) => moment(rpm, 0, sign, 0).sub(moment(0, 0, sign, 0))
    const yaw = moment(2000, 0, 0, sign).sub(moment(0, 0, 0, sign))
    const pull = pitch(2000)
    assert.ok(sign * pull.y < 0 && sign * yaw.x < 0)
    assert.ok(Math.abs(pull.y - yaw.x) < 1e-8)
    assert.ok(Math.abs(pull.y - 2 * pitch(1000).y) < 1e-8)
    assert.equal(pull.x, 0)
    assert.equal(yaw.y, 0)
    assert.equal(pull.z, 0)
    assert.equal(yaw.z, 0)
  }
})
