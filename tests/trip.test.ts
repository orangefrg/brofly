import test from 'node:test'
import assert from 'node:assert/strict'
import { FlightSim, FlightClock, FT, DT, runway } from '../src/simulation.ts'
import { keyboardResponse } from '../src/pilot.ts'
import { guide, configure } from '../src/guidance.ts'

// A test pilot follows only the prompts and controls exposed in the game.
// After spawning, never set the aircraft's pose, velocity, RPM or gear state.
function trip(hz: number, pull = 0, reaction = 1, fuel = 1, practice = false, fast = false, rain = 0) {
  const sim = new FlightSim(practice, fuel)
  sim.weather.rain = rain
  const timer = new FlightClock()
  let tick = 0,
    overRidge = false,
    cruiseSpeed = 0,
    peak = 0
  const phases = new Set<string>()
  let checkedContact = false
  let rotate = -Infinity,
    flare = -Infinity
  function pilot() {
    if (sim.touchdown && !checkedContact) {
      // The main wheels are behind the CG (+Z on runway 36), the nosewheel ahead.
      assert.ok(sim.touchdown.z > sim.position.z, 'main wheels should touch first')
      assert.ok(sim.pitch > 0)
      checkedContact = true
    }
    // Brief keyboard presses or a gentle analog pull. Watch the height
    // readout more frequently on short final, even in the slow pilot case.
    const interval = sim.airborne && sim.height < 12 ? 0.25 : reaction
    if (tick++ % Math.round(interval / DT) === 0) {
      const [phase, , action] = guide(sim, timer.fast)
      phases.add(phase)
      if (action === '4× time' && fast) timer.fast = true
      else if (action) configure(sim, action)
      if (phase === 'Rotate' && rotate < 0) rotate = sim.time
      if (phase === 'Flare' && flare < 0) flare = sim.time
      sim.input.brake = Number(phase === 'Rollout')
      if (Math.abs(sim.position.z - 10000) < 130) {
        assert.ok(sim.height > 190)
        overRidge = true
        cruiseSpeed = sim.ias
      }
    }
    const pullTime = sim.time - rotate
    const flareTime = sim.time - flare
    sim.input.pitch =
      pullTime < 1
        ? pull || keyboardResponse('pitch', pullTime)
        : flareTime < 0.5 && !sim.touchdown
          ? keyboardResponse('pitch', flareTime)
          : 0
    peak = Math.max(peak, sim.position.y)
  }
  for (let frame = 0; frame < 660 * hz && !sim.end; frame++) timer.advance(1 / hz, sim, pilot)
  if (!practice) {
    for (const phase of ['Takeoff', 'Rotate', 'Climb', 'Cruise', 'Descent'])
      assert.ok(phases.has(phase), phase)
    assert.ok(overRidge)
    assert.ok(Math.abs(peak * FT - 1200) < 100)
    assert.ok(cruiseSpeed > 100 && cruiseSpeed < 115)
    assert.ok(sim.time > 420 && sim.time < 590)
    assert.ok(sim.initialFuel - sim.fuel > 2 && sim.initialFuel - sim.fuel < 4)
  }
  for (const phase of ['Approach', 'Flare', 'Rollout']) assert.ok(phases.has(phase), phase)
  assert.ok(!phases.has('Stall'))
  assert.equal(sim.end?.title, 'Arrived')
  assert.ok(sim.touchdown && sim.touchdown.speed > 43 && sim.touchdown.speed < 70)
  assert.ok(checkedContact && sim.impact > 0 && sim.impact < 1.2)
  assert.equal(runway(sim.position.x, sim.position.z), 'Pine Bend')
  assert.equal(sim.velocity.length(), 0)
  return {
    x: sim.position.x,
    z: sim.position.z,
    impact: sim.impact,
    speed: sim.touchdown.speed,
    time: sim.time,
    fuel: sim.fuel,
    rollout: sim.gearState.rolloutDistance,
    aquaplaned: phases.has('Aquaplaning'),
  }
}

test('Mill Field to Pine Bend from rest to full stop matches at 30, 60 and 120 Hz, including accelerated time', () => {
  const baseline = trip(60)
  assert.deepEqual(trip(30), baseline)
  assert.deepEqual(trip(120), baseline)
  assert.deepEqual(trip(60, 0, 1, 1, false, true), baseline)
})
test('gentle analog climb, delayed inputs and a lighter aircraft can all finish', () => {
  trip(60, 0.14)
  trip(60, 0, 2)
  trip(60, 0.22, 1, 0.25)
})
test('practice approach starts on final and can be landed using identical controls', () => {
  const result = trip(60, 0, 1, 1, true)
  assert.ok(result.time > 90 && result.time < 130)
})

test('following the approach prompts in heavy rain allows time to regain traction and stop', () => {
  const dry = trip(60, 0, 1, 1, true)
  const flooded = trip(60, 0, 1, 1, true, false, 1)
  assert.ok(!dry.aquaplaned && flooded.aquaplaned)
  assert.ok(flooded.rollout > dry.rollout + 80)
})

test('a microburst go-around clears the downdraft without prompting another descent', () => {
  const sim = new FlightSim(true)
  sim.weather.mode = 'microburst'
  let escape = false,
    sinking = false,
    climbing = false
  for (let n = 0; n < 75 / DT; n++) {
    const [phase, , action] = guide(sim, false)
    if (phase === 'Windshear' && action === 'Go around') {
      configure(sim, action)
      escape = true
    }
    if (escape) {
      assert.notEqual(action, 'Configure')
      assert.ok(!sim.grounded && !sim.end)
      if (sim.velocity.y < -3) sinking = true
      if (sinking && phase === 'Go around' && action === 'Clean up') {
        configure(sim, action)
        climbing = true
      }
    }
    sim.step()
  }
  assert.ok(escape && sinking && climbing)
  assert.ok(sim.height > 100 && sim.velocity.y > 2 && !sim.wheels)
})
