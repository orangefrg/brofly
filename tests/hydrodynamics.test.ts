import assert from 'node:assert/strict'
import test from 'node:test'
import { Euler, Vector3 } from 'three'
import { createCapture } from '../src/capture.ts'
import { configure, guide } from '../src/guidance.ts'
import { DEG, DT, FlightSim } from '../src/simulation.ts'
import { bedAt, pond, shoreline, WATER } from '../src/terrain.ts'

function pondEntry(height: number, gear = 0, bank = 0) {
  const s = new FlightSim(true)
  s.wind.setScalar(0)
  s.position.set(pond.x, WATER + height, pond.z + 60)
  s.pitch = 0
  s.bank = bank / DEG
  s.orientation.setFromEuler(new Euler(0, 0, -s.bank))
  s.input.throttle = s.engineThrottle = 0
  s.velocity.setScalar(0)
  s.input.gear = s.surfaces.gear = gear
  s.water.reset(s)
  return s
}

// Isolate a single water solve at a prescribed pose, without gravity,
// propulsion, aerodynamics or solid contact.
function resolve(s: FlightSim) {
  s.hydro.startTick()
  s.hydro.begin(s, DT)
  s.hydro.resolve(s, DT)
  return s.hydro
}

test('a still hull displaces its own mass and has a stable pitch equilibrium', () => {
  function float(pitch: number) {
    const s = pondEntry(0)
    s.orientation.setFromEuler(new Euler(pitch / DEG, 0, 0))
    let lo = 0,
      hi = 0.6
    for (let i = 0; i < 28; i++) {
      const h = (lo + hi) / 2
      s.position.y = WATER + h
      s.water.reset(s)
      s.velocity.setScalar(0)
      s.omega.setScalar(0)
      const { force, volume, moment } = resolve(s)
      assert.ok(Math.abs(force.y - 9810 * volume) < 1e-8)
      assert.ok(Math.hypot(force.x, force.z, moment.y, moment.z) < 1e-8)
      if (force.y > s.mass * 9.81) lo = h
      else hi = h
    }
    assert.ok(Math.abs(s.mass - 1000 * s.hydro.volume) < 0.001)
    assert.ok(lo > 0.15 && hi < 0.35)
    return s.hydro.moment.x
  }
  assert.ok(float(0) > 0 && float(5) < 0)
})

test('water drag removes energy, and entry, rotation and planing affect independent contact loads', () => {
  for (const sign of [-1, 1]) {
    const s = pondEntry(1.28, 1)
    const velocity = s.velocity.set(3 * sign, 0, -21 * sign).clone()
    const { drag, force, impulse } = resolve(s)
    assert.ok(drag.dot(velocity) < 0)
    assert.ok(force.y > 1000)
    assert.ok(s.velocity.sub(velocity).multiplyScalar(s.mass).distanceTo(impulse) < 1e-9)
    assert.ok(s.water.grid.impulse.clone().add(impulse).length() < 1e-9)
  }
  const rotating = pondEntry(1.3, 1)
  rotating.omega.z = -1
  const { contacts, moment } = resolve(rotating)
  assert.equal(contacts.length, 3)
  const [left, right] = contacts
  assert.ok(right.sink > 1.5 && left.sink === 0 && moment.z > 0)
  assert.ok(right.impulse.y > 4 * left.impulse.y)
  const still = pondEntry(1.3, 1)
  const impact = pondEntry(1.3, 1)
  impact.velocity.y = -4
  assert.ok(resolve(impact).force.y > 10 * resolve(still).force.y)
})

test('a wheel meets the depressed surface and moving water from its previous load', () => {
  const s = pondEntry(1.28, 1)
  function load() {
    // Repeat the same pose and point motion to isolate the grid feedback.
    s.velocity.set(0, -2, -21)
    s.omega.setScalar(0)
    const { contacts, force, volume } = resolve(s)
    return { sink: contacts[1].sink, lift: force.y, volume }
  }
  const calm = load()
  s.time = DT
  s.water.step(s, DT)
  const disturbed = load()
  assert.ok(disturbed.volume < calm.volume && disturbed.sink < calm.sink)
  assert.ok(disturbed.lift < calm.lift)
  s.water.reset(s)
  assert.deepEqual(load(), calm)
})

