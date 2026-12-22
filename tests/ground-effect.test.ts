import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler } from 'three'
import { groundEffectAt } from '../src/aerodynamics.ts'
import { DEG, DT, FlightSim, groundAt, KT } from '../src/simulation.ts'

test('induced drag relief follows wing height divided by span', () => {
  for (const [spanFraction, reduction] of [
    [0.1, 0.476],
    [0.25, 0.235],
    [1, 0.014],
  ]) {
    assert.ok(Math.abs(groundEffectAt(11 * spanFraction) - reduction) < 0.01)
  }
  assert.equal(groundEffectAt(30), 0)
  assert.ok(groundEffectAt(0) < 1)
})

// Keep density, speed and attitude fixed to isolate proximity to the runway.
function loads(height: number, bank = 0, alpha = 4, speed = 60) {
  const s = new FlightSim(true)
  s.wind.set(0, 0, 0)
  s.position.set(0, groundAt(0, -200) + 1.35 + height, -200)
  s.orientation.setFromEuler(new Euler(alpha / DEG, 0, -bank / DEG, 'YXZ'))
  s.airspeed = speed / KT
  s.velocity.set(0, 0, -s.airspeed)
  const inverse = s.orientation.clone().invert()
  const local = s.velocity.clone().applyQuaternion(inverse)
  s.alpha = alpha / DEG
  for (let n = 0; n < 1 / DT; n++) s.aero.evaluate(s, inverse, local, 1.225, 0, DT)
  return s.aero
}

test('approach near the runway produces more lift and less drag without lifting a stopped or stalled wing', () => {
  const low = loads(0.1),
    high = loads(30)
  const total = (w: typeof low, key: 'lift' | 'drag') => w.sections.reduce((sum, p) => sum + p[key], 0)
  const liftRatio = total(low, 'lift') / total(high, 'lift')
  assert.ok(liftRatio > 1.04 && liftRatio < 1.15)
  assert.ok(total(low, 'drag') < 0.9 * total(high, 'drag'))
  assert.equal(loads(0.1, 0, 4, 0).force.length(), 0)
  const stalled = loads(0.1, 0, 27)
  assert.ok(stalled.separated > 0.98)
  assert.ok(Math.abs(total(stalled, 'lift') - total(loads(30, 0, 27), 'lift')) < 1)
})

test('the low wing in a shallow bank sees more ground effect, mirrored left to right', () => {
  for (const sign of [-1, 1]) {
    const low = loads(1, sign * 12, 0)
    const tip = low.sections[sign > 0 ? 11 : 5],
      other = low.sections[sign > 0 ? 5 : 11]
    assert.ok(tip.groundEffect > other.groundEffect + 0.15)
    assert.ok(tip.lift > other.lift && low.moment.z * sign > 0)
  }
})

test('the practice approach floats and settles at fixed power and fixed deflections', () => {
  const s = new FlightSim(true)
  while (s.height > 10 && !s.end && s.time < 120) s.step()
  assert.ok(!s.end && s.height <= 10)
  // Hold the last trimmed approach settings. No flare, no further assist input.
  s.assists = false
  Object.assign(s.input, {
    pitch: s.surfaces.elevator,
    roll: s.surfaces.aileron,
    yaw: s.surfaces.rudder,
  })
  const z = s.position.z
  for (let n = 0; n < 12 / DT && !s.touchdown; n++) s.step()
  assert.ok(s.touchdown && !s.end)
  const distance = z - s.position.z
  assert.ok(distance > 210 && distance < 260)
  assert.ok(s.impact > 0 && s.impact < 1)
})
