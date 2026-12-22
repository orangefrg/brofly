import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { createAircraft } from '../src/aircraft.ts'
import { dripPoints, exhaustPoints, wingtipPoints } from '../src/airframe-points.ts'
import { createCapture } from '../src/capture.ts'
import { travel, wheelPoints, wheelRadius } from '../src/gear.ts'
import { FlightMotion } from '../src/flight-motion.ts'
import { wheelHeightAt } from '../src/ground-surface.ts'
import { FlightSim } from '../src/simulation.ts'
import { solidAt } from '../src/terrain.ts'

function fixture() {
  const plane = createAircraft(true)
  const { root } = plane
  function pose(sim: FlightSim, phase = 0) {
    root.position.copy(sim.position)
    root.quaternion.copy(sim.orientation)
    plane.update(sim.time, 0, sim.surfaces, sim.gearState.wheels, phase)
    root.updateMatrixWorld()
  }
  function part(name: string) {
    const p = root.getObjectByName(name)
    assert.ok(p, name)
    return p
  }
  const wheels = part('Wheels')
  assert.ok(wheels instanceof T.InstancedMesh)
  return { part, pose, wheels, root }
}

test('the parked mesh rests on all three contact patches and the nose fork follows steering', () => {
  const { pose, part, wheels } = fixture()
  const sim = new FlightSim()
  const matrix = new T.Matrix4()
  for (const yaw of [0, 1, -1]) {
    sim.input.yaw = yaw
    sim.actuate(1, true)
    pose(sim)
    for (const [i, wheel] of sim.gearState.wheels.entries()) {
      wheels.getMatrixAt(i, matrix)
      const axle = new T.Vector3().setFromMatrixPosition(matrix)
      const [x, bottom, z] = wheelPoints[i]
      const radius = wheelRadius(wheel.nose)
      assert.ok(axle.distanceTo(new T.Vector3(x, bottom + wheel.compression + radius, z)) < 1e-6)
      const point = axle.applyMatrix4(wheels.matrixWorld)
      const height = wheelHeightAt(point.x, point.z, solidAt(point.x, point.z))
      assert.ok(Math.abs(point.y - radius - height) < 0.001)
      const leg = part(['Main gear L', 'Main gear R', 'Nose gear'][i]) as T.Mesh
      assert.equal(leg.morphTargetInfluences![0], wheel.compression / travel)
      const axis = new T.Vector3(1, 0, 0).transformDirection(matrix)
      assert.ok(Math.abs(axis.z - Math.sin(wheel.steering)) < 1e-6)
    }
    assert.equal(part('Nose gear').rotation.y, -sim.gearState.wheels[2].steering)
  }
})

test('control surfaces, moving drip points and fixed outlets share the N62PB rig', () => {
  const { pose, part } = fixture()
  const sim = new FlightSim()
  sim.orientation.identity()
  sim.position.set(0, 0, 0)
  sim.input.flaps = 0
  sim.actuate(2, true)
  pose(sim)
  const world = (name: string) => part(name).getWorldPosition(new T.Vector3())
  for (const [i, p] of dripPoints.entries())
    assert.ok(world('Drip ' + i).distanceTo(new T.Vector3(...p)) < 1e-6)
  Object.assign(sim.input, { roll: 1, pitch: 1, flaps: 1, yaw: 1, spoilers: 1 })
  sim.actuate(4, true)
  pose(sim)
  for (const [i, suffix] of [' L', ' R'].entries()) {
    assert.deepEqual(world('Exhaust' + suffix).toArray(), exhaustPoints[i])
    assert.deepEqual(world('Vortex' + suffix).toArray(), wingtipPoints[i])
    assert.ok(part('Position light' + suffix) && part('Landing light' + suffix))
    for (const [panel, angle] of [
      ['Flap', 30],
      ['Aileron', i ? 22 : 15],
      ['Elevator', 24],
      ['Spoiler', (0.86 * 180) / Math.PI],
    ] as const) {
      const actual = part(panel + suffix).quaternion.angleTo(new T.Quaternion())
      assert.ok(Math.abs(actual - T.MathUtils.degToRad(angle)) < 1e-6)
    }
  }
  assert.ok(
    Math.abs(part('Rudder').quaternion.angleTo(new T.Quaternion()) - T.MathUtils.degToRad(28)) < 1e-6,
  )
  for (const [i, [x, y]] of dripPoints.entries()) {
    const displacement = world('Drip ' + i).y - y
    assert.ok(x > 3.4 ? displacement > 0.06 : displacement < -0.05)
  }
})

test('gear doors, wheels and suspension follow the recorded gear cycle', () => {
  const { pose, part, wheels } = fixture()
  const flight = createCapture('wet-takeoff')
  const matrix = new T.Matrix4()
  for (const t of [15, 20, 22, 24.5, 27]) {
    flight.advanceTo(t)
    const { sim } = flight
    pose(sim)
    assert.equal(wheels.visible, t !== 22)
    for (const name of ['Main door L', 'Main door R', 'Nose door L', 'Nose door R']) {
      assert.equal(Math.abs(part(name).rotation.z) > 1, t !== 22)
    }
    if (t === 22) continue
    for (const [i, wheel] of sim.gearState.wheels.entries()) {
      wheels.getMatrixAt(i, matrix)
      const leg = part(['Main gear L', 'Main gear R', 'Nose gear'][i]) as T.Mesh
      assert.equal(leg.morphTargetInfluences![0], wheel.compression / travel)
      assert.equal(leg.quaternion.angleTo(new T.Quaternion()) > 0.1, t === 20 || t === 24.5)
      const rotation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(matrix))
      const expected = leg.quaternion
        .clone()
        .multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -wheel.angle))
      assert.ok(rotation.angleTo(expected) < 0.001)
    }
  }
})

test('the prop switches from disc to individual blades and holds its final phase', () => {
  const { pose, part } = fixture()
  const flight = createCapture('walkaround')
  const motion = new FlightMotion()
  const blades = part('Propeller blades')
  function at(t: number) {
    flight.advanceTo(t, (sim) => motion.advance(sim))
    pose(flight.sim, motion.phase)
    return blades.rotation.z
  }
  at(5)
  assert.equal(blades.visible, false)
  const moving = at(12)
  assert.equal(blades.visible, true)
  const stopped = at(19)
  assert.notEqual(stopped, moving)
  assert.equal(at(31), stopped)
  assert.equal(at(19), stopped)
})
