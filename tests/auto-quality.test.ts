import assert from 'node:assert/strict'
import test from 'node:test'
import { AutoQuality, chooseProfile } from '../src/auto-quality.ts'

const times = (ms: number) => Array<number>(20).fill(ms)

function run(q: AutoQuality, seconds: number, hz: number, cpu = 3, gpu?: number) {
  for (let i = 0; i < seconds * hz; i++) q.sample(1000 / hz, cpu, gpu)
}

test('preflight honors memory and measured CPU and GPU limits', () => {
  const fast = times(1000 / 120)
  const cpu = times(2)
  for (const cap of ['low', 'balanced', 'high', 'ultra'] as const) {
    assert.equal(chooseProfile(fast, cpu, cap), cap)
  }
  assert.equal(chooseProfile(times(1000 / 60), cpu, 'ultra'), 'high')
  assert.equal(chooseProfile(times(25), cpu, 'high'), 'balanced')
  assert.equal(chooseProfile(times(1000 / 30), cpu, 'ultra'), 'low')
  assert.equal(chooseProfile(fast, times(12), 'ultra'), 'balanced')
  assert.equal(chooseProfile(fast, cpu, 'ultra', times(6)), 'high')
  assert.equal(chooseProfile(fast, cpu, 'ultra', times(18)), 'low')
})

test('a single stall does not dominate preflight, invalid or interrupted runs stay at Low', () => {
  const frames = [110, ...times(16)]
  const previous = [...frames]
  assert.equal(chooseProfile(frames, times(3), 'ultra', [NaN, 0]), 'high')
  assert.deepEqual(frames, previous)
  for (const samples of [[], [8, 8], [NaN, ...frames], [0, ...frames], [1000, ...frames]]) {
    assert.equal(chooseProfile(samples, times(3), 'high'), 'low')
  }
  assert.equal(chooseProfile(frames, [], 'high'), 'low')
})

test('fixed modes still report FPS but never adjust quality', () => {
  for (const profile of ['low', 'balanced', 'high', 'ultra'] as const) {
    const q = new AutoQuality(profile, profile)
    run(q, 20, 10, 50, 80)
    assert.equal(q.fps, 10)
    assert.equal(q.scale, 1)
    assert.equal(q.detail, 1)
    assert.deepEqual(q.changes, [])
  }
})

test('one setting changes per second of overload, switching to detail if scaling does little', () => {
  const q = new AutoQuality('auto', 'high')
  run(q, 0.95, 20)
  assert.equal(q.scale, 1)
  q.sample(50, 3)
  assert.equal(q.scale, 0.9)
  assert.equal(q.detail, 1)
  run(q, 1, 20)
  assert.equal(q.scale, 0.9)
  assert.equal(q.detail, 0.75)
  run(q, 30, 20)
  assert.equal(q.scale, 0.6)
  assert.equal(q.detail, 0)
  assert.equal(q.changes.length, 8)
  assert.deepEqual(JSON.parse(JSON.stringify(q.changes)), q.changes)
  for (const [i, change] of q.changes.entries()) {
    assert.equal(change.atMs, (i + 1) * 1000)
    assert.equal(change.reason, 'overload')
    assert.equal(change.profile, 'high')
  }
  run(q, 80, 120)
  assert.equal(q.scale, 1)
  assert.equal(q.detail, 1)
  assert.equal(q.changes.length, 16)
})

test('effective scaling continues, sustained CPU and GPU pressure count even at 30 Hz', () => {
  const q = new AutoQuality('auto', 'balanced')
  run(q, 1, 16)
  run(q, 1, 20)
  assert.equal(q.scale, 0.8)
  assert.equal(q.detail, 1)
  run(q, 1, 30, 29)
  assert.equal(q.scale, 0.7)
  run(q, 1, 30, 2, 30)
  assert.equal(q.detail, 0.75)
})

for (const hz of [30, 60]) {
  test(`${hz} Hz cap allows a reversible probe with cooldown on failure`, () => {
    const q = new AutoQuality('auto', 'low')
    run(q, 1, 20)
    run(q, 9, hz)
    assert.equal(q.scale, 0.9)
    run(q, 1, hz)
    assert.equal(q.scale, 1)
    run(q, 1, hz === 30 ? 20 : 30)
    assert.equal(q.scale, 0.9)
    assert.deepEqual(
      q.changes.map((c) => c.reason),
      ['overload', 'probe', 'rollback'],
    )
    run(q, 29, hz)
    assert.equal(q.changes.length, 3)
    run(q, 1, hz)
    assert.equal(q.scale, 1)
    run(q, 30, hz)
    assert.equal(q.changes.length, 4)
    assert.equal(q.fps, hz)
  })
}

test('one hitch or marginal headroom does not trigger changes', () => {
  const q = new AutoQuality('auto', 'low')
  q.sample(200, 160)
  run(q, 0.8, 30)
  assert.equal(q.scale, 1)
  run(q, 1, 20)
  run(q, 15, 32)
  run(q, 15, 30, 26)
  assert.equal(q.changes.length, 1)
})

test('sparse GPU queries distinguish one slow reading, overload and marginal headroom', () => {
  const q = new AutoQuality('auto', 'high')
  for (let i = 0; i < 60; i++) q.sample(1000 / 60, 2, i === 0 ? 35 : undefined)
  assert.equal(q.scale, 1)
  for (let i = 0; i < 30; i++) q.sample(1000 / 30, 2, i % 12 === 0 ? 31 : undefined)
  assert.equal(q.scale, 0.9)
  for (let i = 0; i < 300; i++) q.sample(1000 / 30, 2, i % 8 === 0 ? 26 : undefined)
  assert.equal(q.scale, 0.9)
  run(q, 10, 30)
  assert.equal(q.scale, 1)
})

test('a brief hitch during a probe is different from a sustained miss of the 30 FPS target', () => {
  const q = new AutoQuality('auto', 'balanced')
  for (let i = 0; i < 30; i++) q.sample(33.9, 3)
  assert.equal(q.scale, 0.9)
  run(q, 10, 60)
  assert.equal(q.scale, 1)
  q.sample(500, 450)
  run(q, 0.5, 60)
  run(q, 2, 60)
  assert.equal(q.scale, 1)
  assert.equal(q.changes.length, 2)
})

test('pause, resize and long interruptions discard timing history while preserving changes', () => {
  const q = new AutoQuality('auto', 'ultra')
  run(q, 1, 20)
  run(q, 9, 60)
  q.reset()
  assert.equal(q.fps, 0)
  run(q, 9, 60)
  for (const gap of [1000, NaN, 0, -1, Infinity]) {
    q.sample(gap, 3)
    assert.equal(q.fps, 0)
    run(q, 9, 60)
    assert.equal(q.scale, 0.9)
    assert.equal(q.changes.length, 1)
  }
  run(q, 1, 60)
  assert.equal(q.scale, 1)
  assert.equal(q.changes.at(-1)?.atMs, 65000)
})