test('wheels enter on a crest, clear the trough and fold into the airframe', () => {
  function passes(time: number, gear: number, height = 1.36) {
    const s = pondEntry(height, gear)
    s.time = time
    s.wind.x = 11
    s.water.reset(s)
    return resolve(s).contacts.filter((c) => c.part === 'wheel')
  }
  assert.ok(passes(1.25, 1).some((c) => c.wheel === 1))
  assert.ok(!passes(0.25, 1).some((c) => c.wheel === 1))
  assert.equal(passes(1.25, 0).length, 0)
  assert.equal(passes(1.25, 0.5).length, 0)
  const [left, right] = passes(1.25, 0.5, 0.86)
  assert.ok(left.point.x < pond.x && right.point.x > pond.x)
  assert.ok(right.point.x - left.point.x < 2)
})

test('only the wheel reaching the bed or bank can compress and brake', () => {
  const bank = shoreline(1010, 1)
  for (const offset of [-3, -2, -1.8]) {
    const s = pondEntry(1.32, 1)
    s.position.set(bank + offset, WATER + 1.32, 1010)
    s.velocity.x = 3
    s.input.brake = 1
    s.step()
    const [left, right, nose] = s.gearState.wheels
    for (const w of [left, nose]) assert.ok(!w.contact && !w.load && !w.gripLimit && !w.compression)
    assert.equal(right.contact, offset >= -2)
    assert.equal(right.gripLimit > 0, offset >= -2)
    assert.equal(bedAt(right.point.x, right.point.z) < WATER, offset < -1.8)
    assert.equal(
      s.hydro.contacts.some((c) => c.wheel === 1),
      offset < -1.8,
    )
    assert.equal(s.end, null)
  }
})

test('a low wing catches before the belly and generates mirrored roll and yaw', () => {
  for (const side of [-1, 1]) {
    const s = pondEntry(3.1, 0, side * 25)
    s.velocity.set(0, -1.5, -24)
    let touched = false
    for (let i = 0; i < 120 && !s.end; i++) {
      s.step()
      if (!s.hydro.contacts.length || touched) continue
      touched = true
      assert.ok(s.hydro.contacts.every((c) => c.part === 'wing' && side * (c.point.x - pond.x) > 3))
      assert.ok(side * s.hydro.moment.z > 0 && side * s.hydro.moment.y < 0)
    }
    assert.equal(s.end?.title, 'Crash')
    assert.match(s.end.detail, /wing/)
    assert.equal(s.touchdown, null)
  }
})

test('river practice can ditch at idle or climb clear on a fresh attempt', () => {
  const idle = FlightSim.riverApproach()
  const start = idle.position.clone()
  assert.equal(idle.input.throttle, 0)
  const phases = new Set<string>()
  for (let tick = 0; tick < 10 / DT && !idle.end; tick++) {
    idle.step()
    phases.add(guide(idle, false)[0])
  }
  for (const phase of ['Over water', 'Water contact', 'Engine out']) assert.ok(phases.has(phase))
  assert.equal(idle.end?.title, 'Ditching')
  assert.ok(idle.settling && idle.water.grid.active && idle.hydro.immersed)
  idle.advanceWater(0.25)

  const retry = FlightSim.riverApproach()
  assert.deepEqual(retry.position, start)
  assert.ok(retry.running && !retry.settling && !retry.water.grid.active)
  assert.equal(retry.waterTime, 0)
  const action = guide(retry, false)[2]
  assert.equal(action, 'Go around')
  configure(retry, action)
  for (let tick = 0; tick < 10 / DT; tick++) retry.step()
  assert.equal(retry.end, null)
  assert.equal(retry.hydro.impulse.length(), 0)
  assert.ok(retry.height > 20)
})

test('a fast vertical entry cannot register as a water stop', () => {
  for (const gear of [0, 1]) {
    const s = pondEntry(gear ? 1.43 : 0.68, gear)
    s.velocity.y = -23
    for (let tick = 0; tick < 6 && !s.end; tick++) s.step()
    assert.equal(s.end?.title, 'Crash')
    assert.ok(s.hydro.impulse.y > 0 && s.velocity.y < -10)
    assert.equal(s.touchdown, null)
  }
})

