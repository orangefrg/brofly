import assert from 'node:assert/strict'
import test from 'node:test'
import type { Vector3 } from 'three'
import { DEG, DT, FlightSim } from '../src/simulation.ts'

// Freeze the airframe and direct a narrow updraft at just one sampling point.
function windTunnel() {
  const sim = new FlightSim(false, 1, true)
  sim.orientation.identity()
  sim.wind.set(0, 0, 0)
  sim.velocity.set(0, 0, -30)
  sim.airspeed = 30
  sim.driveTorque = sim.surfaces.elevator = 0
  const { aero } = sim
  function sample(offset?: Vector3, gust = 0, steps = 1, thrust = 0) {
    const p = offset?.clone().add(sim.position)
    sim.weather.sample = (x, y, z, _time, _base, out) =>
      out.set(0, p && Math.hypot(x - p.x, y - p.y, z - p.z) < 0.01 ? gust : 0, 0)
    for (let i = 0; i < steps; i++) aero.evaluate(sim, sim.orientation, sim.velocity, 1.225, thrust, DT)
  }
  return { aero, sample, surfaces: sim.surfaces, omega: sim.omega }
}

test('fixed strips and one panel per hinge account for each half of the wing and tail exactly once', () => {
  const { aero, sample, surfaces } = windTunnel()
  const { sections, tailSections, panels } = aero
  for (const side of [-1, 1]) {
    const moving = panels.filter((p) => p.side === side)
    assert.deepEqual(moving.map((p) => p.kind).sort(), ['aileron', 'elevator', 'flap'])
    assert.ok(moving.every((p) => p.area > 0))
    for (const tail of [false, true]) {
      const strips = (tail ? tailSections : sections).filter((s) => s.side === side)
      const hinges = moving.filter((p) => (p.kind === 'elevator') === tail)
      const reference = tail ? 3.25 / 2 : 16 / 2
      assert.equal(strips.length, tail ? 3 : 6)
      assert.ok(Math.abs(strips.reduce((sum, s) => sum + s.area, 0) - reference) < 1e-8)
      const fixed = strips.reduce((sum, s) => sum + s.fixedArea, 0)
      const movable = hinges.reduce((sum, p) => sum + p.area, 0)
      assert.ok(Math.abs(fixed + movable - reference) < 1e-8)
    }
  }
  // In axial flow only lift contributes to the vertical force. Strip totals
  // must include each panel's load once, even when both sides differ.
  Object.assign(surfaces, { flaps: 1, aileron: 0.5, elevator: 0.3 })
  sample()
  const lift = [...sections, ...tailSections].reduce((sum, s) => sum + s.normal.y * s.lift, 0)
  assert.ok(Math.abs(aero.force.y - lift) < 1e-8)
})

test('a local updraft loads and stalls one stabilizer strip independently of the wing', () => {
  for (const side of [-1, 1]) {
    const { aero, sample } = windTunnel()
    const strip = aero.tailSections.find((s) => s.side === side)!
    sample()
    const { lift, drag } = strip
    const moment = aero.moment.clone()
    sample(strip.offset, 35)
    const initial = strip.separation
    assert.ok(strip.lift > lift && strip.drag > drag)
    assert.ok(aero.moment.x < moment.x && side * (aero.moment.z - moment.z) > 0)
    sample(strip.offset, 35, 120)
    assert.ok(strip.stalled && strip.separation > initial)
    assert.ok(aero.tailSections.every((s) => s === strip || (!s.stalled && s.wind.y === 0)))
    assert.equal(aero.stalledArea, 0)
    assert.equal(aero.separated, 0)
    sample()
    assert.ok(strip.stalled)
    sample(undefined, 0, 120)
    assert.ok(!strip.stalled && strip.separation < 0.01)
  }
})

test('each trailing edge samples local flow and contributes force and roll even at neutral', () => {
  for (const kind of ['flap', 'aileron', 'elevator']) {
    for (const input of [0, 0.2]) {
      const { aero, sample, surfaces } = windTunnel()
      surfaces.flaps = surfaces.aileron = surfaces.elevator = input
      const panel = aero.panels.find((p) => p.kind === kind && p.side === 1)!
      sample()
      const { lift } = panel
      const force = aero.force.y
      const roll = aero.moment.z
      sample(panel.offset, 4)
      assert.ok(panel.wind.y === 4 && panel.lift > lift, kind)
      assert.ok(aero.force.y > force && aero.moment.z > roll, kind)
      assert.ok(
        [...aero.sections, ...aero.tailSections, ...aero.panels].every(
          (s) => s === panel || s.wind.y === 0,
        ),
      )
    }
  }
})

test('the panel loads follow differential ailerons, symmetric flaps and elevator travel', () => {
  for (const sign of [-1, 1]) {
    const { aero, sample, surfaces } = windTunnel()
    sample()
    const neutral = aero.panels.map((p) => p.lift)
    const pitch = aero.moment.x
    surfaces.aileron = sign
    sample()
    assert.ok(sign * aero.moment.z < 0)
    for (const [i, p] of aero.panels.entries()) {
      if (p.kind !== 'aileron') continue
      const angle = p.side === sign ? -22 : 15
      assert.ok(Math.abs(p.deflection * DEG - angle) < 1e-8)
      assert.ok(angle * (p.lift - neutral[i]) > 0)
    }
    // The more heavily loaded wing sends more downwash to its side of the tail.
    const tip = (side: number) => aero.tailSections.filter((s) => s.side === side).at(-1)!
    assert.ok(tip(-sign).alpha < tip(sign).alpha)

    surfaces.aileron = 0
    surfaces.elevator = sign
    sample()
    assert.ok(sign * (aero.moment.x - pitch) > 0)
    assert.ok(Math.abs(aero.moment.z) < 1e-8)
    for (const p of aero.panels.filter((p) => p.kind === 'elevator')) {
      assert.ok(Math.abs(p.deflection * DEG + sign * 24) < 1e-8)
      assert.ok(sign * (p.offset.y - p.hinge.y) > 0 && sign * p.lift < 0)
    }
  }
  const { aero, sample, surfaces } = windTunnel()
  sample()
  const { left } = aero.wingLoads
  surfaces.flaps = 1
  sample()
  assert.ok(aero.wingLoads.left > left && aero.wingLoads.left === aero.wingLoads.right)
  for (const p of aero.panels.filter((p) => p.kind === 'flap')) {
    assert.ok(Math.abs(p.deflection * DEG - 30) < 1e-8 && p.offset.y < p.hinge.y)
  }
})

test('tail strips damp pitch rate and see less propwash toward the tips', () => {
  const { aero, sample, omega } = windTunnel()
  sample()
  const pitch = aero.moment.x
  omega.x = 0.4
  sample()
  assert.ok(aero.moment.x < pitch)
  assert.ok(aero.tailSections.every((s) => s.lift > 0))
  omega.x = 0
  sample(undefined, 0, 1, 1800)
  for (const side of [-1, 1]) {
    const [root, middle, tip] = aero.tailSections.filter((s) => s.side === side)
    assert.ok(root.speed > middle.speed && middle.speed > tip.speed)
    assert.equal(tip.speed, 30)
    const elevator = aero.panels.find((p) => p.kind === 'elevator' && p.side === side)!
    assert.ok(elevator.speed > tip.speed && elevator.speed < root.speed)
  }
})
