import test from 'node:test'
import assert from 'node:assert/strict'
import { flightAt, LOOP, TOUCHDOWN } from '../src/flight.ts'

test('the approach aligns, flares and stops inside the runway', () => {
  for (let i = 0; i <= LOOP * 60; i++) {
    const frame = flightAt(i / 60)
    assert.ok(Object.values(frame).every(Number.isFinite))
    assert.ok(frame.speed >= 0 && frame.height >= 0)
    if (i / 60 >= TOUCHDOWN) {
      assert.equal(frame.x, 0)
      assert.equal(frame.height, 0)
      assert.ok(frame.z < 0 && frame.z > -1100)
    } else assert.ok(frame.height > 0)
  }
  assert.equal(flightAt(LOOP).speed, 0)
  assert.equal(flightAt(LOOP).pitch, 0)
})
test('the same time yields the same pose and speed matches displacement', () => {
  const samples = [1, 25, 53, 69, 77, 79, 84]
  for (const t of samples) {
    const frame = flightAt(t)
    assert.ok(Math.abs((flightAt(t - 0.01).z - flightAt(t + 0.01).z) / 0.02 - frame.speed) < 1e-6)
    assert.deepEqual(frame, flightAt((t * 120) / 120))
  }
})
