import assert from 'node:assert/strict'
import test from 'node:test'
import { FlightMotion } from '../src/flight-motion.ts'
import { cloudThickness } from '../src/sky-field.ts'
import { FlightClock, FlightSim } from '../src/simulation.ts'

test('normal and accelerated flight integrate the same wind, rain and propeller motion', () => {
  function run(hz: number, fast: boolean) {
    const sim = new FlightSim(true)
    sim.wind.x = -3
    sim.weather.gusts = 0.4
    sim.weather.turbulence = 0.25
    sim.weather.rain = 1
    const motion = new FlightMotion()
    const clock = new FlightClock()
    clock.fast = fast
    let ticks = 0
    for (let i = 0; i < hz * (fast ? 1 : 4); i++) {
      clock.advance(
        1 / hz,
        sim,
        () => {},
        (flight) => {
          ticks++
          motion.advance(flight)
        },
      )
    }
    assert.equal(ticks, 480)
    assert.equal(motion.time, sim.time)
    assert.equal(motion.advance(sim), 0)
    const { time, phase, wind, clouds, mist, rain, storm } = motion
    return { time, phase, wind, clouds, mist, rain, storm, position: sim.position, fuel: sim.fuel }
  }
  const normal = run(120, false)
  for (const hz of [30, 60, 120]) assert.deepEqual(run(hz, true), normal)
})

test('parked weather responds to wind changes and discards preview time on launch', () => {
  const sim = new FlightSim()
  sim.weather.rain = 1
  const motion = new FlightMotion()
  const position = sim.position.clone()
  const fuel = sim.fuel
  sim.wind.x = 3
  motion.advance(sim, 10)
  sim.wind.x = -3
  motion.advance(sim, 1)
  assert.deepEqual(motion.clouds.toArray(), [27, 16.5])
  assert.deepEqual(motion.rain.toArray(), [27, -143, 16.5])
  assert.equal(sim.time, 0)
  assert.deepEqual(sim.position, position)
  assert.equal(sim.fuel, fuel)
  sim.step()
  motion.advance(sim)
  const fresh = new FlightMotion()
  fresh.advance(sim)
  assert.deepEqual(motion, fresh)
})

test('moving the camera or aircraft above the deck blocks a flash without restarting the storm', () => {
  const sim = new FlightSim()
  sim.weather.rain = 1
  const motion = new FlightMotion()
  motion.advance(sim)
  const strike = motion.storm.strike!
  motion.advance(sim, strike.time)
  const below = motion.storm.flash
  assert.ok(below > 0)
  const top = sim.weather.environment.cloudBase + cloudThickness
  const lowerEye = sim.position.clone()
  const upperEye = lowerEye.clone().setY(top + 1)
  motion.updateStorm(sim, upperEye)
  assert.equal(motion.storm.flash, 0)
  sim.position.y = top + 1
  motion.updateStorm(sim, lowerEye)
  assert.equal(motion.storm.flash, 0)
  sim.position.copy(lowerEye)
  motion.updateStorm(sim, lowerEye)
  assert.equal(motion.storm.flash, below)
  assert.equal(motion.storm.strike, strike)
})

test('changing renderers during lightning preserves the flash, drift and delayed thunder', () => {
  const sim = new FlightSim(true)
  sim.weather.rain = 1
  sim.weather.gusts = 0.7
  const original = new FlightMotion()
  original.advance(sim)
  const { time, arrival } = original.storm.strike!
  while (sim.time < time && !sim.end) {
    sim.step()
    original.advance(sim)
  }
  assert.ok(original.storm.flash > 0)
  assert.notDeepEqual(original.clouds, original.mist)
  const restored = new FlightMotion()
  restored.copy(original)
  assert.equal(restored.advance(sim), 0)
  assert.deepEqual(restored, original)
  const paused = restored.clouds.clone()
  while (sim.time < arrival && !sim.end) {
    sim.step()
    original.advance(sim)
    restored.advance(sim)
  }
  assert.ok(restored.storm.thunder > 0 && !restored.storm.flash)
  assert.notDeepEqual(restored.clouds, paused)
  assert.deepEqual(restored, original)
})
