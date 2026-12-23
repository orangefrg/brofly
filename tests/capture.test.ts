import assert from 'node:assert/strict'
import test from 'node:test'
import { captureNames, captureTimes, createCapture, type CaptureName } from '../src/capture.ts'
import { FlightMotion } from '../src/flight-motion.ts'
import { DT, runway } from '../src/simulation.ts'
import { cloudThickness } from '../src/sky-field.ts'
import { layout } from '../src/terrain.ts'

function play(name: CaptureName, hz: number) {
  const capture = createCapture(name)
  const initial = capture.sim
  let steps = 0
  function onStep(sim: typeof initial) {
    assert.equal(sim, initial)
    assert.ok(Math.abs(sim.time - ++steps * DT) < 1e-8)
  }
  let frame = 1
  function until(t: number) {
    while (frame / hz < t) capture.advanceTo(frame++ / hz, onStep)
    capture.advanceTo(t, onStep)
    const snapshot = capture.snapshot()
    assert.equal(steps, snapshot.tick)
    assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot)
    return snapshot
  }
  const reference = until(captureTimes[name])
  const end = until(capture.duration)
  return { reference, end }
}

test('recorded inputs reproduce the reference frame and final state at every display cadence', () => {
  for (const name of captureNames) {
    const baseline = play(name, 120)
    assert.deepEqual(play(name, 60), baseline)
    assert.deepEqual(play(name, 30), baseline)
  }
})

test('holding the brakes keeps the aircraft at Mill Field while the engine runs', () => {
  const { reference, end } = play('departure', 30)
  const [x, , z] = reference.position
  assert.equal(runway(x, z), 'Mill Field')
  assert.equal(end.position[0], x)
  assert.equal(end.position[2], z)
  assert.ok(reference.input.brake && reference.wheels.every((w) => w.loadN > 0))
  assert.ok(end.fuelKg < reference.fuelKg)
})

test('the wet approach touches down, aquaplanes and stops on the runway', () => {
  const { reference, end } = play('approach', 60)
  assert.equal(reference.runwayWaterMm, 4)
  assert.ok(reference.touchdown && reference.rolloutM > 0)
  assert.ok(reference.wheels.some((w) => w.loadN > 0 && w.aquaplaning > 0))
  assert.ok(end.rolloutM > reference.rolloutM && end.wheels.every((w) => !w.aquaplaning))
  assert.equal(end.outcome?.title, 'Arrived')
})

test('the cloud pass climbs through the deck, descends and levels out in runway mist', () => {
  const flight = createCapture('cloud-pass')
  const motion = new FlightMotion()
  function at(time: number) {
    flight.advanceTo(time, (sim) => {
      motion.advance(sim)
      assert.ok(!sim.stall && !sim.end && sim.height > 8)
    })
    const { position, environment } = flight.snapshot()
    const visibility = flight.sim.weather.visibilityAt(...position, motion.clouds, motion.mist)
    assert.ok(Math.abs(visibility - environment.visibilityKm) < 1e-8)
    return { altitude: position[1], visibility }
  }
  const { cloudBase, mistDepth } = flight.sim.weather.environment
  assert.ok(at(2).altitude < cloudBase)
  assert.ok(at(20).visibility < 0.2 && flight.sim.velocity.y > 0)
  const above = at(captureTimes['cloud-pass'])
  assert.ok(above.altitude > cloudBase + cloudThickness && above.visibility > 10)
  assert.ok(at(120).visibility < 0.2 && flight.sim.velocity.y < 0)
  const mist = at(166)
  assert.ok(mist.altitude < mistDepth && mist.visibility < 1 && mist.visibility > 0.2)
  assert.equal(runway(flight.sim.position.x, flight.sim.position.z), 'Pine Bend')
  at(flight.duration)
})

test('rain outlasts ground mist and a strike below the cloud tops cannot flash the clear sky', () => {
  const flight = createCapture('cloud-rain')
  const motion = new FlightMotion()
  function at(time: number) {
    flight.advanceTo(time, (sim) => motion.advance(sim))
    const frame = flight.snapshot()
    assert.equal(frame.storm.flash, motion.storm.flash)
    assert.equal(frame.runwayWaterMm, 4)
    assert.equal(frame.environment.rain, 1)
    return frame
  }
  const { cloudBase, mistDepth } = flight.sim.weather.environment
  assert.equal(at(2).environment.localRain, 1)
  assert.ok(flight.sim.height < mistDepth)
  const gap = at(10)
  assert.ok(flight.sim.height > mistDepth && gap.position[1] < cloudBase)
  assert.equal(gap.environment.localRain, 1)
  const inside = at(30.65)
  assert.ok(inside.position[1] > cloudBase && inside.storm.flash > 0.5)
  assert.equal(inside.environment.localRain, 1)
  const upper = at(58.8)
  assert.ok(upper.environment.localRain > 0 && upper.environment.localRain < 1)
  const above = at(captureTimes['cloud-rain'])
  assert.ok(above.position[1] > cloudBase + cloudThickness)
  const strike = above.storm.strike
  assert.ok(strike && above.time > strike.time && above.time - strike.time < 0.02)
  assert.equal(above.storm.flash, 0)
  assert.equal(above.environment.localRain, 0)
  assert.equal(above.environment.visibilityKm, above.environment.clearKm)
  assert.ok(at(strike.arrival + 0.1).storm.thunder > 0)
  assert.equal(at(120).environment.localRain, 1)
  assert.equal(at(166).environment.localRain, 1)
})

