import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { playableAirport } from '../src/airport.ts'
import { DT, FlightSim } from '../src/simulation.ts'
import { runwayWaterMm } from '../src/weather.ts'

// Supply empty maps to exercise real geometry and materials without a canvas.
function field() {
  const blank = new T.CanvasTexture()
  const maps = { markings: blank, fabric: blank, apron: blank, bloom: blank, grain: new T.DataTexture() }
  return playableAirport({ maps })
}

test('wet lamps track runway water and disappear on returning to dry pavement', () => {
  const airport = field()
  const other = playableAirport(airport)
  const lamps = airport.root.getObjectByName('Lamp reflections')
  assert.ok(lamps instanceof T.InstancedMesh)
  assert.equal(lamps.material.fog, false)
  assert.ok(lamps.material.opacityNode)
  const reflection = (rain: number) => {
    airport.update(2, runwayWaterMm(rain), new T.Vector3())
    assert.equal(lamps.visible, rain > 0)
    return lamps.material.opacity
  }
  assert.equal(reflection(0), 0)
  const half = reflection(0.5)
  assert.ok(half > 0 && half < reflection(1))
  assert.equal(other.root.getObjectByName('Lamp reflections')?.visible, false)
  assert.equal(reflection(0), 0)
})

test('lamp reflections outlast a shower and the moving sheet, then vanish with the last pools', () => {
  const airport = field()
  const lamps = airport.root.getObjectByName('Lamp reflections')
  assert.ok(lamps instanceof T.InstancedMesh)
  const sim = new FlightSim()
  sim.wind.set(0, 0, 0)
  let time = 0
  function advance(rain: number, seconds: number) {
    sim.weather.rain = rain
    for (let i = 0; i < seconds / DT; i++) sim.film.step(sim, DT)
    time += seconds
    airport.update(time, sim.film, sim.wind)
  }
  advance(1, 60)
  assert.ok(lamps.visible && sim.film.pavement.speed > 0)
  advance(0, 40)
  assert.equal(sim.film.pavement.speed, 0)
  assert.ok(lamps.visible && sim.film.pavement.level > 0)
  advance(0, 60)
  assert.equal(lamps.visible, false)
})

test('windsock hangs in calm air, trails downwind on each axis and reconstructs on seek', () => {
  const airport = field()
  const cloth = airport.root.getObjectByName('Windsock')
  assert.ok(cloth instanceof T.Mesh)
  const position = cloth.geometry.getAttribute('position')
  const tip = (time: number, x: number, z: number) => {
    airport.update(time, 0, new T.Vector3(x, 0, z))
    // The open cylinder starts at the pole and ends at the loose tail.
    return new T.Vector3()
      .fromBufferAttribute(position, position.count - 1)
      .applyQuaternion(cloth.quaternion)
  }
  assert.ok(tip(0, 0, 0).y < -3)
  const east = tip(2, 8, 0)
  assert.ok(east.x > 3.3 && east.y > -0.6)
  assert.notDeepEqual(tip(2.5, 8, 0), east)
  assert.ok(tip(3, -8, 0).x < -3.3)
  assert.ok(tip(4, 0, 8).z > 3.3)
  assert.ok(tip(5, 0, -8).z < -3.3)
  assert.deepEqual(tip(2, 8, 0), east)
})
