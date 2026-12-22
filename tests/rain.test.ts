import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { profiles } from '../src/quality.ts'
import { createFlightRain } from '../src/rain.ts'

test('heavy rain draws a much denser stable subset on every preset, including Auto reductions', () => {
  const camera = new PerspectiveCamera()
  const wind = new Vector3(3, 0, 1.5)
  const velocity = new Vector3(0, 0, -30)
  const drift = new Vector3(306, -1326, 153)
  for (const profile of Object.values(profiles)) {
    const rain = createFlightRain(profile)
    const { geometry } = rain.mesh
    const drops = geometry.getAttribute('drop')
    const initial = drops.array.slice()
    function draw(amount: number) {
      rain.fly(camera, amount, wind, velocity, drift)
      assert.equal(rain.mesh.visible, amount > 0)
      return geometry.instanceCount
    }
    const half = draw(0.5)
    const full = draw(1)
    assert.ok(full > 4 * half && half > 0)
    assert.equal(full, drops.count)
    assert.equal(full, profile.flightDrops)
    rain.setDetail(0)
    assert.equal(draw(1), full / 2)
    assert.equal(draw(0), 0)
    camera.position.set(-2, 5, 20000)
    camera.lookAt(2, 0, 19980)
    rain.setDetail(1)
    assert.equal(draw(1), full)
    assert.deepEqual(rain.mesh.position, camera.position)
    assert.deepEqual(drops.array, initial)
  }
  assert.deepEqual(wind.toArray(), [3, 0, 1.5])
  assert.deepEqual(velocity.toArray(), [0, 0, -30])
  assert.deepEqual(drift.toArray(), [306, -1326, 153])
})
