import test from 'node:test'
import assert from 'node:assert/strict'
import { Euler } from 'three'
import { clamp } from '../src/flight.ts'
import { guide } from '../src/guidance.ts'
import { DEG, DT, FlightSim } from '../src/simulation.ts'

function advance(s: FlightSim, seconds: number) {
  for (let n = 0; n < Math.round(seconds / DT); n++) s.step()
  assert.equal(s.end, null)
}

test('disabling assistance in a dive releases all three axes instead of pulling out', () => {
  for (const assists of [false, true]) {
    const sim = new FlightSim(false, 1, true)
    sim.input.throttle = 0.65
    sim.input.pitch = -0.3
    advance(sim, 1)
    assert.ok(sim.pitch < -0.1 && sim.velocity.y < -4)
    sim.assists = assists
    sim.input.pitch = 0
    advance(sim, 1)
    if (assists) {
      assert.ok(sim.surfaces.elevator > 0.1 && sim.velocity.y > -4)
    } else {
      for (const key of ['elevator', 'aileron', 'rudder'] as const) assert.equal(sim.surfaces[key], 0)
      assert.ok(sim.pitch < -0.1 && sim.velocity.y < -6)
    }
  }
})

test('retracting one or both flap stages on approach lowers the nose and reduces lift before re-trim', () => {
  for (const setting of [0.5, 0]) {
    for (const assists of [true, false]) {
      const sim = new FlightSim(true)
      advance(sim, 6)
      if (!assists) {
        // Hold exactly the previous surface angle to isolate the flap response.
        sim.input.pitch = sim.surfaces.elevator
        sim.assists = false
      }
      const pitch = sim.pitch,
        descent = sim.velocity.y
      sim.input.flaps = setting
      advance(sim, 1.5)
      assert.ok((sim.pitch - pitch) * DEG < -0.7 && sim.velocity.y < descent - 0.7)
      assert.ok(!sim.warning)
      if (assists) {
        advance(sim, 9)
        assert.ok(!sim.stall && sim.velocity.y > -2.5 && sim.velocity.y < -0.5)
      }
    }
  }
})

test('pilot input during flap retraction keeps full elevator authority', () => {
  const sim = new FlightSim(true)
  sim.input.flaps = 0
  advance(sim, 0.5)
  sim.input.pitch = 1
  advance(sim, 0.55)
  assert.ok(sim.surfaces.flaps > 0)
  assert.equal(sim.surfaces.elevator, 1)
})

test('upright trim and leveling disappear inverted, even when assists are selected', () => {
  for (const input of [0, -0.4, 0.25]) {
    const sims = [true, false].map((assists) => {
      const sim = new FlightSim(false, 1, true)
      sim.assists = assists
      sim.orientation.setFromEuler(new Euler(0.145, 0, Math.PI, 'YXZ'))
      sim.input.pitch = input
      advance(sim, 0.4)
      assert.ok(sim.upVertical < -0.9)
      assert.equal(sim.surfaces.elevator, input)
      assert.equal(sim.surfaces.aileron, 0)
      assert.equal(sim.surfaces.rudder, 0)
      return sim
    })
    assert.ok(sims[0].velocity.distanceTo(sims[1].velocity) < 1e-8)
    assert.ok(Math.abs(sims[0].orientation.dot(sims[1].orientation)) > 1 - 1e-8)
  }
})

// A test pilot rolls at altitude, pushes for negative lift in aircraft axes,
// then continues the roll back upright. No changes to pose or velocity.
for (const assists of [false, true])
  for (const sign of [-1, 1]) {
    test(
      'sustained inverted flight and roll-out ' +
        (sign > 0 ? 'right' : 'left') +
        ' with assists ' +
        (assists ? 'on' : 'off'),
      () => {
        const s = new FlightSim(false, 1, true)
        s.assists = assists
        s.input.throttle = 0.7
        let stable = 0
        for (let n = 0; n < 20 / DT; n++) {
          const delta = Math.PI - s.bank
          const err = Math.atan2(Math.sin(delta), Math.cos(delta))
          s.input.roll = n * DT < 1 ? sign : clamp(2.2 * err - 0.24 * s.rollRate + 0.022, -1, 1)
          if (Math.abs(s.bank) * DEG > 70)
            s.input.pitch = clamp(
              -0.453 + 0.004 * (s.ias - 90) + 0.019 * s.velocity.y - 0.25 * s.pitchRate,
              -0.65,
              -0.1,
            )
          s.step()
          if (s.upVertical < -0.97 && Math.abs(s.velocity.y) < 1 && !s.warning) {
            assert.ok(s.alpha < -0.08 && s.surfaces.elevator < -0.25)
            assert.ok(s.aero.force.y < -0.85 * s.mass * 9.81)
            assert.equal(guide(s, false)[0], 'Inverted')
            stable += DT
          } else stable = 0
        }
        assert.ok(stable > 4)
        for (let n = 0; n < 20 / DT; n++) {
          s.input.roll = n * DT < 1 ? sign : clamp(-2.2 * s.bank - 0.24 * s.rollRate + 0.015, -1, 1)
          if (Math.abs(s.bank) * DEG < 96) {
            const pitch = clamp(
              -s.pitch * 0.8 - 0.012 * s.velocity.y - 0.25 * s.pitchRate + 0.025,
              -0.2,
              0.52,
            )
            s.input.pitch = assists ? pitch - 0.09 : pitch
          }
          s.step()
        }
        assert.equal(s.end, null)
        assert.ok(s.upVertical > 0.98 && Math.abs(s.velocity.y) < 2 && !s.stall)
      },
    )
  }

test('inverted negative stall and spin cues unload a push and use body yaw', () => {
  const s = new FlightSim(false, 1, true)
  s.orientation.setFromEuler(new Euler(0.15, 0, Math.PI, 'YXZ'))
  s.velocity.z = -50
  s.input.throttle = 0
  s.input.pitch = -1
  let stalled = false,
    checked = false
  for (let n = 0; n < 15 / DT; n++) {
    if (s.warning) s.input.yaw = 1
    s.step()
    if (s.upVertical > -0.5 || s.alpha > -0.25 || !s.stall) continue
    const [phase, hint] = guide(s, false)
    if (phase === 'Stall') {
      assert.match(hint, /off the push/)
      stalled = true
    }
    if (phase === 'Spin' && s.yawRate * s.verticalTurn < -0.25) {
      assert.match(hint, /off the push/)
      assert.match(hint, s.yawRate > 0 ? /Left rudder/ : /Right rudder/)
      checked = true
      break
    }
  }
  assert.ok(stalled && checked)
})
