import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { dripPoints } from '../src/airframe-points.ts'
import { createAirframeRain } from '../src/airframe-rain.ts'
import { profiles } from '../src/quality.ts'
import { DT, FlightSim } from '../src/simulation.ts'
import { cloudThickness } from '../src/sky-field.ts'

test('wet skin keeps the paint atlas, canopy transparency and shared hinge materials on all presets', () => {
  for (const profile of Object.values(profiles)) {
    const plane = new T.Group()
    const atlas = new T.Texture()
    const paint = new T.MeshStandardMaterial({ name: 'Paint', map: atlas })
    const glass = new T.MeshStandardMaterial({
      name: 'Glass',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
    const trim = new T.MeshStandardMaterial({ name: 'Trim' })
    const geometry = new T.PlaneGeometry()
    const wing = new T.Mesh(geometry, paint)
    const flap = new T.Mesh(geometry, paint)
    const canopy = new T.Mesh(geometry, glass)
    const hub = new T.Mesh(geometry, trim)
    plane.add(wing, flap, canopy, hub)
    const rain = createAirframeRain(profile, plane)
    const skin = wing.material as T.Material
    assert.ok(skin instanceof T.MeshStandardNodeMaterial)
    assert.ok(skin.roughnessNode)
    assert.equal(!!skin.normalNode, profile.id !== 'low')
    assert.equal(skin.map, atlas)
    assert.equal(flap.material, wing.material)
    assert.equal(hub.material, trim)
    assert.notEqual(canopy.material, glass)
    assert.equal(canopy.material.transparent, true)
    assert.equal(canopy.material.opacity, glass.opacity)
    assert.equal(canopy.material.depthWrite, false)
    rain.dispose()
  }
})

test('rain pools on top, follows changing wind, drains in flight and stops above the cloud deck', () => {
  const rain = createAirframeRain(profiles.high, new T.Group())
  const { positive, negative, runoff } = rain.film
  const sim = new FlightSim()
  sim.orientation.identity()
  sim.wind.set(0, 0, 0)
  rain.step(sim)
  sim.weather.rain = 1
  rain.step(sim, 0.1)
  const early = positive.y
  assert.ok(early > 0 && early < 0.5)
  rain.step(sim, 2)
  assert.ok(positive.y > 0.95)
  assert.ok(positive.x > 0 && positive.x < positive.y)
  assert.equal(negative.y, 0)
  assert.ok(runoff.y < 0)
  assert.equal(runoff.z, 0)
  sim.wind.x = 12
  rain.step(sim, 5)
  assert.ok(negative.x > positive.x)
  const wetPort = negative.x
  sim.wind.x = -12
  rain.step(sim, 5.1)
  assert.ok(negative.x > wetPort * 0.9 && negative.x < wetPort)
  rain.step(sim, 8)
  assert.ok(positive.x > negative.x)
  sim.velocity.z = -40
  rain.step(sim, 10)
  assert.ok(runoff.z > 0.15 && runoff.x < 0)
  assert.ok(negative.z > positive.z)
  sim.position.y = sim.weather.environment.cloudBase + cloudThickness
  rain.step(sim, 11)
  assert.ok(positive.y < 0.95 && positive.y > 0.5)
  rain.step(sim, 75)
  assert.equal(positive.length() + negative.length(), 0)
  assert.equal(sim.time, 0)
  assert.equal(sim.weather.rain, 1)
})

test('pooled drips leave the live trailing edge, drift with wind and fade outside the close orbit', () => {
  const sim = new FlightSim()
  sim.weather.rain = 1
  sim.surfaces.flaps = 0
  sim.orientation.identity()
  sim.wind.set(5, 0, 0)
  const camera = new T.PerspectiveCamera()
  camera.position.copy(sim.position).addScalar(5)
  const rain = createAirframeRain(profiles.balanced, new T.Group())
  const { root } = rain
  const matrix = new T.Matrix4()
  function first() {
    root.getMatrixAt(0, matrix)
    return new T.Vector3().setFromMatrixPosition(matrix).sub(sim.position)
  }
  let time = 0
  while (time < 1 && !root.visible) {
    rain.update(sim, camera, time)
    time += DT
  }
  assert.equal(root.count, 1)
  const atEdge = first()
  assert.ok(dripPoints.some((p) => atEdge.distanceTo(new T.Vector3(...p)) < 0.002))
  rain.update(sim, camera, time + 0.2)
  const fallen = first()
  assert.ok(fallen.x > atEdge.x + 0.15)
  assert.ok(fallen.y < atEdge.y - 0.1)
  const frozen = root.instanceMatrix.array.slice()
  camera.position.copy(sim.position).addScalar(25)
  rain.update(sim, camera, time + 0.2)
  assert.equal(root.visible, false)
  camera.position.copy(sim.position).addScalar(-5)
  rain.update(sim, camera, time + 0.2)
  assert.deepEqual(root.instanceMatrix.array, frozen)
  rain.setDetail(0)
  rain.update(sim, camera, time + 0.2)
  assert.deepEqual(first(), fallen)
  assert.ok(matrix.getMaxScaleOnAxis() < 0.008)
  sim.weather.rain = 0
  rain.update(sim, camera, time + 60)
  assert.equal(root.count, 0)
})

test('actuator deflection, seek and preview reset preserve the fixed-step emission sequence', () => {
  const sim = new FlightSim()
  sim.weather.rain = 1
  sim.orientation.identity()
  sim.localWind.set(0, 0, 0)
  const camera = new T.PerspectiveCamera()
  camera.position.copy(sim.position)
  const rain = createAirframeRain(profiles.ultra, new T.Group())
  const { root } = rain
  function flight(stride: number, flaps: number) {
    sim.time = 0
    sim.surfaces.flaps = flaps
    rain.update(sim, camera, 2)
    for (let tick = 1; tick <= 120; tick++) {
      sim.time = tick * DT
      rain.step(sim)
      if (!(tick % stride)) rain.update(sim, camera)
    }
    assert.ok(root.count > 0 && root.count < root.instanceMatrix.count)
    return root.instanceMatrix.array.slice(0, root.count * 16)
  }
  const neutral = flight(1, 0)
  assert.deepEqual(flight(8, 0), neutral)
  const down = flight(4, 1)
  let lowered = 0
  for (let i = 12; i < down.length; i += 16) {
    if (Math.abs(neutral[i]) > 3.4) assert.equal(down[i + 1], neutral[i + 1])
    else {
      assert.ok(down[i + 1] < neutral[i + 1] - 0.15)
      lowered++
    }
  }
  assert.ok(lowered > 0)
  sim.weather.rain = 0
  sim.time = DT
  rain.update(sim, camera)
  assert.equal(root.count, 0)
  assert.equal(rain.film.positive.length(), 0)
})

test('replacing the renderer during drying keeps the film, falling drops and future outlet sequence', () => {
  const previous = createAirframeRain(profiles.low, new T.Group())
  const next = createAirframeRain(profiles.ultra, new T.Group())
  const sim = new FlightSim()
  const camera = new T.PerspectiveCamera()
  camera.position.copy(sim.position)
  sim.weather.rain = 1
  for (let i = 0; i <= 360; i++) {
    sim.time = i * DT
    if (i === 300) sim.weather.rain = 0
    previous.step(sim)
  }
  const snapshot = previous.snapshot()
  next.restore(snapshot)
  assert.ok(snapshot.positive.y > 0.8)
  for (let i = 360; i <= 480; i += 4) {
    sim.time = i * DT
    previous.update(sim, camera)
    next.update(sim, camera)
    assert.ok(next.root.count > 0)
    assert.equal(next.root.count, previous.root.count)
    const count = next.root.count * 16
    assert.deepEqual(
      next.root.instanceMatrix.array.slice(0, count),
      previous.root.instanceMatrix.array.slice(0, count),
    )
    assert.deepEqual(next.film.positive, previous.film.positive)
    assert.deepEqual(next.film.negative, previous.film.negative)
  }
  assert.ok(next.film.positive.y < snapshot.positive.y)
})