test('halving the step preserves the first wheel and recovery in the river skim', () => {
  const normal = createCapture('skim')
  const half = createCapture('skim').sim
  let first = 0
  // Follow the same control schedule, including the recovery at 5 s.
  normal.advanceTo(normal.duration, (sim) => {
    Object.assign(half.input, sim.input)
    for (let i = 0; i < 2; i++) {
      half.step(DT / 2)
      if (!first && half.hydro.contacts.length) {
        first = half.time
        assert.deepEqual(
          half.hydro.contacts.map((c) => c.wheel),
          [1],
        )
      }
    }
  })
  assert.ok(Math.abs(first - 587 * DT) <= DT)
  assert.equal(half.end, null)
  assert.equal(half.touchdown, null)
  assert.ok(half.height > 2 && half.position.distanceTo(normal.sim.position) < 0.1)
  const impulse = normal.sim.hydro.impulse
  assert.ok(half.hydro.impulse.distanceTo(impulse) < 0.05 * impulse.length())
})

test('matched pond entries preserve water impulse, pitch and deceleration trends at half step', (t) => {
  function run(name: 'ditch-up' | 'ditch-down' | 'water-impact', dt: number) {
    const sim = createCapture(name).sim
    let firstZ = 0,
      lowest = Infinity,
      peak = 0
    let cut = false
    const before = new Vector3(),
      sum = new Vector3()
    for (let i = 0; i < 12 / dt && !sim.end; i++) {
      const v = sim.velocity.z
      before.copy(sim.hydro.impulse)
      sim.step(dt)
      if (!sim.hydro.contacts.length) continue
      if (!firstZ) firstZ = sim.position.z
      peak = Math.max(peak, (sim.velocity.z - v) / (9.81 * dt))
      lowest = Math.min(lowest, sim.pitch * DEG)
      assert.equal(sim.grounded, false)
      assert.equal(sim.touchdown, null)
      assert.ok(sim.gearState.wheels.every((w) => !w.load && !w.gripLimit))
      if (sim.hydro.immersed) cut = true
      if (cut) assert.ok(!sim.running && !sim.flow && !sim.powerKW && !sim.surfaces.rpm)
      sum.setScalar(0)
      for (const c of sim.hydro.contacts) sum.add(c.impulse)
      assert.ok(sum.distanceTo(before.subVectors(sim.hydro.impulse, before)) < 1e-8)
      assert.ok(sum.distanceTo(sim.hydro.force.clone().multiplyScalar(dt)) < 1e-8)
      assert.ok(sim.water.grid.impulse.clone().add(sim.hydro.impulse).length() < 1e-8)
    }
    assert.equal(sim.end?.title, name === 'water-impact' ? 'Crash' : 'Ditching')
    assert.equal(cut, name === 'ditch-down')
    const run = firstZ - sim.position.z
    t.diagnostic(
      [
        name,
        1 / dt + ' Hz',
        sim.time.toFixed(3) + ' s',
        run.toFixed(2) + ' m',
        lowest.toFixed(2) + '°',
        peak.toFixed(3) + ' g',
      ].join(' · '),
    )
    return { sim, run, lowest, peak }
  }
  function compare(name: Parameters<typeof run>[0]) {
    const a = run(name, DT),
      b = run(name, DT / 2)
    assert.ok(a.sim.position.distanceTo(b.sim.position) < 1)
    assert.ok(Math.abs(a.sim.time - b.sim.time) < 0.05)
    assert.ok(Math.abs(a.lowest - b.lowest) < 0.25)
    assert.ok(Math.abs(a.peak - b.peak) < 0.1)
    assert.ok(a.sim.hydro.impulse.distanceTo(b.sim.hydro.impulse) < 0.02 * a.sim.hydro.impulse.length())
    return a
  }
  const up = compare('ditch-up'),
    down = compare('ditch-down')
  assert.ok(down.lowest < up.lowest - 10)
  assert.ok(down.peak > 2 * up.peak)
  assert.ok(down.run > 20 && down.run < 0.6 * up.run)
  compare('water-impact')
})
