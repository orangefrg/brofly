import test from 'node:test'
import assert from 'node:assert/strict'
import { DT, FlightSim } from '../src/simulation.ts'

function advance(s: FlightSim, seconds: number) {
  for (let j = 0; j < Math.round(seconds / DT); j++) s.step()
}
test('each trim shifts the corresponding neutral, preserving both control stops and nosewheel steering', () => {
  const s = new FlightSim()
  s.setTrim('pitch', -2)
  s.setTrim('roll', 0.5)
  s.setTrim('yaw', 1)
  s.setTrim('roll', NaN)
  assert.deepEqual(s.trim, { pitch: -1, roll: 0.5, yaw: 1 })
  s.actuate(1, true)
  assert.equal(s.surfaces.elevator, -0.32)
  assert.equal(s.surfaces.aileron, 0.1)
  assert.equal(s.surfaces.rudder, 0.22)
  assert.equal(s.surfaces.steering, 0)
  for (const sign of [-1, 1]) {
    Object.assign(s.input, { pitch: sign, roll: sign, yaw: sign })
    s.actuate(1, true)
    for (const key of ['elevator', 'aileron', 'rudder', 'steering'] as const)
      assert.equal(s.surfaces[key], sign)
  }
  s.resetTrim()
  assert.deepEqual(s.trim, { pitch: 0, roll: 0, yaw: 0 })
  assert.equal(s.input.pitch, 1)
})

test('trim changes actual airborne moments in both manual and assisted flight', () => {
  for (const assists of [true, false]) {
    function flight() {
      const s = new FlightSim(false, 1, true)
      s.assists = assists
      advance(s, 1)
      return s
    }
    for (const [axis, rate] of [
      ['pitch', 'pitchRate'],
      ['roll', 'rollRate'],
      ['yaw', 'yawRate'],
    ] as const) {
      const left = flight(),
        right = flight()
      left.setTrim(axis, -0.35)
      right.setTrim(axis, 0.35)
      advance(left, 0.35)
      advance(right, 0.35)
      assert.ok(right[rate] > left[rate] + 0.01, axis)
      assert.equal(left.input[axis], 0)
      assert.equal(right.input[axis], 0)
    }
  }
})

test('nonzero pitch trim suspends automatic corrections until centered', () => {
  const sim = new FlightSim(false, 1, true)
  advance(sim, 3)
  sim.setTrim('pitch', 0.15)
  advance(sim, 0.3)
  const pitch = sim.surfaces.elevator
  sim.input.throttle = 0
  advance(sim, 1)
  assert.equal(sim.surfaces.elevator, pitch)
  sim.resetTrim()
  advance(sim, 0.5)
  assert.ok(sim.surfaces.elevator < pitch - 0.03)
})
