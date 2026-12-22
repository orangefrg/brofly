import assert from 'node:assert/strict'
import test from 'node:test'
import { clamp } from '../src/flight.ts'
import { DT, FlightSim } from '../src/simulation.ts'

// Check the motion independently of the spin indicator. Measure rotation about
// world vertical from successive attitudes, avoiding Euler wrap in steep dives.
function checkSpin(sim: FlightSim, direction: number) {
  const inverse = sim.orientation.clone()
  const delta = sim.orientation.clone()
  const initialSpeed = sim.ias
  let rotation = 0
  let stalledRotation = 0
  for (let j = 0; j < 6 / DT; j++) {
    inverse.copy(sim.orientation).invert()
    sim.step()
    delta.copy(sim.orientation).multiply(inverse)
    const angle = -2 * Math.atan2(delta.y, delta.w) * direction
    rotation += angle
    const separated = sim.sections.filter((s) => s.stalled && s.separation > 0.2)
    if (
      angle > DT &&
      sim.velocity.y < -10 &&
      separated.length >= sim.sections.length / 3 &&
      sim.spinning
    )
      stalledRotation += DT
  }
  assert.ok(rotation > 2 * Math.PI, 'at least one full turn in the requested direction')
  assert.ok(stalledRotation > 5, 'sustained rotation, separated flow and descent together')
  assert.ok(Math.abs(sim.ias - initialSpeed) < 15, 'airspeed stays bounded during the spin')
}

function recover(sim: FlightSim, direction: number) {
  const { input } = sim
  const altitude = sim.position.y
  // One opposite-rudder input. Ease the stick through neutral, then wait
  // for the wing to reattach and rotation to slow before using ailerons.
  input.yaw = -direction
  let attached = 0
  for (let j = 0; j < 8 / DT && attached < 0.15; j++) {
    input.pitch = 1 - 1.17 * clamp((j * DT - 0.2) / 0.8)
    if (sim.yawRate * direction < 0.1 || sim.verticalTurn * direction < 0.1) input.yaw = 0
    sim.step()
    const clear = !sim.stall && Math.abs(sim.verticalTurn) < 0.45 && Math.abs(sim.alpha) < 0.2
    attached = clear ? attached + DT : 0
  }
  assert.ok(attached >= 0.15, 'unloading should arrest stalled rotation')
  input.yaw = 0

  // Level the wings and pull out using only the simulated pilot controls.
  let stable = 0
  for (let j = 0; j < 16 / DT; j++) {
    input.roll = clamp(-sim.bank - 0.32 * sim.rollRate, -0.85, 0.85)
    const upright = Math.abs(sim.bank) < 0.55
    input.pitch = upright ? clamp(-1.6 * sim.pitch - 0.5 * sim.pitchRate + 0.03, -0.25, 0.43) : 0
    if (sim.warning && input.pitch > 0) input.pitch = 0
    if (upright && sim.pitch > -0.3 && sim.ias > 60) input.throttle = 0.65
    sim.step()
    const level = Math.abs(sim.pitch) < 0.25 && Math.abs(sim.bank) < 0.35 && Math.abs(sim.velocity.y) < 8
    const flying = !sim.warning && !sim.spinning && Math.abs(sim.verticalTurn) < 0.25 && sim.ias > 55
    stable = level && flying ? stable + DT : 0
  }
  assert.equal(sim.end, null)
  assert.ok(stable >= 2, 'recovery should persist beyond the initial pullout')
  assert.ok(altitude - sim.position.y < 650, 'limit altitude loss during recovery')
}

for (const direction of [-1, 1]) {
  const side = direction < 0 ? 'left' : 'right'
  for (const assists of [false, true]) {
    test(`${side} spin persists after centering rudder and can be recovered with assists ${assists ? 'on' : 'off'}`, () => {
      const sim = new FlightSim(false, 1, true)
      sim.assists = assists
      sim.input.throttle = 0
      for (let j = 0; j < 12 / DT; j++) {
        sim.input.pitch = Math.min(1, j * DT)
        if (sim.warning) sim.input.yaw = direction
        sim.step()
      }
      assert.equal(sim.input.yaw, direction)
      checkSpin(sim, direction)
      sim.input.yaw = 0
      checkSpin(sim, direction)
      recover(sim, direction)
    })
  }

  test(`a fast ${side} spiral dive with attached flow does not trigger the spin indicator`, () => {
    const sim = new FlightSim(false, 1, true)
    sim.assists = false
    sim.input.throttle = 0
    let divingTurn = 0
    for (let j = 0; j < 18 / DT; j++) {
      if (j >= 1 / DT) sim.input.yaw = direction
      sim.step()
      assert.equal(sim.spinning, false)
      if (sim.verticalTurn * direction > 0.52 && sim.velocity.y < -20 && !sim.stall) divingTurn += DT
    }
    assert.equal(sim.end, null)
    assert.ok(divingTurn > 2 && sim.ias > 120, 'exercise a fast descending turn without a stall')
  })
}