test('the verge recording spins up the propeller and lets the wash subside without rolling', () => {
  const { reference, end } = play('verge', 60)
  assert.ok(reference.input.brake && reference.propwashMps > 30)
  assert.ok(end.propwashMps < reference.propwashMps / 2)
  assert.ok(reference.tailSwirlMps.rudder > end.tailSwirlMps.rudder)
  assert.ok(reference.tailSwirlMps.fin.every((speed, i) => speed > end.tailSwirlMps.fin[i]))
  for (const axis of [0, 2]) {
    assert.equal(reference.position[axis], reference.conditions.position[axis])
    assert.equal(end.position[axis], reference.position[axis])
  }
})

test('the grove recordings hold the same grassy parking spot in calm and opposing gusts', () => {
  const start = createCapture('grove-calm').sim.position
  const near = layout(true).trees.filter((t) => Math.hypot(t.x - start.x, t.z - start.z) < 35)
  assert.ok(near.length >= 4)
  for (const [name, speed] of [
    ['grove-calm', 0],
    ['grove-east', -5],
    ['grove-west', 5],
  ] as const) {
    const capture = createCapture(name)
    assert.deepEqual(capture.sim.position, start)
    assert.deepEqual(capture.sim.wind.toArray(), [speed, 0, 0])
    let min = Infinity,
      max = -Infinity
    capture.advanceTo(capture.duration, (sim) => {
      assert.equal(sim.position.x, start.x)
      assert.equal(sim.position.z, start.z)
      assert.ok(
        sim.grounded && sim.input.brake && sim.gearState.wheels.every((w) => w.load > 0 && !w.paved),
      )
      assert.equal(Math.sign(sim.localWind.x), Math.sign(speed))
      min = Math.min(min, sim.localWind.x)
      max = Math.max(max, sim.localWind.x)
    })
    assert.equal(capture.sim.end, null)
    if (speed) assert.ok(max - min > 0.1)
    else assert.equal(capture.sim.localWind.length(), 0)
  }
})

test('the high-altitude recording stalls with visible asymmetric separation', () => {
  const { reference, end } = play('stall', 30)
  assert.ok(reference.stall && !end.stall)
  assert.ok(Math.max(...reference.separation) > 0.9)
  assert.ok(Math.min(...reference.separation) < 0.1)
  assert.equal(end.outcome, null)
})

test('the humid stall reuses the dry controls, wing loads and asymmetric separation', () => {
  const dry = createCapture('stall')
  const humid = createCapture('stall-humid')
  for (const time of [5.8, 6.2, 7, 9, 12]) {
    dry.advanceTo(time)
    humid.advanceTo(time)
    const a = dry.snapshot()
    const b = humid.snapshot()
    assert.ok(a.environment.humidity < 0.5)
    assert.equal(b.environment.humidity, 1)
    assert.equal(b.environment.rain, 0)
    assert.deepEqual(a.input, b.input)
    assert.deepEqual(a.position, b.position)
    assert.deepEqual(a.wingLiftN, b.wingLiftN)
    assert.deepEqual(a.separation, b.separation)
  }
})

test('the walkaround cycles the controls, runs out of fuel and stops the propeller', () => {
  const capture = createCapture('walkaround')
  function at(t: number) {
    capture.advanceTo(t)
    const frame = capture.snapshot()
    assert.equal(frame.position[2], frame.conditions.position[2])
    assert.ok(frame.environment.localRain > 0 && frame.input.brake)
    assert.ok(frame.wheels.every((w) => w.contact && w.compressionM > 0))
    return frame
  }
  const right = at(3)
  const left = at(captureTimes.walkaround)
  for (const control of ['aileron', 'rudder', 'elevator', 'steering'] as const) {
    assert.equal(right.surfaces[control], 1)
    assert.equal(left.surfaces[control], -1)
  }
  assert.ok(right.wheels[2].steeringRad > 0 && left.wheels[2].steeringRad < 0)
  assert.ok(left.wheels[2].compressionM > right.wheels[2].compressionM)
  assert.equal(left.surfaces.flaps, 1)
  assert.equal(left.surfaces.spoilers, 1)
  assert.ok(at(9).running)
  const coast = at(10)
  assert.equal(coast.surfaces.flaps, 0)
  assert.equal(coast.surfaces.spoilers, 0)
  assert.equal(coast.running, false)
  assert.equal(coast.fuelKg, 0)
  assert.equal(coast.fuelFlowKgPerHour, 0)
  assert.equal(coast.driveTorqueNm, 0)
  assert.ok(coast.surfaces.rpm > 0 && coast.surfaces.rpm < left.surfaces.rpm)
  assert.equal(at(19).surfaces.rpm, 0)
  assert.equal(at(capture.duration).surfaces.rpm, 0)
})

