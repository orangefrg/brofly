import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler } from 'three'
import { DT, FlightSim } from '../src/simulation.ts'

function advance(sim: FlightSim, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) sim.step()
}

// Power off and controls neutral so only the air moving past the airframe differs.
function glide(speed = 43, pitch = 0.08) {
  const sim = new FlightSim(true, 0)
  sim.assists = false
  sim.wind.set(0, 0, 0)
  sim.velocity.set(0, 0, -speed)
  sim.pitch = pitch
  sim.orientation.setFromEuler(new Euler(pitch, 0, 0))
  sim.input.gear = sim.surfaces.gear = 0
  sim.input.flaps = sim.surfaces.flaps = 0
  sim.input.throttle = sim.surfaces.rpm = sim.surfaces.elevator = 0
  return sim
}

function response(x: number, y: number, z: number) {
  const sim = glide()
  sim.wind.set(x, y, z)
  advance(sim, 0.25)
  return sim
}

test('updrafts and downdrafts change angle of attack and vertical speed', () => {
  const up = response(0, 3, 0)
  const down = response(0, -3, 0)
  assert.ok(up.alpha > down.alpha)
  assert.ok(up.velocity.y > 0 && down.velocity.y < 0)
})

test('headwind raises indicated speed and lift, crosswind causes drift and yaw into wind', () => {
  const head = response(0, 0, 5)
  const tail = response(0, 0, -5)
  assert.ok(head.ias > tail.ias + 15)
  assert.ok(head.velocity.y > tail.velocity.y)

  const cross = response(4, 0, 0)
  assert.ok(cross.beta < 0 && cross.velocity.x > 0 && cross.yawRate < 0)
})

test('gusts change airspeed and turbulence induces roll even at spin practice altitude', () => {
  function practice(gusts: number, turbulence: number) {
    const sim = new FlightSim(false, 1, true)
    sim.assists = false
    sim.weather.gusts = gusts
    sim.weather.turbulence = turbulence
    advance(sim, 0.2)
    return sim
  }
  const calm = practice(0, 0)
  const gust = practice(1, 0)
  const rough = practice(0, 1)
  assert.ok(gust.localWind.distanceTo(calm.localWind) > 1 && Math.abs(gust.ias - calm.ias) > 1)
  assert.ok(Math.abs(rough.localWind.y) > 0.1)
  assert.ok(Math.abs(rough.rollRate - calm.rollRate) > 0.05)
})

test('a gust missing the fuselage stalls just the exposed wing and rolls the aircraft toward it', () => {
  for (const side of [-1, 1]) {
    const sim = glide(32, 0.19)
    // Ramp from still air at 1 m outboard to an 8 m/s updraft at 3 m.
    sim.weather.sample = (x, _y, _z, _time, _base, out) =>
      out.set(0, 8 * Math.max(0, Math.min(1, (side * x - 1) / 2)), 0)
    advance(sim, 0.2)
    assert.equal(sim.localWind.y, 0)
    assert.ok(sim.sections.some((s) => s.side === side && s.wind.y > 0 && s.stalled))
    assert.ok(sim.sections.every((s) => s.side === side || (!s.stalled && s.wind.y === 0)))
    assert.ok(sim.stall && side * sim.rollRate > 0.05 && side * sim.bank > 0)
  }
})

test('practice approach through a microburst warns, sinks and loses airspeed on exit', () => {
  const sim = new FlightSim(true)
  sim.weather.mode = 'microburst'
  advance(sim, 1)
  assert.ok(!sim.shear && sim.canSkip)

  advance(sim, 35)
  assert.ok(sim.localWind.z > sim.wind.z + 3 && sim.shear && !sim.canSkip)
  const entrySpeed = sim.ias

  advance(sim, 9)
  assert.ok(sim.localWind.y < -3 && sim.velocity.y < -4)
  advance(sim, 11)
  assert.equal(sim.end, null)
  assert.ok(sim.localWind.z < 0 && sim.ias < entrySpeed - 10)
})
