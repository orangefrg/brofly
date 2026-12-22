import test from 'node:test'
import assert from 'node:assert/strict'
import {
  allocationLimit,
  atlasSize,
  bufferSize,
  initialMode,
  profiles,
  qualities,
} from '../src/quality.ts'

test('graphics URL overrides saved preferences, falling back to Auto when unavailable', () => {
  for (const mode of ['auto', ...qualities]) {
    assert.equal(
      initialMode(mode, () => 'high'),
      mode,
    )
    assert.equal(
      initialMode(null, () => mode),
      mode,
    )
  }
  assert.equal(
    initialMode('invalid', () => 'ultra'),
    'ultra',
  )
  assert.equal(
    initialMode('toString', () => 'constructor'),
    'auto',
  )
  assert.equal(
    initialMode(null, () => {
      throw new Error('private mode')
    }),
    'auto',
  )
})

test('profile budgets increase without changing the original comparison buffer sizes', () => {
  const expected = [
    [1075, 605],
    [1366, 769],
    [2150, 1209],
    [2560, 1440],
  ]
  for (const [i, name] of qualities.entries()) {
    const profile = profiles[name]
    assert.equal(profile.id, name)
    assert.deepEqual(bufferSize(1280, 720, 2, profile), expected[i])
    assert.deepEqual(bufferSize(320, 240, 3, profile), [320 * profile.dpr, 240 * profile.dpr])
    assert.deepEqual(bufferSize(0, 0, 1, profile), [1, 1])
    assert.equal(profile.routeAtlasWidth / profile.routeAtlasHeight, 3 / 8)
    if (i) {
      const previous = profiles[qualities[i - 1]]
      assert.ok(profile.pixels > previous.pixels && profile.rainDrops > previous.rainDrops)
    }
  }
})

test('Auto caps allocations conservatively on unknown, low-memory or touch devices', () => {
  assert.equal(allocationLimit(false), 'high')
  assert.equal(allocationLimit(true, 8), 'balanced')
  assert.equal(allocationLimit(false, 2), 'low')
  assert.equal(allocationLimit(false, 4), 'balanced')
  assert.equal(allocationLimit(false, 8), 'ultra')
})

test('the field map fits smaller WebGL 2 textures without stretching the route', () => {
  assert.deepEqual(atlasSize(profiles.ultra, true, 4096), [1536, 4096])
  assert.deepEqual(atlasSize(profiles.ultra, true, Infinity), [1920, 5120])
  assert.deepEqual(atlasSize(profiles.high, false, 2048), [2048, 2048])
})
