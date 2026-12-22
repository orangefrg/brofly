import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { mountains, playableMountains } from '../src/alpine.ts'
import { createSky } from '../src/clouds.ts'
import { ease } from '../src/flight.ts'
import { profiles } from '../src/quality.ts'

function ridges() {
  const sky = createSky(new T.Scene(), new T.Texture(), new T.FogExp2(0x919aaa), new T.Vector2())
  return playableMountains(profiles.low, sky, new T.DirectionalLight())
}

test('playable ridges preserve the replay silhouette and close the lighting and snow seam', () => {
  const replay = mountains(profiles.low)
  const flight = ridges()
  assert.ok(replay.material.vertexColors)
  assert.ok(replay.geometry.hasAttribute('color'))
  assert.ok(!flight.geometry.hasAttribute('color'))
  const original = replay.geometry.getAttribute('position')
  const { position, normal, snowCover } = flight.geometry.attributes
  assert.equal(position.count, original.count)
  const cols = profiles.low.peakCols
  for (let i = 0; i < position.count; i++) {
    assert.ok(Math.abs(position.getX(i) - original.getX(i)) < 1e-6)
    assert.equal(position.getY(i), original.getY(i))
    assert.equal(position.getZ(i), original.getZ(i))
    if (i % (cols + 1)) continue
    for (const v of [position, normal]) {
      assert.equal(v.getX(i), v.getX(i + cols))
      assert.equal(v.getY(i), v.getY(i + cols))
      assert.equal(v.getZ(i), v.getZ(i + cols))
    }
    assert.equal(snowCover.getX(i), snowCover.getX(i + cols))
  }
})

test('snow stays off the valley floor and recedes on cliffs, with mipmapped ice flecks', () => {
  const { geometry, material } = ridges()
  const { position, normal, snowCover } = geometry.attributes
  let summits = 0,
    cliffs = 0
  for (let i = 0; i < position.count; i++) {
    const up = normal.getY(i)
    const height = position.getY(i)
    const snow = snowCover.getX(i)
    assert.ok(up > 0 && snow >= 0 && snow <= 1)
    if (height < 610) assert.equal(snow, 0)
    if (height > 1700 && up > 0.64) {
      assert.equal(snow, 1)
      summits++
    }
    if (height > 1100 && up < 0.55) {
      assert.ok(snow <= ease((up - 0.22) * 2.4) + 1e-6)
      cliffs++
    }
  }
  assert.ok(summits > 0 && cliffs > 0)
  assert.ok(material.map?.generateMipmaps)
  assert.equal(material.map.minFilter, T.LinearMipmapLinearFilter)
})
