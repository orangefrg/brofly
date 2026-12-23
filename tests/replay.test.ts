import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { breakdown } from '../scripts/report.ts'
import { measure, WARMUP, type World } from '../src/benchmark.ts'
import { createCapture, captureTimes } from '../src/capture.ts'
import { defaultView, flightAt, LOOP, type View } from '../src/flight.ts'
import { createReplay, sceneName } from '../src/replay.ts'
import { DT, KT, type FlightSim } from '../src/simulation.ts'

// A renderer needs every simulation step to reconstruct propeller and skid
// history, even when several ticks elapse between displayed frames.
function captureWorld() {
  const steps = new Map<FlightSim, number>()
  const frames: { sim: FlightSim; tick: number; view: View; training: boolean }[] = []
  const world = {
    canvas: { width: 1280, height: 720 },
    api: 'WebGPU',
    profile: { id: 'high' },
    captureStep(sim: FlightSim) {
      const count = (steps.get(sim) ?? 0) + 1
      assert.ok(Math.abs(sim.time - count * DT) < 1e-8)
      steps.set(sim, count)
    },
    fly(sim: FlightSim, view: View, dt: number, captured: boolean, training: boolean) {
      assert.equal(captured, true)
      assert.equal(dt, 0)
      const tick = Math.round(sim.time / DT)
      assert.equal(steps.get(sim) ?? 0, tick)
      frames.push({ sim, tick, view, training })
    },
  } as unknown as World
  return { world, frames }
}

function display50Hz(t: TestContext) {
  const previous = globalThis.requestAnimationFrame
  let timestamp = 0
  globalThis.requestAnimationFrame = (callback) => {
    timestamp += 20
    queueMicrotask(() => callback(timestamp))
    return timestamp
  }
  t.after(() => {
    globalThis.requestAnimationFrame = previous
  })
}

test('the default replay keeps the original scripted route and camera', () => {
  for (const value of [null, 'scripted', 'unknown', 'toString'])
    assert.equal(sceneName(value), 'scripted')
  const replay = createReplay(sceneName(null))
  const view = defaultView()
  const world = {
    render(t: number, camera: View) {
      assert.equal(t, 38.55)
      assert.deepEqual(camera, view)
    },
  } as World
  replay.draw(world, 38.55, view)
  assert.equal(replay.scene, 'pine-bend-v1')
  assert.equal(replay.duration, LOOP)
  assert.deepEqual(replay.references, [2, 38.55, 78, 80.5])
  assert.deepEqual(replay.snapshot(38.55), flightAt(38.55))
  assert.equal(replay.finish(), undefined)
})

test('redraw, rewind and renderer replacement reconstruct the same playable frame', () => {
  const replay = createReplay(sceneName('stall'))
  const a = captureWorld()
  const view = { ...defaultView(), mode: 'Side' as const }
  const time = captureTimes.stall
  replay.draw(a.world, time, view)
  const first = a.frames[0]
  const reference = replay.snapshot(time)
  assert.equal(replay.scene, 'pine-bend-flight-v1')
  assert.equal(replay.references[0], time)
  assert.equal(first.view.mode, 'Side')
  assert.equal(first.sim.stall, true)
  assert.equal(replay.readings(time).speed, first.sim.ias / KT)
  replay.draw(a.world, time, view)
  assert.equal(a.frames[1].sim, first.sim)
  replay.draw(a.world, 1, view)
  assert.notEqual(a.frames[2].sim, first.sim)
  replay.draw(a.world, time, view)
  assert.deepEqual(replay.snapshot(time), reference)

  const b = captureWorld()
  replay.draw(b.world, time, view)
  assert.notEqual(b.frames[0].sim, a.frames.at(-1)!.sim)
  assert.deepEqual(replay.snapshot(time), reference)
})

test('switching humidity or training overlays preserves stall framing and ticks', () => {
  const { world, frames } = captureWorld()
  const dry = createReplay('stall')
  const humid = createReplay('stall-humid', false, true)
  assert.equal(dry.comparison, 'stall')
  assert.equal(humid.comparison, dry.comparison)
  assert.deepEqual(dry.references, [7, 5.8, 6.2, 6.75, 9])
  assert.deepEqual(humid.references, dry.references)
  const view: View = { ...defaultView(), mode: 'Chase', yaw: 0.45, zoom: 0.75 }
  for (const time of dry.references) {
    dry.draw(world, time, view)
    humid.draw(world, time, view)
    const a = frames.at(-2)!
    const b = frames.at(-1)!
    assert.equal(a.tick, b.tick)
    assert.deepEqual(a.view, b.view)
    assert.equal(a.training, false)
    assert.equal(b.training, true)
  }
  const paused = frames.at(-1)!
  humid.setTraining(false)
  humid.draw(world, 9, view)
  assert.equal(frames.at(-1)!.sim, paused.sim)
  assert.equal(frames.at(-1)!.training, false)
})

test('the close walkaround orbit and underwing gear view follow the replay clock', () => {
  const { world, frames } = captureWorld()
  const view: View = { ...defaultView(), mode: 'Chase', yaw: 0.25 }
  const orbit = createReplay('walkaround')
  function draw(t: number) {
    orbit.draw(world, t, view)
    const camera = frames.at(-1)!.view
    assert.deepEqual(orbit.camera(view), camera)
    return camera
  }
  const side = draw(5)
  assert.ok(side.zoom < 0.6)
  assert.deepEqual(draw(5), side)
  const nose = draw(10)
  assert.ok(nose.yaw > side.yaw && nose.elevation < side.elevation)
  assert.deepEqual(draw(5), side)
  const takeoff = createReplay('wet-takeoff')
  takeoff.draw(world, 15, view)
  assert.deepEqual(frames.at(-1)!.view, view)
  takeoff.draw(world, 20, view)
  assert.ok(frames.at(-1)!.view.elevation < -0.4)
  assert.equal(view.yaw, 0.25)
})

