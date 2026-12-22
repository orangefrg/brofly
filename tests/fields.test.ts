import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { groundTexture, onLane, routePatch } from '../src/fields.ts'
import { profiles } from '../src/quality.ts'
import { layout, offset, routePitch, routeVertex, TILE } from '../src/terrain.ts'

test('route patches agree on height, material coordinates and lighting across both tile edges', () => {
  const n = TILE / routePitch
  const vertex = (patch: T.PlaneGeometry, i: number, j: number) => {
    const k = j * (n + 1) + i
    const { position, normal, uv, lanes } = patch.attributes
    const x = position.getX(k),
      z = position.getZ(k)
    assert.equal(position.getY(k), routeVertex(x, z))
    const direction = new T.Vector3().fromBufferAttribute(normal, k)
    assert.ok(direction.y > 0 && Math.abs(direction.length() - 1) < 1e-6)
    const road = [lanes.getX(k), lanes.getY(k), lanes.getZ(k), lanes.getW(k)]
    return [x, z, direction.toArray(), uv.getX(k), uv.getY(k), road]
  }
  // A river crossing, the ridge, steep foothills and the departure airfield.
  for (const [i, j] of [
    [-1, 0],
    [-2, 9],
    [3, 7],
    [0, 19],
  ]) {
    const patch = routePatch(i * TILE, j * TILE)
    const east = routePatch((i + 1) * TILE, j * TILE)
    const south = routePatch(i * TILE, (j + 1) * TILE)
    for (let k = 0; k <= n; k++) {
      assert.deepEqual(vertex(patch, n, k), vertex(east, 0, k))
      assert.deepEqual(vertex(patch, k, n), vertex(south, k, 0))
    }
  }
})

test('village paths meet continuous five-metre lanes with room for grass beyond the shoulders', () => {
  const { houses } = layout(true)
  assert.ok(houses.length > 0)
  for (const house of houses) {
    for (const d of [-4, -2, 0, 2, 4]) {
      const p = offset(house, 0, house.setback + d)
      assert.equal(onLane(p.x, p.z), Math.abs(d) <= 2)
    }
  }
})

test('repeatable ground maps filter to neutral normals and different roughness for stubble and gravel', () => {
  function sample(kind: 'stubble' | 'gravel') {
    const map = groundTexture(kind, profiles.low)
    assert.equal(map.wrapS, T.RepeatWrapping)
    assert.equal(map.wrapT, T.RepeatWrapping)
    assert.ok(map.generateMipmaps)
    assert.equal(map.minFilter, T.LinearMipmapLinearFilter)
    const data = map.image.data
    assert.ok(data)
    assert.deepEqual(data, groundTexture(kind, profiles.low).image.data)
    const average = [0, 0, 0, 0]
    for (let k = 0; k < data.length; k++) average[k % 4] += (4 * data[k]) / data.length
    assert.ok(Math.abs(average[0] - 127.5) < 1)
    assert.ok(Math.abs(average[1] - 127.5) < 1)
    return average[3]
  }
  assert.ok(sample('gravel') < sample('stubble'))
})
