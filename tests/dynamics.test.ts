import test from 'node:test'
import assert from 'node:assert/strict'
import { DT, FlightSim, groundAt } from '../src/simulation.ts'

function advance(sim: FlightSim, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) sim.step()
}

function airborne(fuel = 1) {
  const sim = new FlightSim(true, fuel)
  sim.position.y = 900
  sim.velocity.set(0, 0, -52)
  sim.input.gear = sim.surfaces.gear = 0
  sim.input.flaps = sim.surfaces.flaps = 0
  sim.input.throttle = 0.65
  return sim
}

test('warning precedes the stall, sustained pull produces sink, releasing restores flight', () => {
  const sim = airborne()
  sim.input.pitch = 1
  let warned = false
  for (let i = 0; i < 30 / DT; i++) {
    sim.step()
    if (sim.stall) assert.ok(warned, 'expected an earlier stall warning')
    if (sim.warning) warned = true
    if (sim.stall && sim.velocity.y < -4) break
  }
  assert.ok(sim.stall && sim.velocity.y < -4)
  const stallSpeed = sim.ias
  sim.input.pitch = 0
  advance(sim, 14)
  assert.equal(sim.end, null)
  assert.ok(!sim.stall && !sim.warning && sim.ias > stallSpeed)
  assert.ok(Math.abs(sim.velocity.y) < 1)
})

test('manual opposite rudder overrides turn coordination until release', () => {
  const sim = airborne()
  // Use a shallow input throughout the turn. Full travel can roll through inverted.
  sim.input.roll = 0.25
  advance(sim, 5)
  assert.ok(sim.bank > 0.3 && sim.heading > 0 && sim.surfaces.rudder > 0)
  assert.ok(Math.abs(sim.beta) < 0.02)
  sim.input.yaw = -0.5
  advance(sim, 1)
  assert.ok(Math.abs(sim.surfaces.rudder + 0.5) < 0.01)
  assert.ok(Math.abs(sim.beta) > 0.1)
  sim.input.yaw = 0
  advance(sim, 3)
  assert.ok(sim.surfaces.rudder > 0 && Math.abs(sim.beta) < 0.02)
})

test('8 m/s of headwind costs 80 m in ten seconds at equal airspeed', () => {
  const calm = airborne(),
    headwind = airborne()
  calm.wind.z = 0
  headwind.wind.z = 8
  headwind.velocity.z += 8
  advance(calm, 10)
  advance(headwind, 10)
  assert.ok(Math.abs(headwind.position.z - calm.position.z - 80) < 0.01)
  assert.ok(Math.abs(headwind.ias - calm.ias) < 0.01)
  assert.ok(Math.abs(headwind.position.y - calm.position.y) < 0.01)
})

test('fixed-pitch RPM spools up, rises with forward speed, and fuel flow reduces mass', () => {
  const sim = new FlightSim()
  assert.equal(sim.mass, 1050)
  assert.equal(new FlightSim(false, 0.25).mass, 960)
  const idle = sim.surfaces.rpm
  sim.input.throttle = sim.input.brake = 1
  advance(sim, 0.25)
  const spool = sim.surfaces.rpm
  advance(sim, 4)
  const stationary = sim.surfaces.rpm
  assert.ok(idle < spool && spool < stationary)
  assert.ok(Math.abs(sim.velocity.z) < 0.01)
  const mass = sim.mass
  sim.input.brake = 0
  let burned = 0
  for (let i = 0; i < 8 / DT; i++) {
    sim.step()
    burned += (sim.flow * DT) / 3600
  }
  assert.ok(sim.velocity.z < -10 && sim.surfaces.rpm > stationary)
  assert.ok(burned > 0 && Math.abs(mass - sim.mass - burned) < 1e-8)
})

test('an empty tank cuts combustion and leaves a windmilling glide', () => {
  const sim = airborne(0.00001)
  sim.input.throttle = 1
  advance(sim, 30)
  assert.equal(sim.running, false)
  assert.equal(sim.flow, 0)
  assert.equal(sim.mass, 930)
  assert.ok(sim.surfaces.rpm > 0 && sim.surfaces.rpm < 1500)
  assert.ok(sim.ias > 50 && sim.velocity.y < -1 && sim.velocity.y > -6)
  assert.ok(!sim.stall && !sim.grounded && !sim.end)
})

