import assert from 'node:assert/strict'
import test from 'node:test'
import { Mesh, Raycaster, Vector3 } from 'three'
import { createCapture } from '../src/capture.ts'
import { wheelPoints } from '../src/gear.ts'
import { DT, FlightSim } from '../src/simulation.ts'
import { bedAt, bridgeZ, pond, river, shoreline, WATER } from '../src/terrain.ts'
import { contactMesh, waterSections } from '../src/water-mesh.ts'

test('the signed bed depth in each water triangle follows the visible terrain at the shore', () => {
  const sections = waterSections()
  let crossings = 0
  for (const g of sections) {
    const { position, stream } = g.attributes
    const index = g.index!
    let wet = 0
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2)
      const depths = [stream.getZ(a), stream.getZ(b), stream.getZ(c)]
      if (Math.max(...depths) <= 0) continue
      wet++
      if (Math.min(...depths) > 0) continue
      crossings++
      const x = (position.getX(a) + position.getX(b) + position.getX(c)) / 3
      const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / 3
      assert.ok(Math.abs(WATER - bedAt(x, z) - (depths[0] + depths[1] + depths[2]) / 3) < 0.00001)
    }
    assert.ok(wet)
  }
  assert.ok(crossings > 10000)
})

test('rendered triangles agree with the surface probe within 2 cm at each extended tire', (t) => {
  const patch = contactMesh()
  const mesh = new Mesh(patch.geometry)
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  let maxError = 0,
    samples = 0
  function check(sim: FlightSim) {
    const { water, time, position, orientation } = sim
    assert.ok(patch.update(water, time, position))
    mesh.geometry.computeBoundingSphere()
    for (const wheel of wheelPoints) {
      const { x, z } = ray.ray.origin.fromArray(wheel).applyQuaternion(orientation).add(position)
      ray.ray.origin.y = 10
      const surface = water.sample(x, z, time)
      if (!surface) continue
      const hit = ray.intersectObject(mesh)[0]
      assert.ok(hit)
      maxError = Math.max(maxError, Math.abs(hit.point.y - surface.height))
      samples++
    }
  }
  const flight = createCapture('skim')
  for (let tick = 480; tick <= 587; tick += 4) {
    flight.advanceTo(tick * DT)
    check(flight.sim)
  }
  flight.advanceTo(5)
  check(flight.sim)
  const sim = new FlightSim(true)
  sim.wind.set(11, 0, 5)
  sim.weather.rain = 1
  sim.water.reset(sim)
  for (const z of [1023.9, 1024.1, bridgeZ, 15411, pond.z]) {
    const x = z === pond.z ? pond.x : river(z, true)
    for (const px of [x + 3.99, x + 4.01, z === pond.z ? x + 86 : shoreline(z, 1) - 4]) {
      sim.position.set(px, WATER + 1.7, z)
      sim.time += 7.035
      sim.wake.step(sim)
      check(sim)
    }
  }
  t.diagnostic(samples + ' wheel probes, peak error ' + (maxError * 1000).toFixed(3) + ' mm')
  assert.ok(samples >= 100 && maxError < 0.02)
})

test('the moving patch meets the mean plane, switches off and rebuilds identically on rewind', () => {
  const patch = contactMesh()
  const flight = createCapture('skim')
  function frame(t: number) {
    flight.advanceTo(t)
    const { water, time, position } = flight.sim
    assert.ok(patch.update(water, time, position))
    const { x, z: radius, y: z } = patch.bounds
    const attr = patch.geometry.attributes.position
    for (let i = 0; i < attr.count; i++) {
      if (Math.max(Math.abs(attr.getX(i) - x), Math.abs(attr.getZ(i) - z)) === radius)
        assert.equal(attr.getY(i), WATER)
    }
    return attr.array.slice()
  }
  const a = frame(4.7)
  assert.equal(patch.update(flight.sim.water, 5, new Vector3(0, 200, 1100)), false)
  assert.equal(patch.bounds.z, 0)
  assert.deepEqual(frame(4.7), a)
  frame(4.8)
  assert.deepEqual(frame(4.7), a)
})
