// Research harness only. Run with node --experimental-strip-types scripts/stall-study.ts
// No imports by the playable build and no changes to the current flight model.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { FlightSim, DEG, DT } from '../src/simulation.ts'
import { clamp, ease } from '../src/flight.ts'
import { guide, configure } from '../src/guidance.ts'

function fromCruise() {
  const s = new FlightSim()
  for (let t = 0; t < 180 / DT; t++) {
    if (t % 120 === 0) {
      const [phase, , action] = guide(s, false)
      if (action) configure(s, action)
      s.input.pitch = phase === 'Rotate' ? 0.16 : 0
    }
    s.step()
  }
  assert.ok(!s.end && s.airborne && s.ias > 100 && s.input.throttle === 0.65)
  return s
}

function pull(power: number, command: number, rudder = 0) {
  const sim = fromCruise()
  sim.input.throttle = power
  sim.input.pitch = command
  let onset = Infinity,
    peakPitch = -Infinity,
    lowestPitch = Infinity,
    peakSink = 0,
    enteringSpeed = NaN
  let bank = 0,
    slip = 0,
    maxAOA = 0
  for (let k = 1; k <= 90 / DT && !sim.end; k++) {
    sim.input.yaw = k <= onset + 2 / DT && k > onset ? rudder : 0
    sim.step()
    if (sim.stall && onset === Infinity) {
      onset = k
      enteringSpeed = sim.ias
    }
    maxAOA = Math.max(maxAOA, sim.alpha * DEG)
    peakPitch = Math.max(peakPitch, sim.pitch * DEG)
    lowestPitch = Math.min(lowestPitch, sim.pitch * DEG)
    peakSink = Math.max(peakSink, -sim.velocity.y)
    bank = Math.max(bank, Math.abs(sim.bank) * DEG)
    slip = Math.max(slip, Math.abs(sim.beta) * DEG)
  }
  assert.ok(Number.isFinite(sim.position.y))
  const value = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '—')
  return {
    power,
    command,
    rudder,
    outcome: sim.end?.title ?? 'flying',
    onsetSec: value(onset * DT),
    entryKT: value(enteringSpeed),
    maxPitch: value(peakPitch),
    minPitch: value(lowestPitch),
    maxAOA: value(maxAOA),
    maxSink: value(peakSink),
    maxAbsSlip: value(slip),
    maxAbsBank: value(bank),
  }
}

// Retain the v1 reference polar for the original sampling comparison.
function referenceWing(alpha: number) {
  const critical = (1.6 - 0.27) / 5.25
  const separation = ease((Math.abs(alpha) - critical) / 0.145)
  const lift =
    clamp(0.27 + 5.25 * alpha, -1.14, 1.6) * (1 - separation) + 0.91 * Math.sin(2 * alpha) * separation
  return { critical, separation, lift }
}

// A frozen snapshot of a rolling clean wing, using the original whole-wing
// coefficients as a common illustrative curve. Only the sampling varies.
// 11 m span and 16 m² with a 2:1 linear taper. Each sample is placed at
// its strip's area centroid. No tail, assist, induced flow solver or prop.
function model(count: number) {
  const density = 1.225,
    speed = 30,
    semi = 5.5,
    area = 16
  const panel: { x: number; area: number }[] = []
  if (count === 1) panel.push({ x: 0, area })
  else
    for (const side of [-1, 1]) {
      for (let j = 0; j < count / 2; j++) {
        const a = (2 * j) / count,
          b = (2 * (j + 1)) / count
        const weight = 2 * (b - a) - (b * b - a * a) / 2
        const centroid = (b * b - a * a - (b ** 3 - a ** 3) / 3) / weight
        panel.push({ x: side * semi * centroid, area: (area * weight) / 3 })
      }
    }
  assert.ok(Math.abs(panel.reduce((s, p) => s + p.area, 0) - area) < 1e-9)
  return (angleDeg: number, rateDeg: number) => {
    const U = speed * Math.cos(angleDeg / DEG),
      W = speed * Math.sin(angleDeg / DEG)
    let right = 0,
      left = 0,
      moment = 0
    for (const p of panel) {
      const w = W + (p.x * rateDeg) / DEG
      const alpha = Math.atan2(w, U)
      const { lift, separation, critical } = referenceWing(alpha)
      const drag = 0.029 + 0.049 * lift * lift + 0.64 * separation
      const normal =
        0.5 * density * (U * U + w * w) * p.area * (lift * Math.cos(alpha) + drag * Math.sin(alpha))
      // Positive is a right-wing-down moment about the longitudinal axis.
      moment -= p.x * normal
      if (alpha > critical) {
        if (p.x >= 0) right++
        if (p.x <= 0) left++
      }
    }
    return { moment, left, right }
  }
}

const cruise = fromCruise()
console.log(
  'Cruise at 180 s',
  cruise.ias.toFixed(2),
  'kt IAS, altitude',
  (cruise.position.y - 1.35).toFixed(1),
  'm',
)
console.table([pull(0.65, 0.52), pull(0.65, 1), pull(0.65, 1, 0.65), pull(1, 0.52), pull(1, 1)])
const reference = model(384)
const grid = Array.from({ length: 81 }, (_, j) => 6 + j * 0.25).flatMap((alpha) =>
  [10, 20, 30, 40].map((rate) => ({ alpha, rate, m: reference(alpha, rate).moment })),
)
const summary = [1, 2, 4, 8, 12, 16, 24, 32, 48].map((n) => {
  const calc = model(n)
  let sum = 0,
    wrong = 0
  for (const { alpha, rate, m } of grid) {
    const { moment } = calc(alpha, rate)
    sum += (moment - m) ** 2
    if (Math.abs(m) > 100 && Math.sign(moment) !== Math.sign(m)) wrong++
    assert.ok(Math.abs(moment + calc(alpha, -rate).moment) < 1e-7)
    assert.ok(Math.abs(calc(alpha, 0).moment) < 1e-7)
  }
  const display = (a: number) => Math.round(calc(a, 30).moment)
  return {
    samples: n,
    at10: display(10),
    at13: display(13),
    at14: display(14),
    at16: display(16),
    at18: display(18),
    rmsNm: Math.round(Math.sqrt(sum / grid.length)),
    wrongOrZero: wrong,
  }
})
console.log('Moment in N·m at 30°/s right roll. Positive reinforces the roll.')
console.table(summary)
console.log(
  'Sign comparisons with |reference| > 100 N·m:',
  grid.filter((row) => Math.abs(row.m) > 100).length,
)
for (const a of [10, 13, 14, 16, 18]) console.log('12 strips at', a, 'degrees', model(12)(a, 30))
if (process.argv.includes('--timing')) {
  console.log('Node', process.version, process.platform, process.arch)
  for (const n of [2, 12, 16, 24]) {
    const fn = model(n)
    let sum = 0
    const us = []
    for (let k = 0; k < 8; k++) {
      const start = performance.now()
      for (let j = 0; j < 30000; j++) sum += fn(6 + (j % 81) * 0.25, 10 + (j % 31)).moment
      if (k) us.push(((performance.now() - start) * 1000) / 30000)
    }
    assert.ok(Number.isFinite(sum))
    console.log(n, 'samples, median µs per snapshot', us.sort((a, b) => a - b)[3].toFixed(3))
  }
}
