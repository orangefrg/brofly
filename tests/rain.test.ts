import assert from 'node:assert/strict'
import test from 'node:test'
import { InstancedBufferGeometry, MathUtils, Matrix3, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { nearSpan, rainImpacts } from '../src/rain-impacts.ts'
import { profiles } from '../src/quality.ts'
import { createFlightRain, rainSegment, rainShutter } from '../src/rain.ts'
import { FlightSim } from '../src/simulation.ts'
import { fade, groundAt } from '../src/terrain.ts'

test('heavy rain draws a much denser stable subset on every preset, including Auto reductions', () => {
  const camera = new PerspectiveCamera()
  const wind = new Vector3(3, 0, 1.5)
  const velocity = new Vector3(0, 0, -30)
  const drift = new Vector3(306, -1326, 153)
  const sim = new FlightSim()
  for (const profile of Object.values(profiles)) {
    const rain = createFlightRain(profile)
    const { geometry } = rain.mesh
    const drops = geometry.getAttribute('drop')
    const initial = drops.array.slice()
    function draw(amount: number) {
      rain.fly(camera, amount, wind, velocity, drift, sim, 102, wind, 1, 0)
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

test('orbit changes the projected streak, pause preserves it and a seek discards it', () => {
  const sim = new FlightSim()
  const camera = new PerspectiveCamera()
  const shutter = rainShutter()
  const step = (time: number) => shutter.update(camera, sim, time, sim.wind, sim.velocity)
  camera.position.copy(sim.position).add(new Vector3(0, 0, 20))
  camera.lookAt(sim.position)
  step(1)
  const parked = shutter.velocity.value.clone()
  assert.deepEqual(parked.toArray(), [0, -13, 1.5])
  camera.position.x += 0.2
  camera.lookAt(sim.position)
  step(1.02)
  const moving = shutter.velocity.value.clone()
  const spin = shutter.angular.value.clone()
  assert.ok(Math.abs(moving.x + 10) < 1e-8 && Math.abs(spin.y - 0.5) < 0.001)
  // The eye turns to hold the plane fixed. At its range both effects cancel.
  const relative = sim.position.clone().sub(camera.position).cross(spin)
  assert.ok(Math.abs(moving.x + relative.x) < 0.001)
  step(1.02)
  assert.deepEqual(shutter.velocity.value, moving)
  assert.deepEqual(shutter.angular.value, spin)
  step(0)
  assert.deepEqual(shutter.velocity.value, parked)
  assert.equal(shutter.angular.value.length(), 0)
})

test('a splash follows its incoming world velocity and respects hangars and the parked plane', () => {
  const age = 0.075
  const wind = new Vector3(4, 0, 0)
  const ground = groundAt(0, 0)
  const p = rainImpacts(
    Float32Array.of(0.5 + (age * wind.x) / nearSpan, 0.5 - (age * 13) / nearSpan, 0.5, 0),
  )
  const eye = new Vector3(0, ground, 19900)
  const plane = new Vector3(0, 1.4, 19980)
  const drift = new Vector3()
  const draw = () => p.update(1, eye, new Vector3(), drift, wind, plane, new Matrix3())
  assert.equal(draw(), 1)
  const x = p.hits.getX(0)
  assert.ok(Math.abs(x - (4 * 0.09 + 0.55) * age) < 1e-5)
  assert.ok(Math.abs(p.hits.getY(0) - (0.013 + 4.905 * age * (0.18 - age))) < 1e-5)
  eye.x += 10
  drift.x -= 10 / nearSpan
  assert.equal(draw(), 1)
  assert.ok(Math.abs(p.hits.getX(0) + eye.x - x) < 1e-5)
  plane.z = eye.z
  assert.equal(draw(), 0)
  drift.x = 0
  for (const z of [-252, 19748]) {
    eye.set(62, ground, z)
    assert.equal(draw(), 0)
  }
  eye.set(0, ground, 19900)
  assert.equal(draw(), 0)
  plane.z += 80
  assert.equal(draw(), 1)
  assert.equal(p.hits.getX(0), x)
})

test('rain shafts fade continuously across the runway, a slope and a roof at 153 ft', () => {
  const eye = 153 * 0.3048 + 4.2
  const segment = (range: number) => rainSegment(range, fade, MathUtils.lerp)
  assert.equal(segment(48).coverage, 0)
  assert.equal(segment(1500).coverage, 1)
  for (const surface of [() => groundAt(0, 0), () => 11.35, (x: number) => 0.14 * x]) {
    // Move the first solid hit through the former 164 m cylinder.
    let previous = 0
    for (let x = 0; x <= 300; x += 0.25) {
      const height = surface(x)
      const ray = new Vector3(0, height - eye, -x)
      const horizon = ray.clone().normalize()
      const horizontal = Math.hypot(horizon.x, horizon.z)
      const { coverage, radius } = segment(ray.length() * horizontal)
      assert.ok(coverage >= previous && coverage - previous < 0.003)
      if (coverage > 0) {
        const y = eye + (horizon.y * radius) / horizontal
        assert.ok(y >= height && y <= eye)
      }
      previous = coverage
    }
    assert.equal(previous, 1)
  }
})

test('every rain tier uses local rain for drops and global storm intensity for the landing lights', () => {
  const sim = new FlightSim()
  sim.weather.rain = 1
  const camera = new PerspectiveCamera()
  camera.position.copy(sim.position).add(new Vector3(0, 3, 20))
  camera.lookAt(sim.position)
  for (const profile of Object.values(profiles)) {
    const rain = createFlightRain(profile)
    const draw = (amount: number, flash = 0) => {
      rain.fly(camera, amount, sim.wind, sim.velocity, new Vector3(), sim, 0, sim.wind, 0, flash)
      return rain.mesh.geometry.instanceCount
    }
    const full = draw(1)
    for (const batch of [rain.mesh, ...rain.mesh.children]) {
      assert.ok(batch instanceof Mesh && !Array.isArray(batch.material))
      assert.ok(batch.material.depthTest && !batch.material.depthWrite)
      assert.ok(batch.geometry instanceof InstancedBufferGeometry)
      assert.ok(batch.geometry.instanceCount > 0)
    }
    assert.ok(rain.light.lamps.value > 0)
    const night = rain.light.brightness.value
    draw(1, 1)
    assert.ok(rain.light.brightness.value > night)
    const mid = draw(0.5)
    assert.ok(mid < full && mid > 0)
    assert.equal(draw(0), 0)
    assert.ok(!rain.mesh.visible)
    assert.ok(rain.light.lamps.value > 0)
    assert.equal(draw(1), full)
  }
})