test('wet takeoff unloads the struts before the gear retracts and extends again', () => {
  const capture = createCapture('wet-takeoff')
  function at(t: number) {
    capture.advanceTo(t)
    return capture.snapshot()
  }
  const roll = at(captureTimes['wet-takeoff'])
  assert.equal(roll.input.brake, 0)
  assert.ok(roll.wheels.every((w) => w.angleRad > 0 && w.filmMm && w.filmMm > 0))
  const lift = at(18)
  assert.ok(lift.heightM > 0 && lift.wheels.every((w) => !w.contact && w.compressionM === 0))
  assert.equal(lift.surfaces.gear, 1)
  assert.ok(Math.abs(at(20).surfaces.gear - 0.52) < 1e-6)
  assert.equal(at(22).surfaces.gear, 0)
  assert.ok(Math.abs(at(24.5).surfaces.gear - 0.48) < 1e-6)
  assert.equal(at(27).surfaces.gear, 1)
  assert.ok(at(capture.duration).heightM > 40)
})

test('the low pass pulls away from a wet runway without touching it', () => {
  const capture = createCapture('low-pass')
  let minimum = Infinity
  capture.advanceTo(capture.duration, (sim) => {
    assert.equal(runway(sim.position.x, sim.position.z), 'Pine Bend')
    assert.ok(!sim.grounded && !sim.wheels && !sim.end)
    assert.ok(sim.gearState.wheels.every((wheel) => !wheel.contact && wheel.load === 0))
    minimum = Math.min(minimum, sim.height)
  })
  assert.ok(minimum > 0.9 && minimum < 1.1)
  assert.ok(capture.sim.height > 15)
  assert.equal(capture.snapshot().touchdown, null)
})

test('the right main skims the river, then both mains lift clear without a touchdown', () => {
  const c = createCapture('skim')
  c.advanceTo(captureTimes.skim)
  const reference = c.snapshot()
  assert.ok(reference.wheels.every((w) => w.waterClearanceM !== null && w.waterClearanceM > 0))
  assert.deepEqual(reference.waterImpulseNs, [0, 0, 0])
  c.advanceTo((reference.tick + 1) * DT)
  const first = c.snapshot()
  const [left, right, nose] = first.wheels.map((w) => w.waterClearanceM)
  assert.ok(left !== null && left > 0 && nose !== null && nose > 0)
  assert.ok(right !== null && right < 0 && right > -0.01)
  assert.deepEqual(
    first.waterContacts.map((c) => c.wheel),
    [1],
  )
  assert.ok(first.waterContacts[0].entryFraction > 0 && first.waterContacts[0].entryFraction < 1)
  assert.ok(first.waterImpulseNs[1] > 0 && first.waterImpulseNs[2] > 0)
  c.advanceTo(5)
  assert.deepEqual(
    c.snapshot().waterContacts.map((c) => c.wheel),
    [0, 1],
  )
  c.advanceTo(c.duration, (sim) => {
    assert.equal(sim.grounded, false)
    assert.ok(sim.gearState.wheels.every((w) => !w.contact && !w.load))
  })
  const end = c.snapshot()
  assert.equal(end.touchdown, null)
  assert.equal(end.outcome, null)
  assert.equal(end.waterContacts.length, 0)
  assert.ok(end.heightM > 2 && end.velocity[1] > 3)
  assert.ok(end.waterImpulseNs[1] > 100)
  assert.deepEqual(
    end.waterReactionNs,
    end.waterImpulseNs.map((n) => -n),
  )
  c.advanceTo(first.time)
  assert.deepEqual(c.snapshot(), first)
})

