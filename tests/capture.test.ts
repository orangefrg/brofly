import assert from 'node:assert/strict'
import test from 'node:test'
import { captureNames, captureTimes, createCapture, type CaptureName } from '../src/capture.ts'
import { DT, runway } from '../src/simulation.ts'

function play(name: CaptureName, hz: number) {
  const capture = createCapture(name)
  const initial = capture.sim
  let steps = 0
  function onStep(sim: typeof initial) {
    assert.equal(sim, initial)
    assert.ok(Math.abs(sim.time - ++steps * DT) < 1e-8)
  }
  let frame = 1
  function until(t: number) {
    while (frame / hz < t) capture.advanceTo(frame++ / hz, onStep)
    capture.advanceTo(t, onStep)
    const snapshot = capture.snapshot()
    assert.equal(steps, snapshot.tick)
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot)
    return snapshot
  }
  const reference = until(captureTimes[name])
  const end = until(capture.duration)
  return { reference, end }
}

test('recorded inputs reproduce the reference frame and final state at every display cadence', () => {
  for (const name of captureNames) {
    const baseline = play(name, 120)
    assert.deepEqual(play(name, 60), baseline)
    assert.deepEqual(play(name, 30), baseline)
  }
})

test('holding the brakes keeps the aircraft at Mill Field while the engine runs', () => {
  const { reference, end } = play('departure', 30)
  const [x, , z] = reference.position
  assert.equal(runway(x, z), 'Mill Field')
  assert.equal(end.position[0], x)
  assert.equal(end.position[2], z)
  assert.ok(reference.input.brake && reference.wheels.every((w) => w.loadN > 0))
  assert.ok(end.fuelKg < reference.fuelKg)
})

test('the wet approach touches down, aquaplanes and stops on the runway', () => {
  const { reference, end } = play('approach', 60)
  assert.equal(reference.runwayWaterMm, 4)
  assert.ok(reference.touchdown && reference.rolloutM > 0)
  assert.ok(reference.wheels.some((w) => w.loadN > 0 && w.aquaplaning > 0))
  assert.ok(end.rolloutM > reference.rolloutM && end.wheels.every((w) => !w.aquaplaning))
  assert.equal(end.outcome?.title, 'Arrived')
})

test('the verge recording spins up the propeller and lets the wash subside without rolling', () => {
  const { reference, end } = play('verge', 60)
  assert.ok(reference.input.brake && reference.propwashMps > 30)
  assert.ok(end.propwashMps < reference.propwashMps / 2)
  assert.ok(reference.tailSwirlMps.rudder > end.tailSwirlMps.rudder)
  assert.ok(reference.tailSwirlMps.fin.every((speed, i) => speed > end.tailSwirlMps.fin[i]))
  for (const axis of [0, 2]) {
    assert.equal(reference.position[axis], reference.conditions.position[axis])
    assert.equal(end.position[axis], reference.position[axis])
  }
})

test('the high-altitude recording stalls with visible asymmetric separation', () => {
  const { reference, end } = play('stall', 30)
  assert.ok(reference.stall && !end.stall)
  assert.ok(Math.max(...reference.separation) > 0.9)
  assert.ok(Math.min(...reference.separation) < 0.1)
  assert.equal(end.outcome, null)
})

test('one main wheel skims the river and triggers the current water-impact outcome', () => {
  const { reference, end } = play('skim', 60)
  assert.equal(reference.outcome, null)
  assert.ok(reference.wheels.every((w) => w.waterClearanceM !== null && w.waterClearanceM > 0))
  assert.equal(end.tick, reference.tick + 1)
  const [left, right, nose] = end.wheels.map((w) => w.waterClearanceM)
  assert.ok(left !== null && left > 0 && nose !== null && nose > 0)
  assert.ok(right !== null && right < 0 && right > -0.01)
  assert.equal(end.waterImpulseNs, null)
  assert.equal(end.outcome?.title, 'Crash')
  assert.match(end.outcome.detail, /Water impact/)
})

test('a backward seek replays each step and exported data cannot alter the recording', () => {
  const capture = createCapture('stall')
  const original = capture.sim
  capture.advanceTo(captureTimes.stall)
  const reference = capture.snapshot()
  const edited = capture.snapshot()
  edited.schedule[1].input.pitch = 0
  edited.conditions.baseWind[0] = 10
  capture.advanceTo(100)
  assert.equal(capture.snapshot().time, capture.duration)
  let steps = 0
  capture.advanceTo(reference.time, () => steps++)
  capture.advanceTo(reference.time, () => assert.fail('same time advanced the simulation'))
  assert.notEqual(capture.sim, original)
  assert.equal(steps, reference.tick)
  assert.deepEqual(capture.snapshot(), reference)
  capture.advanceTo(-1)
  assert.equal(capture.snapshot().tick, 0)
})
