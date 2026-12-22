import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Raycaster, Vector3 } from 'three/webgpu'
import { profiles } from '../src/quality.ts'
import { isWater, layout, obstacleAt, offset, terrainAt, type Point } from '../src/terrain.ts'
import { createVillages } from '../src/villages.ts'

test('new lots respect the original route, clearways and farm lanes', () => {
  const { farms, trees, houses, lanes, roadside } = layout(true)
  assert.equal(trees.length, 67676)
  assert.equal(farms.length, 471)
  assert.ok(houses.length > 300)
  for (const p of [...houses, ...roadside]) {
    assert.ok(Math.abs(p.x) > 185)
    assert.equal(isWater(p.x, p.z), false)
  }
  for (const house of houses) {
    const road = offset(house, 0, house.setback)
    assert.ok(
      lanes.some(([a, b]) => {
        const dx = b.x - a.x,
          dz = b.z - a.z
        const u = road.x - a.x,
          v = road.z - a.z
        return (
          Math.abs(u * dz - v * dx) < 1e-6 && u * dx + v * dz > 0 && u * dx + v * dz < dx * dx + dz * dz
        )
      }),
    )
    for (let z = house.setback; z > house.depth / 2 + 0.6; z -= 0.5) {
      const p = offset(house, 0, z)
      assert.equal(obstacleAt(p.x, p.z), -Infinity)
    }
  }
  const replay = layout(false)
  assert.equal(replay.houses.length + replay.roadside.length + replay.boulders.length, 0)
})

test('farm walls and fence posts meet the same terrain triangles as aircraft probes', () => {
  const { farms, houses, roadside } = layout(true)
  for (const lot of [...farms, ...houses]) {
    for (const side of [-0.5, 0.5]) {
      for (let i = -8; i <= 8; i++) {
        for (const p of [
          offset(lot, side * lot.width, (i * lot.depth) / 16),
          offset(lot, (i * lot.width) / 16, side * lot.depth),
        ]) {
          const y = terrainAt(p.x, p.z)
          assert.ok(y > lot.bottom && y < lot.eaves)
        }
      }
    }
  }
  for (const prop of roadside) {
    if (prop.kind !== 'fence') continue
    for (const [i, y] of prop.posts.entries()) {
      const p = offset(prop, i * 2.5 - 3.75, 0)
      assert.equal(y, terrainAt(p.x, p.z))
      assert.ok(Math.abs(obstacleAt(p.x, p.z) - y - 1.24) < 1e-6)
    }
  }
})

test('near roof, chimney, lamp, rail and tractor geometry match collisions after revisiting a tile', () => {
  const { houses, roadside } = layout(true)
  const house = houses[0]
  const lamp = roadside.find((o) => o.kind === 'lamp')!
  const fence = roadside.find((o) => o.kind === 'fence')!
  const tractor = roadside.find((o) => o.kind === 'tractor')!
  const samples: Point[] = [
    offset(house, 0, -2),
    offset(house, 0, 1),
    offset(house, house.width * 0.29, 0),
    lamp,
    offset(lamp, 0, 1.45),
    fence,
    offset(fence, 1.25, 0),
    offset(tractor, -0.84, 0),
    offset(tractor, 0.97, 0),
    offset(tractor, -1.22, 1.04),
  ]
  const down = new Vector3(0, -1, 0)
  for (const profile of [profiles.low, profiles.high]) {
    const root = new Group()
    const village = createVillages(root, profile)
    root.updateMatrixWorld()
    for (const detail of [1, 0]) {
      village.update(new Vector3(0, 500, 25000), detail)
      assert.ok(root.children.some((o) => !o.visible))
      for (const p of samples) {
        const eye = new Vector3(p.x, terrainAt(p.x, p.z) + 25, p.z)
        village.update(eye, detail)
        const hit = new Raycaster(eye, down).intersectObjects(root.children.filter((o) => o.visible))[0]
        assert.ok(hit)
        assert.ok(Math.abs(hit.point.y - obstacleAt(p.x, p.z)) < 0.005)
      }
    }
  }
})

test('exposed boulders have a rounded collision cap at the shoreline', () => {
  const { boulders } = layout(true)
  assert.ok(boulders.length > 0)
  let isolated = 0
  for (const { x, y, z, radius } of boulders) {
    const crown = y + 0.63 * radius
    assert.ok(obstacleAt(x, z) >= crown - 1e-8)
    const slope = y + 0.63 * radius * 0.8
    const hit = obstacleAt(x + radius * 0.6, z)
    assert.ok(hit >= slope - 1e-8)
    // Overlapping clusters can contribute a higher cap.
    if (Math.abs(hit - slope) < 1e-8) isolated++
  }
  assert.ok(isolated > boulders.length * 0.5)
})
