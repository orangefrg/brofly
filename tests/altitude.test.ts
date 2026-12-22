import test from 'node:test'
import assert from 'node:assert/strict'
import { DT, FlightSim, KT } from '../src/simulation.ts'

test('standard temperature and density follow MSL altitude through the tropopause', () => {
  const sim = new FlightSim()
  for (const [metres, celsius, density] of [
    [0, 15, 1.225],
    [3000, -4.5, 0.9091],
    [11000, -56.5, 0.3639],
    [15000, -56.5, 0.1937],
  ]) {
    sim.position.y = metres
    assert.equal(sim.temperature, celsius)
    assert.ok(Math.abs(sim.density - density) < 0.0001)
  }
})

// Hold the airframe at 45 m/s true airspeed, leaving the shaft free to
// accelerate against the fixed-pitch propeller's changing load.
function fullThrottle(altitude: number) {
  const sim = new FlightSim(true)
  sim.assists = false
  sim.wind.set(0, 0, 0)
  sim.input.throttle = 1
  for (let i = 0; i < 6 / DT; i++) {
    sim.position.y = altitude
    sim.velocity.set(0, 0, -45)
    sim.orientation.identity()
    sim.omega.set(0, 0, 0)
    sim.step()
  }
  return sim
}

test('at equal true airspeed, altitude reduces indicated speed, shaft power, RPM and fuel flow', () => {
  const low = fullThrottle(100)
  const high = fullThrottle(3000)
  assert.ok(Math.abs(low.ias - 87.05) < 0.1 && Math.abs(high.ias - 75.36) < 0.1)
  assert.ok(Math.abs(low.powerKW - 114) < 2 && Math.abs(high.powerKW - 80) < 2)
  assert.ok(high.surfaces.rpm < low.surfaces.rpm - 20)
  assert.ok(high.flow < low.flow * 0.8)
})

test('a clean climb from equal indicated airspeed gains less height at altitude', () => {
  function climb(altitude: number) {
    const sim = new FlightSim(false, 1, true)
    sim.position.y = altitude
    sim.velocity.z = sim.wind.z - (85 / KT) * Math.sqrt(1.225 / sim.density)
    sim.input.throttle = 1
    for (let i = 0; i < 40 / DT; i++) sim.step()
    assert.ok(!sim.end && !sim.stall)
    return sim.position.y - altitude
  }
  const low = climb(100)
  const high = climb(3000)
  assert.ok(high > 0 && low > high + 10)
})

// Let the assisted aircraft settle for three minutes, then measure a minute
// of level flight in still air so distance flown equals distance over ground.
function cruise(altitude: number) {
  const sim = new FlightSim(false, 1, true)
  sim.position.set(0, altitude, 20000)
  sim.wind.set(0, 0, 0)
  sim.velocity.z = -55
  sim.input.throttle = 0.65
  for (let i = 0; i < 180 / DT; i++) sim.step()
  const { fuel, airspeed } = sim
  const { y, z } = sim.position
  for (let i = 0; i < 60 / DT; i++) sim.step()
  assert.ok(!sim.end && Math.abs(sim.position.y - y) < 1 && Math.abs(sim.airspeed - airspeed) < 0.2)
  const burn = fuel - sim.fuel
  const distanceKm = (z - sim.position.z) / 1000
  return { tas: sim.airspeed * KT, kgPerHour: burn * 60, kgPerKm: burn / distanceKm }
}

test('at 65% throttle the higher cruise is slower but burns less fuel per kilometre', () => {
  const low = cruise(365)
  const high = cruise(3000)
  assert.ok(low.tas > 100 && low.tas < 115)
  assert.ok(Math.abs(low.kgPerHour - 24) < 1.5)
  assert.ok(high.tas < low.tas - 5)
  assert.ok(high.kgPerKm < 0.9 * low.kgPerKm)
})

test('fuel cutoff removes power while the prop keeps turning', () => {
  const sim = new FlightSim(true)
  assert.ok(sim.powerKW > 0 && sim.flow > 0)
  sim.fuel = 0
  sim.step()
  assert.ok(sim.surfaces.rpm > 0 && sim.powerKW === 0 && sim.flow === 0)
})
