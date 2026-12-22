import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { onLane } from '../src/fields.ts'
import { profiles } from '../src/quality.ts'
import { FlightSim } from '../src/simulation.ts'
import { isWater, layout, offset, pond, terrainAt } from '../src/terrain.ts'
import { grassFibres, grassPatch, surfaceAir } from '../src/verge.ts'
import { Wake } from '../src/wake.ts'

test('verge clumps stay on the ground, off pavement and fixed across cell changes', () => {
  const patch = grassPatch(profiles.low)
  for (const z of [0, 20000]) {
    function margin(x: number) {
      const total = patch.update(new Vector3(x, 2, z - 256))
      const roots = patch.roots
      const overlap: number[] = []
      for (let i = 0; i < total; i++) {
        const east = roots.getX(i)
        const south = roots.getZ(i)
        assert.ok(Math.abs(east) > 19)
        assert.ok(east < 19 || east > 79 || south > z - 208 || south < z - 482)
        assert.ok(Math.abs(roots.getY(i) + 0.035 - terrainAt(east, south)) < 0.001)
        if (east < -19 && east > -24) overlap.push(east, south, roots.getW(i))
      }
      assert.ok(overlap.length > 0)
      return overlap
    }
    assert.deepEqual(margin(0), margin(13))
  }
  const total = patch.update(new Vector3(0, 1, 920))
  assert.ok(total > 0)
  for (let i = 0; i < total; i++) assert.equal(isWater(patch.roots.getX(i), patch.roots.getZ(i)), false)
})

test('the close layer fills each square metre with tapered, separately rooted ribbons', () => {
  const g = grassFibres()
  const { position, uv } = g.attributes
  const blades = position.count / 5
  const patch = grassPatch(profiles.balanced, true)
  const n = patch.update(new Vector3(-25, 1, -32))
  const { roots } = patch
  const squares = new Map<number, number>()
  for (let i = 0; i < n; i++) {
    const x = roots.getX(i),
      z = roots.getZ(i)
    assert.ok(Math.abs(x) >= 19.18)
    assert.ok(Math.abs(roots.getY(i) + 0.01 - terrainAt(x, z)) < 0.001)
    if (x < -28 || x >= -24 || z < -32 || z >= -28) continue
    const key = Math.floor(x) + 100 * Math.floor(z)
    squares.set(key, (squares.get(key) ?? 0) + blades)
  }
  assert.equal(squares.size, 16)
  for (const count of squares.values()) assert.equal(count, 256)
  for (let i = 0; i < position.count; i += 5) {
    const p = (j: number) => new Vector3().fromBufferAttribute(position, i + j)
    assert.equal(p(0).y, 0)
    assert.equal(p(1).y, 0)
    assert.ok(p(4).y > p(2).y && p(2).y > 0)
    assert.ok(p(0).distanceTo(p(1)) > p(2).distanceTo(p(3)))
    assert.equal(uv.getY(i), 0)
    assert.equal(uv.getY(i + 4), 1)
  }
  g.dispose()
})

test('grass at both resolutions follows the pond rim and leaves its surface open', () => {
  for (const fine of [false, true]) {
    const patch = grassPatch(profiles.low, fine)
    const eye = new Vector3(pond.x, 1, pond.z)
    assert.equal(patch.update(eye), 0)
    eye.x += 90
    assert.ok(isWater(eye.x, eye.z))
    const count = patch.update(eye)
    assert.ok(count > 0)
    for (let i = 0; i < count; i++)
      assert.equal(isWater(patch.roots.getX(i), patch.roots.getZ(i)), false)
  }
})

test('fine grass culls unseen tiles, holds still while parked and restores roots and slopes on a return', () => {
  const patch = grassPatch(profiles.balanced, true)
  const camera = new PerspectiveCamera(45, 16 / 9, 0.44, 34000)
  const eye = camera.position.set(-60, 1, -105)
  const all = grassPatch(profiles.balanced, true).update(eye)
  function view(angle: number, detail = 1) {
    camera.rotation.y = angle
    const n = patch.update(eye, detail, camera)
    assert.ok(n > 0 && n < all)
    return { roots: patch.roots.array.slice(0, 4 * n), slopes: patch.slopes.array.slice(0, 2 * n) }
  }
  const start = view(0)
  const version = patch.roots.version
  view(0.03)
  assert.equal(patch.roots.version, version)
  const back = view(Math.PI)
  assert.notDeepEqual(back.roots, start.roots)
  assert.ok(view(Math.PI, 0).roots.length < back.roots.length)
  eye.z += 20000
  view(0)
  eye.z -= 20000
  assert.deepEqual(view(0), start)
})

test('grass leaves the carriageway open on both sides of the valley', () => {
  const patch = grassPatch(profiles.low)
  for (const side of [-1, 1]) {
    const house = layout(true).houses.find((h) => side * h.x > 500)!
    const road = offset(house, 0, house.setback)
    const total = patch.update(new Vector3(road.x, terrainAt(road.x, road.z) + 1, road.z))
    let left = 0,
      right = 0
    for (let i = 0; i < total; i++) {
      const x = patch.roots.getX(i),
        z = patch.roots.getZ(i)
      assert.equal(onLane(x, z), false)
      if (Math.hypot(x - road.x, z - road.z) > 7) continue
      const lateral = (x - road.x) * Math.sin(house.yaw) + (z - road.z) * Math.cos(house.yaw)
      assert.ok(Math.abs(lateral) > 2.5)
      if (lateral > 0) right++
      else left++
    }
    assert.ok(left && right)
  }
})

test('local air map carries both wind directions, stationary propwash and no stale trail after restart', () => {
  const air = surfaceAir()
  const sim = new FlightSim()
  const wake = new Wake()
  sim.position.x = 22
  const pixels = air.map.image.data
  assert.ok(pixels)
  for (const speed of [-5, 5]) {
    sim.wind.x = speed
    air.update(0, sim, wake, true)
    assert.equal(pixels[0], 128 + 6 * speed)
    assert.equal(pixels[2], 0)
  }
  sim.wind.x = 0
  sim.input.throttle = sim.input.brake = 1
  for (let i = 0; i < 240; i++) {
    sim.step()
    wake.step(sim)
  }
  air.update(sim.time, sim, wake, true)
  const held = pixels.slice()
  assert.ok(held.some((value, i) => i % 4 === 2 && value > 100 && held[i - 1] > 200))
  air.update(sim.time, sim, wake, true)
  assert.deepEqual(pixels, held)
  const restart = new FlightSim(true)
  wake.step(restart)
  air.update(0, restart, wake, false)
  assert.ok(pixels.every((value) => value === 0))
  air.map.dispose()
})
