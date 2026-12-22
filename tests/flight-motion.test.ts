import assert from 'node:assert/strict'
import test from 'node:test'
import { FlightMotion } from '../src/flight-motion.ts'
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
    const { time, phase, wind, clouds, rain } = motion
    return { time, phase, wind, clouds, rain, position: sim.position, fuel: sim.fuel }
  }
  const normal = run(120, false)
  for (const hz of [30, 60, 120]) assert.deepEqual(run(hz, true), normal)
})

test('parked weather responds to wind changes and discards preview time on launch', () => {
  const sim = new FlightSim()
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