test('switching grove wind keeps the low camera, orbit and reference tick', () => {
  const { world, frames } = captureWorld()
  const view: View = { ...defaultView(), mode: 'Chase', yaw: 0.15, zoom: 1.1 }
  for (const name of ['grove-calm', 'grove-east', 'grove-west'] as const) {
    const replay = createReplay(sceneName(name))
    assert.equal(replay.comparison, 'grove')
    replay.draw(world, replay.references[0], view)
    const frame = frames.at(-1)!
    assert.equal(frame.tick, frames[0].tick)
    assert.deepEqual(frame.view, frames[0].view)
    assert.deepEqual(frame.view, replay.camera(view))
    assert.equal(frame.view.zoom, view.zoom)
    assert.ok(frame.view.elevation < -0.15)
  }
  assert.equal(view.elevation, 0)
  assert.equal(view.yaw, 0.15)
  assert.equal(createReplay('bank-west').comparison, 'bank')
  assert.equal(createReplay('east-100').comparison, 'landing')
  assert.equal(createReplay('valley').comparison, null)
})

test('night approaches reproduce the storm threshold, touchdown and illuminated rollout', () => {
  const { world } = captureWorld()
  const view = defaultView()
  for (const name of ['storm-70', 'storm-71', 'storm-100'] as const) {
    const replay = createReplay(sceneName(name))
    assert.equal(replay.comparison, 'storm')
    const [onset, , touchdown, rollout] = replay.references
    function at(time: number) {
      replay.draw(world, time, view)
      const frame = replay.snapshot(time)
      if (!('tick' in frame)) assert.fail('missing flight data')
      return frame
    }
    const first = at(onset)
    assert.equal(first.conditions.sky.hour, 22)
    assert.equal(first.storm.flash > 0.5, name !== 'storm-70')
    assert.ok(at(touchdown).touchdown)
    const wet = at(rollout)
    assert.ok(wet.rolloutM > 0 && wet.wheels.every((wheel) => wheel.loadN > 0))
    assert.equal(wet.storm.flash > 0.5, name === 'storm-100')
    assert.equal(replay.finish()?.outcome?.title, 'Arrived')
    assert.deepEqual(at(onset), first)
  }
})

test('replays retain reduced flashes across renderer changes and record the setting', () => {
  const replay = createReplay('storm-71', true)
  const [onset] = replay.references
  for (let pass = 0; pass < 2; pass++) {
    const { world, frames } = captureWorld()
    replay.draw(world, onset, defaultView())
    assert.equal(frames[0].sim.weather.environment.reducedFlash, true)
    const frame = replay.snapshot(onset)
    if (!('storm' in frame)) assert.fail('missing storm data')
    assert.equal(frame.conditions.sky.reducedFlash, true)
    assert.ok(frame.storm.strike && frame.storm.strike.time < frame.time)
    assert.equal(frame.storm.flash, 0)
  }
})

test('a measured skim restarts after warmup and exports the climb after contact', async (t) => {
  display50Hz(t)
  const { world, frames } = captureWorld()
  const replay = createReplay('skim')
  const result = await measure(world, replay.duration, new AbortController().signal, () => {}, replay)
  const measured = frames.slice(WARMUP * 50)
  assert.notEqual(measured[0].sim, frames[0].sim)
  assert.equal(measured[0].tick, 0)
  assert.equal(measured[0].view.mode, 'Chase')
  assert.equal(measured[50].tick, 120)
  assert.equal(result.stats.frames, replay.duration * 50)
  assert.equal(result.intervalsMs.length, result.stats.frames)
  assert.equal(result.requestedMode, 'high')
  const expected = createCapture('skim')
  expected.advanceTo(expected.duration)
  assert.deepEqual(result.capture, expected.snapshot())
  assert.equal(measured.at(-1)!.tick, Math.floor((replay.duration - 1 / 50) / DT))
  assert.equal(result.capture.tick, replay.duration / DT)
  assert.ok(result.capture.waterImpulseNs[1] > 0 && result.capture.heightM > 2)
  assert.deepEqual(
    breakdown(result).map((p) => [p.phase, p.frames]),
    [['skim', result.stats.frames]],
  )
})

test('finishing between display frames preserves the final camera and skid history', () => {
  const { world, frames } = captureWorld()
  const replay = createReplay('departure')
  replay.draw(world, 7.95, defaultView())
  const last = replay.finish()
  replay.draw(world, replay.duration, defaultView())
  assert.equal(frames.at(-1)?.tick, 960)
  assert.deepEqual(replay.snapshot(replay.duration), last)
})

test('a shortened or resized flight cannot produce a benchmark result', async (t) => {
  display50Hz(t)
  const { world } = captureWorld()
  const replay = createReplay('approach')
  const { signal } = new AbortController()
  await assert.rejects(
    measure(world, 15, signal, () => {}, replay),
    /full flight/,
  )
  await assert.rejects(
    measure(
      world,
      replay.duration,
      signal,
      (_, __, warm) => {
        if (!warm) world.canvas.width++
      },
      replay,
    ),
    /Resolution changed/,
  )
})
