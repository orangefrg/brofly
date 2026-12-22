import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler } from 'three'
import { DEG, DT, FlightSim, groundAt } from '../src/simulation.ts'
import { travel, wheelPoints } from '../src/gear.ts'

function run(s: FlightSim, seconds: number) {
  for (let i = 0; i < Math.round(seconds / DT); i++) s.step()
}

// An unassisted 28 m/s touchdown with cold wheels in still air.
function landing(sink = 1, side = 0, bank = 0, pitch = 0, x = 0) {
  const s = new FlightSim(true)
  s.assists = false
  s.wind.set(0, 0, 0)
  s.velocity.set(side, -sink, -28)
  s.pitch = pitch / DEG
  s.bank = bank / DEG
  s.orientation.setFromEuler(new Euler(s.pitch, 0, -s.bank, 'YXZ'))
  const lowest = Math.min(
    ...wheelPoints.map(([x, y, z]) => s.position.clone().set(x, y, z).applyQuaternion(s.orientation).y),
  )
  s.position.set(x, groundAt(x, -120) - lowest + 0.003, -120)
  Object.assign(s.input, { throttle: 0, spoilers: 1, brake: 1 })
  return s
}

test('loaded struts settle level and the brakes hold a stationary full-power run-up', () => {
  const s = new FlightSim()
  const [left, right, nose] = s.gearState.wheels
  const start = s.position.clone()
  assert.ok(Math.abs(left.load + right.load + nose.load - 9.81 * s.mass) < 0.01)
  assert.ok(left.compression > 0.04 && left.compression === nose.compression)
  assert.ok(left.compression > new FlightSim(false, 0.1).gearState.wheels[0].compression)
  s.input.throttle = s.input.brake = s.input.yaw = 1
  run(s, 10)
  assert.ok(start.distanceTo(s.position) < 0.02 && Math.abs(s.velocity.y) < 0.02)
  assert.ok(Math.abs(s.heading * DEG) < 0.3)
  assert.equal(s.gearState.skidDistance, 0)
  s.input.brake = s.input.yaw = 0
  run(s, 4)
  assert.ok(s.velocity.z < -6 && left.omega > 20 && nose.omega > left.omega)
})

test('suspension compresses further on harder landings and rebounds without suction', () => {
  function drop(sink: number) {
    const s = landing(sink)
    let peak = 0,
      load = 0
    for (let i = 0; i < 1 / DT; i++) {
      s.step()
      const g = s.gearState
      for (const w of g.wheels) {
        assert.ok(w.load >= 0 && w.compression >= 0 && w.compression <= travel)
        peak = Math.max(peak, w.compression)
      }
      load = Math.max(load, g.force.y / (9.81 * s.mass))
    }
    assert.ok(s.grounded && !s.damage && Math.abs(s.velocity.y) < 0.05)
    assert.ok(s.gearState.wheels.every((w) => w.compression < peak))
    return { peak, load }
  }
  const normal = drop(1),
    hard = drop(3)
  assert.ok(normal.load < 3 && hard.load > normal.load && hard.load < 7)
  assert.ok(hard.peak > normal.peak + 0.025 && hard.peak < travel)
})

test('banked touchdowns load the low main first on both sides', () => {
  for (const sign of [-1, 1]) {
    const s = landing(2, 0, 6 * sign, 3)
    run(s, 3 * DT)
    const [left, right, nose] = s.gearState.wheels
    assert.ok((right.compression - left.compression) * sign > 0.02)
    assert.ok((right.load - left.load) * sign > 0 && nose.load === 0)
    assert.ok(s.rollRate * sign < 0)
  }
})

test('a nose-first overload can bottom the strut after initial contact', () => {
  const s = landing(4.1, 0, 0, -5)
  s.step()
  assert.ok(s.touchdown && s.impact < 4.3 && !s.damage)
  run(s, 0.15)
  assert.equal(s.damage, 'Gear failure')
  assert.equal(s.gearState.wheels[2].peakCompression, travel)
  assert.ok(s.gearState.wheels.every((w) => w.load === 0))
})

