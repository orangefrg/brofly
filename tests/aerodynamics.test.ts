import test from 'node:test'
import assert from 'node:assert/strict'
import { DEG, DT, FlightSim, KT } from '../src/simulation.ts'
import { guide } from '../src/guidance.ts'
import { PilotKeys } from '../src/pilot.ts'

// Freeze the fuselage in still air. Run the actual surface solver long enough
// for separation to settle without a tail moment moving the test fixture.
function windTunnel() {
  const sim = new FlightSim(false, 1, true)
  sim.orientation.identity()
  sim.wind.set(0, 0, 0)
  sim.airspeed = 30
  const pressure = 0.5 * 1.225 * sim.airspeed ** 2
  function sample(alpha: number, roll = 0, steps = 120) {
    sim.alpha = alpha / DEG
    sim.omega.z = -roll / DEG
    sim.velocity.set(0, -sim.airspeed * Math.sin(sim.alpha), -sim.airspeed * Math.cos(sim.alpha))
    for (let i = 0; i < steps; i++) sim.aero.evaluate(sim, sim.orientation, sim.velocity, 1.225, 0, DT)
    const lift = sim.sections.reduce((sum, s) => sum + s.lift, 0)
    return { cl: lift / (pressure * 16), moment: -sim.aero.moment.z, separation: sim.aero.separated }
  }
  return { sim, sample }
}

test('six independent strips per side cover the wing and follow the flap and aileron hinges', () => {
  const { sim, sample } = windTunnel()
  for (const side of [-1, 1]) {
    const wing = sim.sections.filter((s) => s.side === side)
    assert.equal(wing.length, 6)
    assert.ok(Math.abs(wing.reduce((sum, s) => sum + s.area, 0) - 8) < 1e-8)
    assert.ok(wing[0].twist > wing[5].twist)
  }
  sample(6)
  const baseline = sim.sections.map((s) => s.lift)
  sim.surfaces.flaps = 1
  sample(6)
  sim.sections.forEach((s, j) => assert.equal(s.lift > baseline[j], j % 6 === 1 || j % 6 === 2))
  sim.surfaces.flaps = 0
  sim.surfaces.aileron = 1
  const { moment } = sample(6)
  assert.ok(moment > 0)
  sim.sections.forEach((s, j) =>
    assert.equal(Math.sign(s.lift - baseline[j]), j % 6 === 3 || j % 6 === 4 ? -s.side : 0),
  )
})

test('whole-wing lift peaks near the design stall speeds and drops past stall or with spoilers', () => {
  for (const [flaps, knots] of [
    [0, 50],
    [1, 43.5],
  ]) {
    const { sim, sample } = windTunnel()
    sim.surfaces.flaps = flaps
    let peak = 0,
      angle = 0
    for (let a = 10; a <= 18; a += 0.25) {
      const { cl } = sample(a)
      if (cl > peak) {
        peak = cl
        angle = a
      }
    }
    const speed = (mass: number) => KT * Math.sqrt((2 * mass * 9.81) / (1.225 * 16 * peak))
    assert.ok(Math.abs(speed(sim.mass) - knots) < 2)
    assert.ok(speed(new FlightSim(false, 0.25).mass) < speed(sim.mass) - 1)
    assert.ok(sample(24).cl < peak * 0.6)
    sim.surfaces.spoilers = 1
    assert.ok(sample(angle).cl < peak * 0.8)
  }
})

test('roll damping reverses as the descending wing starts to stall, mirrored in either direction', () => {
  for (const sign of [-1, 1]) {
    const { sim, sample } = windTunnel()
    assert.ok(sign * sample(10, sign * 30).moment < -1000)
    assert.ok(sign * sample(16, sign * 30).moment > 1000)
    const stalled = (side: number) => sim.sections.filter((s) => s.side === side && s.stalled).length
    assert.ok(stalled(sign) > stalled(-sign))
  }
})

test('stall progresses from root to tip and takes time to clear after unloading', () => {
  const { sim, sample } = windTunnel()
  sample(15.5)
  for (const first of [0, 6]) {
    assert.ok(sim.sections[first].stalled)
    assert.ok(!sim.sections[first + 5].stalled)
  }
  const immediate = sample(24, 0, 1)
  const fully = sample(24)
  assert.ok(immediate.separation < 0.4 && fully.separation > 0.95)
  assert.ok(sample(6, 0, 1).separation > 0.7)
  assert.ok(sample(6).separation < 0.01)
  assert.ok(sim.sections.every((s) => !s.stalled))
})

test('full pilot inputs reach all stops with or without assistance, and manual yaw gets no opposing roll', () => {
  for (const assisted of [true, false])
    for (const direction of [-1, 1]) {
      const sim = new FlightSim(false, 1, true)
      sim.assists = assisted
      Object.assign(sim.input, { roll: direction, pitch: direction, yaw: -direction })
      for (let i = 0; i < 0.65 / DT; i++) sim.step()
      assert.equal(sim.surfaces.elevator, direction)
      assert.equal(sim.surfaces.aileron, direction)
      assert.equal(sim.surfaces.rudder, -direction)
      sim.input.roll = 0
      for (let i = 0; i < 0.5 / DT; i++) sim.step()
      assert.equal(sim.surfaces.aileron, 0)
      assert.equal(sim.surfaces.rudder, -direction)
    }
})

test('an ordinary held down arrow allows a high pitch, a break and a wing drop', () => {
  const sim = new FlightSim(false, 1, true)
  const keys = new PilotKeys()
  keys.press('ArrowDown')
  sim.input.throttle = 0
  let high = 0,
    low = 0,
    bank = 0,
    partial = false
  const cues = new Set<string>()
  for (let n = 0; n < 6 / DT; n++) {
    sim.input.pitch = keys.sample('pitch', DT)
    sim.step()
    high = Math.max(high, sim.pitch * DEG)
    if (sim.stall) {
      low = Math.min(low, sim.pitch * DEG)
      bank = Math.max(bank, Math.abs(sim.bank) * DEG)
      partial ||= sim.sections.some((s) => !s.stalled)
    }
    cues.add(guide(sim, false)[0])
  }
  assert.ok(cues.has('High AoA') && cues.has('Stall') && partial)
  assert.ok(high > 25 && low < -10 && bank > 30)
  assert.equal(sim.surfaces.elevator, 1)
})
