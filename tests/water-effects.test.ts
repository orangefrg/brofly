import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { createCapture } from '../src/capture.ts'
import { profiles } from '../src/quality.ts'
import { DT, FlightSim } from '../src/simulation.ts'
import { createSpray } from '../src/spray.ts'
import { pond, WATER } from '../src/terrain.ts'
import { contactMesh } from '../src/water-mesh.ts'

const camera = new PerspectiveCamera()

test('a dry river skim throws water without loading a tire and replays the same jets', () => {
  const capture = createCapture('skim')
  const low = createSpray(profiles.low)
  const high = createSpray(profiles.high)
  function draw(time: number) {
    capture.advanceTo(time, (sim) => {
      low.step(sim)
      high.step(sim)
    })
    low.update(capture.sim, camera)
    high.update(capture.sim, camera)
    const { attributes, drawRange } = low.mesh.geometry
    return attributes.position.array.slice(0, drawRange.count * 2)
  }
  draw(4.8)
  assert.equal(low.counts.water, 0)
  // The first water quads are the newest particles. Only the right
  // main has entered, with one jet on either side of that tire.
  const first = draw(587 * DT)
  const [contact] = capture.sim.hydro.contacts
  assert.equal(contact.wheel, 1)
  const offsets = Array.from(
    { length: low.counts.water },
    (_, i) => (first[12 * i] + first[12 * i + 6]) / 2 - contact.point.x,
  )
  assert.ok(Math.min(...offsets) < 0 && Math.max(...offsets) > 0)
  assert.ok(offsets.every((x) => Math.abs(x) < 0.09))
  const jets = draw(5)
  assert.ok(low.counts.water > 0 && high.counts.water > low.counts.water)
  assert.equal(low.counts.wheel, 0)
  assert.ok(jets.every(Number.isFinite))
  assert.deepEqual(draw(5), jets)
  draw(4.8)
  assert.equal(low.counts.water, 0)
  for (let tick = 577; tick < 600; tick++) draw(tick * DT)
  assert.deepEqual(draw(5), jets)
})

test('a terminal splash rises and clears while the flight clock stays frozen', () => {
  const sim = new FlightSim(true)
  sim.position.set(pond.x, WATER + 1.4, pond.z)
  sim.velocity.set(0, -18, -27)
  sim.wind.setScalar(0)
  const effect = createSpray(profiles.low)
  for (let i = 0; i < 20 && !sim.end; i++) {
    sim.step()
    effect.step(sim)
  }
  assert.equal(sim.end?.title, 'Crash')
  const { time } = sim
  function top() {
    effect.update(sim, camera)
    const { attributes, drawRange } = effect.mesh.geometry
    let peak = WATER
    for (let i = 0; i < drawRange.count / 6; i++) {
      const pos = attributes.position
      peak = Math.max(peak, (pos.getY(i * 4) + pos.getY(i * 4 + 2)) / 2)
    }
    return peak
  }
  const initial = top()
  assert.ok(effect.counts.water > 0)
  for (let i = 0; i < 18; i++) sim.advanceWater(DT)
  assert.ok(top() > initial + 0.5)
  for (let i = 0; i < 144; i++) sim.advanceWater(DT)
  effect.update(sim, camera)
  assert.equal(sim.time, time)
  assert.equal(effect.mesh.geometry.drawRange.count, 0)
})

test('the moving patch samples the solver foam once per vertex and clears it on restart', () => {
  const patch = contactMesh()
  const sim = new FlightSim(true)
  const { water, position } = sim
  position.set(pond.x, WATER + 1, pond.z)
  water.grid.deposit(pond.x, pond.z, new Vector3(0, -120, -150))
  water.grid.step(DT)
  assert.ok(patch.update(water, sim.time, position))
  const { position: vertices, contactFoam } = patch.geometry.attributes
  const first = contactFoam.array.slice()
  assert.ok(first.some((a) => a > 0))
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i)
    const z = vertices.getZ(i)
    const r = Math.hypot(x - pond.x, z - pond.z)
    if (r < 7) assert.ok(Math.abs(first[i] - water.grid.foamAt(x, z)) < 1e-6)
    if (r >= 12) assert.equal(first[i], 0)
  }
  patch.update(water, sim.time, position)
  assert.deepEqual(contactFoam.array, first)
  water.reset(sim)
  patch.update(water, sim.time, position)
  assert.ok(contactFoam.array.every((a) => a === 0))
})
