import assert from 'node:assert/strict'
import test from 'node:test'
import { FlightAudio } from '../src/audio.ts'
import { Storm, thunderDelay } from '../src/storm.ts'

test('only rain above 70% schedules flashes and distance-delayed thunder', () => {
  assert.equal(thunderDelay(1609.344), 5)
  for (const rain of [0, 0.7, 0.71, 1]) {
    const storm = new Storm()
    storm.advance(0, rain, false)
    if (rain <= 0.7) {
      storm.advance(120, rain, false)
      assert.equal(storm.strike, undefined)
      assert.equal(storm.flash + storm.thunder, 0)
      continue
    }
    const { time, distance, arrival } = storm.strike!
    assert.equal(arrival, time + thunderDelay(distance))
    storm.advance(time, rain, false)
    assert.ok(storm.flash > 0 && storm.flash <= 1)
    storm.advance(time, rain, true)
    assert.equal(storm.flash, 0)
    storm.advance(arrival - 0.001, rain, true)
    assert.equal(storm.thunder, 0)
    storm.advance(arrival, rain, true)
    const peak = storm.thunder
    assert.ok(peak > 0 && storm.crack > 0)
    storm.advance(arrival + 2, rain, true)
    assert.ok(storm.thunder > 0 && storm.thunder < peak && storm.crack < 0.001)
    storm.advance(arrival + 4, rain, true)
    assert.equal(storm.thunder, 0)
    assert.notEqual(storm.strike!.distance, distance)
  }
})

test('dropping to 70% cancels even a roll already in transit', () => {
  const storm = new Storm()
  storm.advance(0, 1, false)
  const { time, arrival } = storm.strike!
  storm.advance(time, 1, false)
  assert.ok(storm.flash > 0)
  storm.advance(arrival - 0.1, 0.7, false)
  assert.equal(storm.strike, undefined)
  storm.advance(arrival, 1, false)
  assert.equal(storm.thunder + storm.flash, 0)
  assert.ok(storm.strike!.time > arrival)
})

test('pause, renderer replacement, restart and 4× steps preserve the seeded sequence', () => {
  const slow = new Storm()
  const fast = new Storm()
  for (let tick = 0; tick <= 120 * 90; tick++) {
    slow.advance(tick / 120, 1, false)
    if (tick % 16 === 0) {
      fast.advance(tick / 120, 1, false)
      assert.deepEqual(fast, slow)
    }
  }
  const restored = new Storm()
  restored.copy(slow)
  restored.advance(90, 1, false)
  assert.deepEqual(restored, slow)
  slow.advance(120, 1, false)
  restored.advance(120, 1, false)
  assert.deepEqual(restored, slow)
  restored.reset()
  assert.deepEqual(restored, new Storm())
  restored.advance(120, 1, false)
  assert.deepEqual(restored, slow)
})

test('the audio graph silences thunder on mute and skips updates while muted', async (t) => {
  const gains: number[] = []
  const connect = (node: AudioNode) => node
  class TestAudio {
    state = 'running'
    currentTime = 0
    createGain = () => ({ connect, gain: { setTargetAtTime: (gain: number) => gains.push(gain) } })
    createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) })
    createBufferSource = () => ({ connect, playbackRate: {}, start() {} })
    createBiquadFilter = () => ({ connect, Q: {}, frequency: { setTargetAtTime() {} } })
    createOscillator = () => ({ connect, frequency: {}, start() {} })
  }
  const previous = globalThis.window
  globalThis.window = { AudioContext: TestAudio, setTimeout() {} } as unknown as typeof window
  t.after(() => {
    globalThis.window = previous
  })
  const audio = new FlightAudio()
  const storm = new Storm()
  storm.advance(0, 1, false)
  storm.advance(storm.strike!.arrival, 1, false)
  await audio.enable()
  gains.length = 0
  audio.storm(storm)
  assert.ok(gains[0] > 0)
  audio.mute()
  audio.storm(storm)
  assert.deepEqual(gains.slice(1), [0, 0])
})