test('gear cannot retract on the ground or support the aircraft during transit', () => {
  const parked = new FlightSim()
  assert.equal(parked.toggleGear(), false)
  assert.equal(parked.input.gear, 1)
  const sim = airborne()
  assert.equal(sim.toggleGear(), true)
  advance(sim, 1)
  assert.ok(sim.surfaces.gear > 0 && sim.surfaces.gear < 1)
  assert.equal(sim.wheels, false)
  advance(sim, 3)
  assert.equal(sim.wheels, true)
  assert.equal(sim.toggleGear(), true)
  advance(sim, 4)
  assert.equal(sim.surfaces.gear, 0)
})

function touchdown(sink: number, gear = 1, lateral = 0) {
  const sim = new FlightSim(true)
  sim.position.set(0, groundAt(0, -120) + (gear === 1 ? 1.35 : 0.58) + 0.003, -120)
  sim.velocity.set(lateral, -sink, -28)
  sim.orientation.identity()
  sim.surfaces.gear = gear
  sim.input.gear = gear === 0 ? 0 : 1
  sim.input.throttle = 0
  sim.input.brake = sim.input.spoilers = 1
  return sim
}

for (const [sink, gear, lateral, outcome] of [
  [1, 1, 0, 'Arrived'],
  [3, 1, 0, 'Hard landing'],
  [5, 1, 0, 'Gear failure'],
  [1, 0, 0, 'Belly landing'],
  [1, 0.8, 0, 'Belly landing'],
  [9, 1, 0, 'Crash'],
  [1, 1, 8, 'Gear failure'],
  [1, 1, 14, 'Crash'],
] as const) {
  test(`touchdown at ${sink} m/s down, ${lateral} m/s sideways, gear ${gear} → ${outcome}`, () => {
    const sim = touchdown(sink, gear, lateral)
    sim.step()
    assert.ok(Math.abs(sim.impact - sink) < 0.1)
    const damaged = outcome === 'Gear failure' || outcome === 'Belly landing'
    assert.equal(sim.damage, damaged ? outcome : null)
    assert.equal(sim.running, !damaged)
    if (outcome !== 'Crash') {
      assert.equal(sim.end, null)
      advance(sim, 15)
      assert.equal(sim.velocity.length(), 0)
    }
    assert.equal(sim.end?.title, outcome)
  })
}

test('crossing the runway threshold does not add pavement thickness to vertical impact speed', () => {
  const sim = touchdown(1)
  // Nosewheel moves from grass to the 55 mm pavement overlay in a single step.
  sim.position.set(0, 1.38, 2.1)
  sim.step()
  assert.ok(sim.grounded && sim.wheels)
  assert.ok(Math.abs(sim.impact - 1) < 0.1)
  assert.equal(sim.end, null)
})

test('control check before takeoff animates surfaces without moving or consuming fuel', () => {
  const sim = new FlightSim()
  const start = sim.position.clone()
  Object.assign(sim.input, { flaps: 1, spoilers: 1, roll: 0.45, pitch: 0.33, yaw: -0.6 })
  sim.actuate(0.1, true)
  assert.ok(sim.surfaces.flaps > 0.5 && sim.surfaces.flaps < 1)
  assert.ok(sim.surfaces.spoilers > 0 && sim.surfaces.spoilers < 1)
  sim.actuate(2, true)
  assert.deepEqual(sim.surfaces, {
    flaps: 1,
    gear: 1,
    spoilers: 1,
    elevator: 0.33,
    aileron: 0.45,
    rudder: -0.6,
    steering: -0.6,
    rpm: 740,
  })
  assert.ok(start.equals(sim.position))
  assert.equal(sim.time, 0)
  assert.equal(sim.fuel, 120)
})

test('more weight requires a longer takeoff roll', () => {
  function roll(fuel: number) {
    const sim = new FlightSim(false, fuel)
    const start = sim.position.z
    sim.input.throttle = 1
    for (let j = 0; j < 30 / DT && sim.grounded; j++) {
      if (sim.ias > 55) sim.input.pitch = 0.52
      sim.step()
    }
    assert.ok(!sim.grounded)
    return start - sim.position.z
  }
  assert.ok(roll(1) > roll(0.25) + 10)
})
