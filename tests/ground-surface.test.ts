import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { wheelPoints } from '../src/gear.ts'
import { groundRoughnessAt as sample, relief } from '../src/ground-surface.ts'
import { DEG, DT, FlightSim, groundAt } from '../src/simulation.ts'
import { layout, lerp, offset, pond, shoreline, strips } from '../src/terrain.ts'

test('runway irregularities are submillimetre and the roughest ground lies beyond the fields', () => {
  assert.ok(relief.runway > 0 && relief.runway < 0.001 && relief.road > relief.runway)
  for (const level of [relief.sand, relief.snow, relief.shore]) {
    assert.ok(level > relief.road && level < relief.field)
  }
  assert.ok(relief.rough > relief.field && relief.rock > relief.field)
})

test('pavement, striped turf and adjacent fields repeat at both strips', () => {
  for (const t of strips) {
    assert.equal(sample(0, t), relief.runway)
    assert.equal(sample(-18, t - 100), relief.runway)
    assert.equal(sample(36, t - 345), relief.runway)
    assert.equal(sample(28, t - 120), relief.grass)
    assert.equal(sample(-60, t - 300), relief.grass)
    assert.equal(sample(-96, t - 300), (relief.grass + relief.field) / 2)
    assert.equal(sample(-120, t - 300), relief.field)
  }
})

test('wheels follow the lanes at village paths, their graded edges and both bridge approaches', () => {
  const { houses, approaches } = layout(true)
  for (const house of houses) {
    const p = offset(house, 0, house.setback)
    assert.equal(sample(p.x, p.z), relief.road)
  }
  for (const [a, b] of approaches) {
    const p = lerp(a, b, 0.5)
    assert.equal(sample(p.x, p.z), relief.road)
  }
  assert.equal(sample(-150, -825), relief.road)
  const edge = sample(-150, -828.5)
  assert.ok(edge > relief.road && edge < relief.field)
  assert.equal(sample(-150, -830), relief.field)
})

test('dry sand and gravel follow the river and pond, with rougher ground above the fields', () => {
  const x = shoreline(1010, 1)
  assert.equal(sample(x + 1, 1010), relief.sand)
  assert.equal(sample(x + 6, 1010), relief.shore)
  assert.equal(sample(pond.x + 92, pond.z), relief.sand)
  assert.equal(sample(pond.x + 98, pond.z), relief.shore)
  assert.equal(sample(-150, -300), relief.field)
  assert.equal(sample(2500, 0), relief.rough)
  assert.equal(sample(-4000, 9000), relief.rock)
  assert.equal(sample(-4050, 10000), relief.snow)
})

test('wheel tracks repeat at different times and faster travel increases asymmetric loading', () => {
  // Hold the fuselage level with 40 mm static sag over the same flat 30 m.
  function traverse(x: number, speed: number, time = 0) {
    const sim = new FlightSim()
    sim.orientation.identity()
    sim.velocity.set(0, 0, -speed)
    sim.time = time
    let squared = 0,
      unloaded = 0
    const gear = sim.gearState
    for (let i = 0; i < 300; i++) {
      const z = -400 - 0.1 * i
      sim.position.set(x, groundAt(x, z) + 1.31, z)
      gear.evaluate(sim, DT)
      const [left, right] = gear.wheels
      squared += (left.load - right.load) ** 2
      if (!left.load && right.load) unloaded++
    }
    return { rms: Math.sqrt(squared / 300), unloaded, rumble: gear.rumble }
  }
  const paved = traverse(0, 20)
  const slow = traverse(-150, 5)
  const fast = traverse(-150, 20)
  assert.deepEqual(fast, traverse(-150, 20, 360))
  assert.ok(paved.rms < 200 && !paved.unloaded)
  assert.ok(fast.rms > 1.5 * slow.rms && slow.rms > paved.rms)
  assert.ok(fast.unloaded > slow.unloaded && fast.rumble > slow.rumble)
})

// Still air, full flaps, idle, ten centimetres above the mean surface.
// The field west of the strip has no obstacles or underlying terrain slope.
function flare(x: number, speed: number, sink: number, pitch: number, pull = 0) {
  const sim = new FlightSim(true)
  sim.assists = false
  sim.wind.setScalar(0)
  sim.engineThrottle = sim.input.throttle = 0
  sim.surfaces.rpm = 900
  sim.input.pitch = sim.surfaces.elevator = pull
  sim.pitch = pitch / DEG
  sim.orientation.setFromAxisAngle(new Vector3(1, 0, 0), sim.pitch)
  const main = new Vector3(...wheelPoints[0]).applyQuaternion(sim.orientation)
  sim.position.set(x, groundAt(x, -400) - main.y + 0.1, -400)
  sim.velocity.set(0, -sink, -speed)
  while (!sim.touchdown && !sim.end && sim.time < 2) sim.step()
  assert.ok(sim.touchdown)
  const first = sim.impact
  const warning = sim.warning
  sim.input.brake = sim.input.spoilers = 1
  let roll = 0
  while (!sim.end && sim.time < 15) {
    sim.step()
    roll = Math.max(roll, Math.abs(sim.rollRate))
  }
  return { first, warning, roll, sim }
}

test('a gentle near-stall flare can stop in a field, but a firm arrival can break the gear', () => {
  const soft = flare(-153, 23, 0.65, 10, 0.27)
  assert.ok(soft.warning && soft.sim.touchdown!.speed < 46)
  assert.equal(soft.sim.end?.title, 'Off field')
  assert.equal(soft.sim.velocity.length(), 0)
  assert.ok(soft.sim.wheels && soft.roll * DEG > 10)
  assert.equal(flare(-153, 23, 2.5, 10, 0.27).sim.end?.title, 'Gear failure')
  assert.equal(flare(0, 23, 2.5, 10, 0.27).sim.end?.title, 'Arrived')
})

test('at runway speed a soft first contact can still lead to gear failure during field rollout', () => {
  const field = flare(-153, 30, 0.65, 4)
  const runway = flare(0, 30, 0.65, 4)
  assert.ok(field.first < 1 && field.sim.impact > 4.3)
  assert.equal(field.sim.end?.title, 'Gear failure')
  assert.equal(runway.sim.end?.title, 'Arrived')
  assert.ok(runway.roll < field.roll / 5)
  assert.equal(flare(-153, 23, 0.65, 4).sim.end?.title, 'Off field')
})