test('seeking through the splash evolves the wake but freezes the flight at impact', () => {
  const c = createCapture('water-impact')
  c.advanceTo(captureTimes['water-impact'])
  const splash = c.snapshot()
  assert.equal(splash.outcome?.title, 'Crash')
  assert.match(splash.outcome.detail, /water impact/)
  assert.ok(splash.waterTime > splash.time && splash.waterImpulseNs[1] > 100)
  const { pointM } = splash.waterContacts[0]
  const wave = () => c.sim.water.grid.sample(pointM[0], pointM[2])
  const height = wave()
  assert.ok(Math.abs(height) > 0.001)
  c.advanceTo(c.duration, () => assert.fail('aircraft advanced after impact'))
  const end = c.snapshot()
  assert.notEqual(height, wave())
  assert.ok(Math.abs(end.waterTime - end.time - 2) < 1e-8)
  for (const key of [
    'time',
    'position',
    'velocity',
    'orientation',
    'fuelKg',
    'outcome',
    'waterImpulseNs',
  ] as const)
    assert.deepEqual(end[key], splash[key])
  c.advanceTo(captureTimes['water-impact'])
  assert.deepEqual(c.snapshot(), splash)
  assert.equal(height, wave())
  c.advanceTo(0)
  assert.equal(c.sim.end, null)
  assert.equal(c.sim.water.grid.active, false)
  assert.ok(c.sim.hydro.impulse.length() === 0 && c.sim.waterTime === 0)
})

test('a backward seek replays each step and exported data cannot alter the recording', () => {
  const capture = createCapture('stall')
  const original = capture.sim
  capture.advanceTo(captureTimes.stall)
  const reference = capture.snapshot()
  const edited = capture.snapshot()
  edited.schedule[1].input.pitch = 0
  edited.conditions.baseWind[0] = 10
  capture.advanceTo(100)
  assert.equal(capture.snapshot().time, capture.duration)
  let steps = 0
  capture.advanceTo(reference.time, () => steps++)
  capture.advanceTo(reference.time, () => assert.fail('same time advanced the simulation'))
  assert.notEqual(capture.sim, original)
  assert.equal(steps, reference.tick)
  assert.deepEqual(capture.snapshot(), reference)
  capture.advanceTo(-1)
  assert.equal(capture.snapshot().tick, 0)
})

test('the valley turn and low passes clear the scenery with the gear up', () => {
  const east = createCapture('bank-east')
  const west = createCapture('bank-west')
  for (let t = 0; t <= east.duration; t += 0.5) {
    east.advanceTo(t)
    west.advanceTo(t)
    assert.equal(east.sim.wind.x, -west.sim.wind.x)
    assert.ok(east.sim.position.distanceTo(west.sim.position) < 0.35)
  }
  const valley = createCapture('valley')
  valley.advanceTo(captureTimes.valley)
  assert.ok(valley.sim.bank > 0.6)
  assert.ok(Math.abs(valley.sim.height - 300) < 5)
  for (const flight of [valley, east, west, createCapture('village')]) {
    flight.advanceTo(flight.duration)
    assert.equal(flight.sim.end, null)
    assert.equal(flight.sim.wheels, false)
    assert.ok(flight.sim.height > 10)
  }
})

test('the pond replays isolate wind and rain and report the water below retracted gear', () => {
  const at = (name: CaptureName) => {
    const capture = createCapture(name)
    capture.advanceTo(captureTimes[name])
    const { waterBelow, wheels } = capture.snapshot()
    assert.ok(waterBelow)
    assert.ok(wheels.every((w) => w.waterClearanceM === null))
    return waterBelow
  }
  const still = at('pond-calm')
  assert.equal(still.body, 'pond')
  assert.deepEqual(still.velocityMps, [0, 0, 0])
  assert.deepEqual(still.normal, [0, 1, 0])
  assert.notDeepEqual(at('pond-wind').normal, still.normal)
  assert.equal(at('river-bend').body, 'river')
  const rain = createCapture('pond-rain')
  let ripples = 0
  for (let tick = 180; tick <= 300; tick += 3) {
    rain.advanceTo(tick * DT)
    const water = rain.snapshot().waterBelow
    assert.ok(water && water.body === 'pond')
    if (water.heightM !== still.heightM) ripples++
  }
  assert.ok(ripples > 0)
})

test('replaying a rain stop restores pool size and the order in which tires dry', () => {
  const capture = createCapture('drying')
  function at(t: number) {
    capture.advanceTo(t)
    const frame = capture.snapshot()
    assert.equal(frame.environment.rain, t <= 60 ? 1 : 0)
    assert.ok(frame.wheels.every((w) => w.loadN > 0))
    return frame.wheels.map((w) => w.filmMm)
  }
  const wet = at(60)
  assert.ok(wet.every((w) => w && w > 3))
  const draining = at(80)
  assert.ok(draining.every((w) => w && w < 2))
  assert.deepEqual(at(90).map(Boolean), [false, true, true])
  assert.deepEqual(at(100).map(Boolean), [false, true, false])
  assert.deepEqual(at(115), [0, 0, 0])
  assert.deepEqual(at(60), wet)
  assert.deepEqual(at(80), draining)
})
