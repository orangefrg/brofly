import test from 'node:test'
import assert from 'node:assert/strict'
import {
  WATER,
  TILE,
  bridgeX,
  bridgeZ,
  isWater,
  layout,
  obstacleAt,
  river,
  routePitch,
  routeVertex,
  terrainAt,
} from '../src/terrain.ts'

test('both runways have level, dry pavement footprints and clear approaches in both directions', () => {
  for (const threshold of [0, 20000]) {
    for (let z = threshold - 1750; z <= threshold + 650; z += 5) {
      for (const x of [-125, -17, 0, 17, 125]) {
        assert.equal(terrainAt(x, z), 0)
        assert.equal(isWater(x, z), false)
        if (Math.abs(x) <= 17 || z < threshold - 1100 || z > threshold) {
          assert.equal(obstacleAt(x, z), -Infinity)
        }
      }
    }
    assert.ok(obstacleAt(62, threshold - 252) > 9) // Hangar
    assert.ok(obstacleAt(42, threshold - 191) > 12) // Control tower
  }
})

test('the pass is visible but offers clearance at 1,000 feet, with two river crossings', () => {
  let summit = 0,
    wet = false
  const crossings: number[] = []
  for (let z = 0; z <= 20000; z += 8) {
    const y = terrainAt(0, z)
    summit = Math.max(y, summit)
    if (isWater(0, z) && !wet) crossings.push(z)
    wet = isWater(0, z)
    if (wet) assert.equal(y, WATER)
    assert.ok(Math.max(y, obstacleAt(0, z)) < 150)
  }
  assert.ok(summit > 85 && summit < 110)
  assert.equal(crossings.length, 2)
  assert.ok(crossings[0] > 800 && crossings[0] < 1200)
  assert.ok(crossings[1] > 14000 && crossings[1] < 15500)
  for (let z = -4000; z <= 24000; z += 48) {
    assert.equal(isWater(river(z, true), z), true)
  }
})

test('surface height follows both triangles of the visible grid, including tile boundaries', () => {
  const d = routePitch
  for (let i = -4; i <= 4; i++) {
    for (let j = -3; j <= 23; j++) {
      // The cell ends on one tile boundary and starts on the other.
      const x = i * TILE - d,
        z = j * TILE
      const a = routeVertex(x, z),
        b = routeVertex(x, z + d)
      const c = routeVertex(x + d, z + d),
        e = routeVertex(x + d, z)
      const check = (u: number, v: number, y: number) => {
        assert.ok(Math.abs(terrainAt(x + d * u, z + d * v) - Math.max(WATER, y)) < 1e-6)
      }
      check(0.25, 0.25, 0.5 * a + 0.25 * (b + e))
      check(0.75, 0.75, 0.5 * c + 0.25 * (b + e))
      check(0.5, 0.5, 0.5 * (b + e))
      check(1, 0.5, 0.5 * (c + e))
      check(0.5, 0, 0.5 * (a + e))
    }
  }
})

test('collision footprints track the actual tree, barn and bridge positions without a renderer', () => {
  const { trees, farms } = layout(true)
  assert.ok(trees.length > 0 && farms.length > 0)
  for (let i = 0; i < trees.length; i += 13) {
    const { x, z, size } = trees[i]
    assert.equal(isWater(x, z), false)
    assert.ok(obstacleAt(x, z) >= terrainAt(x, z) + size * 0.95 - 0.8)
  }
  for (const { x, z, height } of farms) {
    assert.ok(obstacleAt(x, z) >= terrainAt(x, z) + height)
  }
  assert.equal(isWater(bridgeX, bridgeZ), true)
  assert.ok(obstacleAt(bridgeX, bridgeZ) > 30)
})
