import assert from 'node:assert/strict'
import test from 'node:test'
import { breakdown } from '../scripts/report.ts'
import { measure, replayTime, type World, type Result } from '../src/benchmark.ts'

test('all replay lengths sample the same 90 second route', () => {
  assert.equal(replayTime(12, 15), 72)
  assert.equal(replayTime(72, 90), 72)
  assert.equal(replayTime(432, 900), 72)
})

test('warmup excluded, renderer and dimensions come from the actual world', async (t) => {
  let timestamp = 0
  const poses: number[] = []
  const world = {
    canvas: { width: 1000, height: 600 },
    api: 'WebGL 2',
    profile: { id: 'balanced' },
    render(time: number) {
      poses.push(time)
    },
  } as unknown as World
  const old = globalThis.requestAnimationFrame
  t.after(() => {
    globalThis.requestAnimationFrame = old
  })
  globalThis.requestAnimationFrame = (cb) => {
    timestamp += 20
    queueMicrotask(() => cb(timestamp))
    return timestamp
  }
  const report = await measure(world, 15, new AbortController().signal, () => {})
  assert.equal(report.backend, 'WebGL 2')
  assert.equal(report.quality, 'Balanced')
  assert.equal(report.width, 1000)
  assert.equal(report.warmupMs, 4000)
  assert.equal(report.stats.fps, 50)
  assert.equal(report.stats.frames, 750)
  assert.equal(report.submitMs.length, 750)
  assert.equal(poses.length, 950)
  assert.equal(poses[200], 0)
  assert.ok(poses.at(-1)! > 89)
})

test('cancelled captures do not publish a partial result', async () => {
  const cancel = new AbortController()
  cancel.abort(new Error('interrupted'))
  const world = { canvas: {} } as World
  await assert.rejects(
    measure(world, 15, cancel.signal, () => {}),
    /interrupted/,
  )
})

test('per-phase reports cover every sample at normal, accelerated and repeated speeds', () => {
  for (const seconds of [15, 90, 900]) {
    const runs = seconds * 50
    const phases = breakdown({
      seconds,
      intervalsMs: Array(runs).fill(20),
      submitMs: Array(runs).fill(3),
    } as Result)
    assert.equal(phases.length, 5)
    assert.equal(
      phases.reduce((a, r) => a + r.frames, 0),
      runs,
    )
    assert.ok(phases.every((r) => r.meanCpuMs === 3 && r.fps === 50))
    assert.equal(phases[4].frames, Math.round((runs * 12) / 90))
  }
})
