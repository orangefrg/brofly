import test from 'node:test'
import assert from 'node:assert/strict'
import { DT, FlightSim, groundAt } from '../src/simulation.ts'
import { wheelPoints } from '../src/gear.ts'
import { guide } from '../src/guidance.ts'

test('wet and flooded pavement progressively extend a full-brake landing roll', () => {
  function rollout(rain: number) {
    // Same still-air touchdown at 30 m/s with idle power and full spoilers.
    const s = new FlightSim(true)
    s.weather.rain = rain
    s.assists = false
    s.wind.set(0, 0, 0)
    s.pitch = 0
    s.orientation.identity()
    const start = -120
    s.position.set(0, groundAt(0, start) - wheelPoints[0][1] + 0.003, start)
    s.velocity.set(0, -1, -30)
    Object.assign(s.input, { throttle: 0, spoilers: 1, brake: 1 })
    let aquaplaned = false
    while (!s.end && s.time < 40) {
      s.step()
      aquaplaned ||= s.gearState.aquaplaning
    }
    assert.equal(s.end?.title, 'Arrived')
    assert.equal(s.gearState.aquaplaning, false)
    assert.ok(Math.abs(s.position.x) < 2)
    assert.ok(Math.abs(s.gearState.rolloutDistance - (start - s.position.z)) < 1)
    assert.equal(s.gearState.aquaplaneDistance > 0, aquaplaned)
    return { distance: start - s.position.z, aquaplaned }
  }
  const dry = rollout(0)
  const wet = rollout(0.5)
  const flooded = rollout(1)
  assert.ok(wet.distance > 1.2 * dry.distance && flooded.distance > 1.3 * wet.distance)
  assert.ok(!dry.aquaplaned && !wet.aquaplaned && flooded.aquaplaned)
})

test('a stationary main planes before a rolling tire at the same ground speed, regardless of airspeed', () => {
  const s = new FlightSim()
  const gear = s.gearState
  s.weather.rain = 1
  s.velocity.set(0, 0, -22)
  const [left, right] = gear.wheels
  right.omega = 22 / right.radius
  s.wind.set(0, 0, -22)
  s.ias = 0
  gear.evaluate(s, DT)
  assert.equal(left.aquaplaning, 1)
  assert.equal(left.omega, 0)
  assert.equal(left.skid, 0)
  assert.equal(right.aquaplaning, 0)
  assert.equal(guide(s, false)[0], 'Aquaplaning')
  s.weather.rain = 0
  gear.evaluate(s, DT)
  assert.ok(!gear.aquaplaning && left.omega > 0)
  assert.equal(guide(s, false)[0], 'Takeoff')
})

// Keep the airframe fixed to isolate the tires from lift and weight transfer.
function probe(s: FlightSim, speed: number, side = 0) {
  s.velocity.set(side, 0, -speed)
  for (const w of s.gearState.wheels) w.omega = s.input.brake && !w.nose ? 0 : speed / w.radius
  for (let i = 0; i < 0.5 / DT; i++) s.gearState.evaluate(s, DT)
}

test('braking and cornering grip return as the tires slow in standing water', () => {
  for (const brake of [0, 1]) {
    const s = new FlightSim()
    s.weather.rain = 1
    s.input.brake = brake
    // Either lock the mains straight ahead or slide sideways with rolling tires.
    const side = brake ? 0 : 4
    const main = s.gearState.wheels[0]
    const grip = () => -(brake ? main.longitudinal : main.lateral) / main.load
    probe(s, 32, side)
    assert.ok(s.gearState.aquaplaning && main.aquaplaning > 0)
    const fast = grip()
    probe(s, 8, side)
    assert.ok(!s.gearState.aquaplaning && main.aquaplaning < 0.01)
    assert.ok(fast >= 0 && fast < 0.75 * grip())
  }
})

test('only loaded pavement tires aquaplane at the runway edge and the effect clears at liftoff', () => {
  const s = new FlightSim()
  s.weather.rain = 1
  s.input.brake = 1
  // Hold both mains down across the small step from asphalt to grass.
  s.position.set(16, 1.34, -120)
  probe(s, 32)
  const [left, right] = s.gearState.wheels
  assert.ok(left.paved && left.load > 0 && left.aquaplaning > 0)
  assert.ok(!right.paved && right.load > 0 && right.aquaplaning === 0)
  s.position.y += 10
  s.gearState.evaluate(s, DT)
  assert.equal(s.gearState.aquaplaning, false)
  assert.ok(s.gearState.wheels.every((w) => w.aquaplaning === 0))
  assert.equal(s.gearState.force.length(), 0)
})
