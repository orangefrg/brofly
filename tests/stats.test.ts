import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { summarize } from '../src/stats.ts'

const repeat = (n: number, ms: number): number[] => Array(n).fill(ms)

test('empty and partial captures cannot pass', () => {
  assert.deepEqual(summarize([]), {
    frames: 0,
    durationMs: 0,
    fps: 0,
    p50: 0,
    p95: 0,
    p99: 0,
    worstMs: 0,
    hitches: 0,
    min5s: null,
    passed: false,
  })
  const partial = summarize(repeat(299, 1000 / 60))
  assert.equal(partial.min5s, null)
  assert.equal(partial.passed, false)
})

test('time-weighted throughput, nearest rank, strict hitch threshold and no input mutation', () => {
  const intervals = [101, 100, ...repeat(3, 50), ...repeat(45, 30), ...repeat(50, 10)]
  const before = intervals.slice()
  const s = summarize(intervals)
  assert.equal(s.frames, 100)
  assert.equal(s.durationMs, 2201)
  assert.equal(s.fps, 100000 / 2201)
  assert.equal(s.p50, 10)
  assert.equal(s.p95, 30)
  assert.equal(s.p99, 100)
  assert.equal(s.worstMs, 101)
  assert.equal(s.hitches, 1)
  assert.deepEqual(intervals, before)
})

test('fractional display periods retain frames exactly on the five-second boundary', () => {
  for (const fps of [29, 30, 60, 120]) {
    for (const seconds of [5, 90, 900]) {
      const s = summarize(repeat(fps * seconds, 1000 / fps))
      assert.equal(s.min5s, fps)
      assert.equal(s.passed, fps >= 30)
    }
  }
})

test('a slow span straddling two fast five-second buckets still fails', () => {
  const fast = repeat(250, 10)
  const slow = repeat(100, 50)
  const s = summarize([...fast, ...slow, ...fast])
  assert.equal(s.fps, 60)
  assert.equal(s.min5s, 20)
  assert.equal(s.passed, false)
})

test('p95 can fail independently of a healthy rolling average', () => {
  const run = (spike: number) => summarize([...repeat(500, 10), ...repeat(30, spike)])
  assert.equal(run(34).passed, true)
  const s = run(35)
  assert.ok(s.min5s !== null && s.min5s > 30)
  assert.equal(s.passed, false)
})

test('a long stall counts even when the enclosing window ends between frames', () => {
  const s = summarize([...repeat(1000, 10), 5001])
  assert.equal(s.p95, 10)
  assert.equal(s.min5s, 0)
  assert.equal(s.passed, false)
  assert.equal(summarize([5000]).min5s, 0.2)
})

test('invalid intervals cannot silently skew a capture', () => {
  for (const ms of [0, -1, NaN, Infinity]) {
    assert.throws(() => summarize([17, ms]), RangeError)
  }
})
