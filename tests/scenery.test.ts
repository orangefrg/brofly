import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { bankCover } from '../src/banks.ts'
import { treeShape } from '../src/forest.ts'
import { instanceStream, instanceTiles } from '../src/scenery.ts'
import { isWater, layout, shoreline, terrainAt, WATER } from '../src/terrain.ts'

test('tile streaming keeps near and overlapping trees on reversal, range changes and long seeks', () => {
  const { trees } = layout(true)
  const tiles = instanceTiles((add) => {
    for (const t of trees) add(t.x, terrainAt(t.x, t.z) - 0.8, t.z, t.size)
  })
  assert.equal(
    tiles.reduce((n, t) => n + t.roots.length / 4, 0),
    trees.length,
  )
  const near = instanceStream(tiles, 0, 145, 42)
  const mid = instanceStream(tiles, 145 * 0.7, 520, 96)
  const eye = new T.Vector3(553, 14, 15932)
  function check(limit: number, scheduled: boolean) {
    const close = near.update(eye)
    const crowns = mid.update(eye, limit, scheduled)
    function read(stream: typeof near, count: number) {
      const { roots } = stream
      assert.ok(count <= roots.count)
      assert.equal(roots.usage, T.StaticDrawUsage)
      if (count) assert.deepEqual(roots.updateRanges, [{ start: 0, count: count * 4 }])
      const active = new Set<number>()
      for (let i = 0; i < count; i++) {
        active.add(roots.getX(i) + roots.getZ(i) * 65536)
        assert.ok(Math.abs(terrainAt(roots.getX(i), roots.getZ(i)) - roots.getY(i) - 0.8) < 0.003)
      }
      return active
    }
    const a = read(near, close),
      b = read(mid, crowns)
    for (const { roots } of tiles) {
      for (let k = 0; k < roots.length; k += 4) {
        const d = (roots[k] - eye.x) ** 2 + (roots[k + 1] - eye.y) ** 2 + (roots[k + 2] - eye.z) ** 2
        const key = roots[k] + roots[k + 2] * 65536
        if (d <= 145 ** 2) assert.ok(a.has(key))
        if (d >= (145 * 0.7) ** 2 && d <= limit ** 2) assert.ok(b.has(key))
      }
    }
    return [a, b]
  }
  const start = check(520, true)
  assert.ok(start[0].size && start[1].size)
  const version = mid.roots.version
  eye.z -= 94
  check(520, false)
  assert.equal(mid.roots.version, version)
  eye.z -= 5
  check(520, false)
  assert.equal(mid.roots.version, version + 1)
  eye.set(-836, 180, 8120)
  check(370, true)
  eye.set(0, 2250, 13000)
  assert.equal(near.update(eye), 0)
  assert.equal(mid.update(eye), 0)
  eye.set(553, 14, 15932)
  assert.deepEqual(check(520, true), start)
})

test('tree levels share grounded stems and crown heights while close branches use extra geometry', () => {
  for (const pine of [false, true]) {
    const near = treeShape(pine, true),
      mid = treeShape(pine, false)
    assert.ok(near.index!.count > mid.index!.count * 3)
    for (const g of [near, mid]) {
      g.computeBoundingBox()
      assert.equal(g.boundingBox!.min.y, 0)
      assert.ok(Math.abs(g.boundingBox!.max.y - 0.965) < 0.08)
      let roots = 0,
        leaves = 0
      const { position, pigment } = g.attributes
      for (let i = 0; i < position.count; i++) {
        if (pigment.getW(i)) {
          leaves++
          assert.ok(position.getY(i) > 0.06)
        }
        if (position.getY(i) === 0) {
          roots++
          assert.ok(Math.hypot(position.getX(i), position.getZ(i)) < 0.023)
        }
      }
      assert.ok(roots >= 4 && leaves > 10)
    }
  }
})

test('both river reaches have deterministic, grounded gravel and reeds beside the actual waterline', () => {
  for (const side of [-1, 1]) {
    for (let z = -3900; z < 24000; z += 79) {
      const x = shoreline(z, side)
      assert.equal(isWater(x, z), false)
      assert.equal(isWater(x - side * 0.04, z), true)
    }
  }
  for (const reeds of [true, false]) {
    const tiles = bankCover(reeds)
    assert.deepEqual(bankCover(reeds), tiles)
    let upper = 0,
      lower = 0
    for (const { roots } of tiles) {
      for (let k = 0; k < roots.length; k += 4) {
        const y = terrainAt(roots[k], roots[k + 2])
        assert.ok(y >= WATER && y < WATER + 2)
        const embed = reeds ? 0.04 : roots[k + 3] * 0.21
        assert.ok(Math.abs(y - roots[k + 1] - embed) < 0.002)
        if (roots[k + 2] < 10000) lower++
        else upper++
      }
    }
    assert.ok(lower > 1000 && upper > 1000)
  }
})
