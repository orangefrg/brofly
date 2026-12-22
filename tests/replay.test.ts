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
  const frames: { sim: FlightSim; tick: number; view: View }[] = []
  const world = {
    canvas: { width: 1280, height: 720 },
    api: 'WebGPU',
    profile: { id: 'high' },
    captureStep(sim: FlightSim) {
      const count = (steps.get(sim) ?? 0) + 1
      assert.ok(Math.abs(sim.time - count * DT) < 1e-8)
      steps.set(sim, count)
    },
    fly(sim: FlightSim, view: View, dt: number, captured: boolean) {
      assert.equal(captured, true)
      assert.equal(dt, 0)
      const tick = Math.round(sim.time / DT)
      assert.equal(steps.get(sim) ?? 0, tick)
      frames.push({ sim, tick, view })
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
  assert.deepEqual(replay.references, [time])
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

test('a measured skim restarts after warmup, runs in real time and exports the impact', async (t) => {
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
  assert.equal(measured.at(-1)!.tick, result.capture.tick)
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
