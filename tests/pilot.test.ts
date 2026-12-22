import test from 'node:test'
import assert from 'node:assert/strict'
import { analogResponse, keyboardResponse, PilotKeys } from '../src/pilot.ts'

test('pull starts gently, averages 16% over one second and reaches full by two seconds', () => {
  const keys = new PilotKeys()
  keys.press('ArrowDown')
  assert.equal(keys.sample('pitch', 0), 0.09)
  let sum = 0
  for (let tick = 1; tick <= 120; tick++) {
    const input = keys.sample('pitch', 1 / 120)
    sum += input
    if (tick === 96) assert.ok(Math.abs(input - 0.2) < 0.005)
    if (tick === 120) assert.ok(Math.abs(input - 0.25) < 0.005)
  }
  assert.ok(Math.abs(sum / 120 - 0.16) < 0.005)
  assert.equal(keys.sample('pitch', 1), 1)
})

for (const [axis, positive, negative, tap, duration] of [
  ['pitch', 'ArrowDown', 'ArrowUp', 0.09, 2],
  ['roll', 'ArrowRight', 'ArrowLeft', 0.125, 1.3],
  ['yaw', 'KeyD', 'KeyA', 0.035, 1.5],
] as const) {
  test(`${axis} is symmetric, reaches full travel and resets after a release`, () => {
    const keys = new PilotKeys()
    for (const code of [positive, negative]) {
      const sign = code === positive ? 1 : -1
      keys.press(code)
      assert.equal(keys.sample(axis, 0), sign * tap)
      let previous: number = tap
      for (let i = 1; i <= 120; i++) {
        const amount = sign * keys.sample(axis, duration / 120)
        assert.ok(amount > previous && amount <= 1)
        previous = amount
      }
      assert.ok(Math.abs(previous - 1) < 1e-10)
      assert.equal(keys.sample(axis, 2), sign)
      keys.release(code)
      keys.press(code)
      assert.equal(keys.sample(axis, 0), sign * tap)
      keys.release(code)
      assert.equal(keys.sample(axis, 0), 0)
    }
  })
}

test('Shift gives immediate full authority, opposite keys cancel, pause clears every axis', () => {
  const keys = new PilotKeys()
  for (const code of ['ShiftRight', 'ArrowUp', 'ArrowRight', 'KeyA', 'KeyW', 'Space']) keys.press(code)
  assert.equal(keys.sample('pitch', 0), -1)
  assert.equal(keys.sample('roll', 0), 1)
  assert.equal(keys.sample('yaw', 0), -1)
  assert.equal(keys.throttleDirection, 1)
  assert.equal(keys.brake, true)
  keys.release('ShiftRight')
  assert.equal(keys.sample('roll', 1), keyboardResponse('roll', 1))
  keys.press('ArrowLeft')
  assert.equal(keys.sample('roll', 0.1), 0)
  keys.release('ArrowLeft')
  assert.equal(keys.sample('roll', 0), 0.125)
  keys.clear()
  assert.equal(keys.sample('pitch', 1), 0)
  assert.equal(keys.sample('roll', 1), 0)
  assert.equal(keys.sample('yaw', 1), 0)
  assert.equal(keys.throttleDirection, 0)
  assert.equal(keys.brake, false)
})

test('analog inputs have a dead zone, a gentle midpoint and full authority at any sensitivity', () => {
  for (const dead of [0.1, 0.135, 0.19]) {
    const midpoint = analogResponse(0.5, dead)
    assert.ok(Math.abs(midpoint - 0.2) < 0.025)
    assert.ok(analogResponse(0.5, dead, 0.6) < midpoint)
    assert.ok(analogResponse(0.5, dead, 1.45) > midpoint)
    for (const sensitivity of [0.6, 1, 1.45]) {
      for (const sign of [-1, 1]) {
        assert.equal(analogResponse(sign * dead, dead, sensitivity), 0)
        assert.equal(analogResponse(sign, dead, sensitivity), sign)
        assert.equal(analogResponse(sign * 2, dead, sensitivity), sign)
      }
    }
  }
})

test('a brief rudder tap commands a small correction and a hold still reaches the stops', () => {
  const keys = new PilotKeys()
  keys.press('KeyA')
  assert.ok(Math.abs(keys.sample('yaw', 0.1)) < 0.06)
  assert.ok(Math.abs(keys.sample('yaw', 0.4)) < 0.2)
  assert.equal(keys.sample('yaw', 1), -1)
  keys.release('KeyA')
  assert.equal(keys.sample('yaw', 0.01), 0)
})

test('trim chords adjust once per tap and repeat on the clock without steering', () => {
  for (const modifier of ['ControlLeft', 'KeyT']) {
    const keys = new PilotKeys()
    const trim = { pitch: 0, roll: 0, yaw: 0 }
    const adjust = (axis: keyof typeof trim, direction: number) => {
      trim[axis] += direction
    }
    keys.press(modifier)
    for (const code of ['ArrowDown', 'ArrowLeft', 'KeyD']) {
      assert.ok(keys.pressTrim(code, adjust))
      keys.pressTrim(code, adjust)
    }
    assert.deepEqual(trim, { pitch: 1, roll: -1, yaw: 1 })
    for (const axis of ['pitch', 'roll', 'yaw'] as const) assert.equal(keys.sample(axis, 0.2), 0)
    for (let n = 0; n < 60; n++) keys.repeatTrim(1 / 120, adjust)
    assert.deepEqual(trim, { pitch: 5, roll: -5, yaw: 5 })
    keys.release('KeyD')
    keys.repeatTrim(0.05, adjust)
    keys.release(modifier)
    keys.repeatTrim(1, adjust)
    assert.deepEqual(trim, { pitch: 6, roll: -6, yaw: 5 })
    keys.pressTrim('KeyA', adjust)
    keys.clear()
    keys.repeatTrim(1, adjust)
    assert.equal(trim.yaw, 4)
  }
})

test('centering all trim cancels a held adjustment until a fresh key press', () => {
  const keys = new PilotKeys()
  let steps = 0
  const nudge = () => steps++
  keys.press('KeyT')
  keys.pressTrim('KeyA', nudge)
  assert.equal(steps, 1)
  keys.clearTrim()
  assert.ok(keys.pressTrim('KeyA', nudge, true))
  keys.repeatTrim(1, nudge)
  assert.equal(steps, 1)
  assert.equal(keys.sample('yaw', 1), 0)
  keys.release('KeyA')
  keys.pressTrim('KeyA', nudge)
  assert.equal(steps, 2)
})