test('heavy braking locks the mains, keeps the nose rolling and releases cleanly', () => {
  const s = landing()
  run(s, 0.75)
  const [left, right, nose] = s.gearState.wheels
  assert.ok(s.gearState.skidding && s.gearState.skidDistance > 5)
  assert.ok(left.omega === 0 && right.omega === 0 && left.slip > 0.99)
  assert.ok(nose.omega > 100 && Math.abs(nose.slip) < 0.02)
  s.input.brake = 0
  run(s, 0.5)
  assert.ok(!s.gearState.skidding && !s.end)
  for (const wheel of s.gearState.wheels) {
    assert.ok(Math.abs(wheel.omega * wheel.radius + s.velocity.z) < 0.25)
    assert.ok(Math.abs(wheel.slip) < 0.02)
  }
})

test('each tire shares one friction budget for braking and sideways slip across the runway edge', () => {
  for (const sign of [-1, 1]) {
    const s = landing(1, sign * 4, 0, 0, sign * 16)
    let pavement = false,
      grass = false
    for (let i = 0; i < 30; i++) {
      s.step()
      for (const wheel of s.gearState.wheels) {
        if (wheel.load <= 0) continue
        if (wheel.paved) pavement = true
        else grass = true
        const force = Math.hypot(wheel.lateral, wheel.longitudinal)
        assert.ok(force <= wheel.load * (wheel.paved ? 0.76 : 0.48) + 1e-6)
      }
    }
    assert.ok(grass && pavement && s.velocity.x * sign < 4)
  }
})

test('spoilers and brake pressure change rollout distance, grass has lower peak grip', () => {
  function rollout(brake: number, spoilers: number, x = 0) {
    const s = landing(1, 0, 0, 0, x)
    Object.assign(s.input, { brake, spoilers })
    run(s, 18)
    assert.equal(s.end?.title, x === 0 ? 'Arrived' : 'Off field')
    assert.ok(s.gearState.wheels.every((w) => w.omega === 0))
    return -120 - s.position.z
  }
  const full = rollout(1, 1)
  assert.ok(full > 85 && full < 155)
  assert.ok(rollout(0.5, 1) > 1.2 * full)
  assert.ok(rollout(1, 0) > 1.1 * full)
  assert.ok(rollout(1, 1, 28) > full)
})

test('an unloaded wheel spins down in the air and applies no force or skid', () => {
  const s = new FlightSim(true)
  for (const w of s.gearState.wheels) w.omega = 70
  run(s, 0.25)
  const [left, right, nose] = s.gearState.wheels
  assert.ok(nose.omega > 60 && nose.omega < 70)
  s.input.brake = 1
  run(s, 0.25)
  assert.ok(left.omega === 0 && right.omega === 0 && nose.omega > 60)
  assert.ok(s.gearState.wheels.every((w) => w.compression === 0 && w.load === 0 && w.skid === 0))
  assert.equal(s.gearState.force.length(), 0)
})

test('airborne coordination does not steer the nosewheel during crosswind taxi', () => {
  for (const sign of [-1, 1]) {
    const s = new FlightSim()
    s.wind.set(-1.55 * sign, 0, 0)
    s.input.throttle = 1
    run(s, 8)
    assert.ok(s.grounded && s.heading * sign > 0)
    assert.ok(Math.abs(s.position.x) < 6)
    assert.equal(s.surfaces.steering, 0)
    assert.equal(s.gearState.wheels[2].steering, 0)
    assert.equal(s.gearState.skidDistance, 0)
    s.input.yaw = -0.25 * sign
    run(s, 0.4)
    assert.ok(s.gearState.wheels[2].steering * sign < 0 && s.yawRate * sign < 0)
  }
})

test('a sideways slide can scrub rolling tires with the brakes released', () => {
  for (const sign of [-1, 1]) {
    const s = landing(1, sign * 5)
    s.input.brake = 0
    for (const w of s.gearState.wheels) w.omega = 28 / w.radius
    run(s, 0.2)
    assert.ok(s.gearState.skidding && s.gearState.skidDistance > 0)
    for (const w of s.gearState.wheels.slice(0, 2)) {
      assert.ok(w.lateral * sign < 0 && w.omega > 0 && w.skid > 0)
    }
  }
})
