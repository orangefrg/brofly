import { Vector3, type Quaternion } from 'three'
import { clamp, ease } from './flight.ts'
import { groundAt } from './terrain.ts'
import type { FlightSim } from './simulation.ts'

// All forces use aircraft axes (+X right, +Y up, -Z forward). Positive
// pitch, right yaw and right roll correspond to +X, -Y and -Z moments.
// Coefficients are game tuning for a fictional low-wing tourer. They are
// finite-wing approximations and include no separate induced-velocity solve.
const boundaries = [0, 0.076, 0.32, 0.57, 0.76, 0.944, 1]
const area = 16
const arm = 4.05
const tailArea = 3.25
const tailSlope = 3.8
const elevatorTravel = 0.265
const rad = Math.PI / 180

const wingspan = 11
const inducedDrag = 0.048

// Induced drag relief at fixed lift. Approximate the height/span examples
// in FAA PHAK ch. 5 (1/10, 1/4 and one span), then fade out smoothly.
export function groundEffectAt(clearance: number) {
  const h = Math.max(0, clearance) / wingspan
  if (h >= 1.5) return 0
  return (0.75 * Math.exp(-4.8 * h) + 0.015 * Math.exp(-0.7 * h)) * (1 - ease((h - 1) * 2))
}

function strips() {
  const sections = []
  for (const side of [-1, 1]) {
    for (let j = 0; j < 6; j++) {
      const a = boundaries[j],
        b = boundaries[j + 1]
      const weight = 2 * (b - a) - (b * b - a * a) / 2
      const u = (b * b - a * a - (b ** 3 - a ** 3) / 3) / weight
      const slope = 0.094 * side
      const overlap = Math.max(0, Math.min(b, 0.533) - Math.max(a, 0.125)) / (b - a)
      sections.push({
        side,
        area: (area * weight) / 3,
        chord: 2.06 - 0.99 * u,
        offset: new Vector3(side * (0.41 + 5.09 * u), -0.27 + 0.48 * u, 0.025 + 0.2 * (u - 0.44)),
        normal: new Vector3(-Math.sin(slope), Math.cos(slope), 0),
        // Washout, varying local maximum lift and independent hinges.
        twist: (0.55 - 1.8 * u * u) * rad,
        flap: j === 1 || j === 2,
        aileron: j === 3 || j === 4,
        spoiler: overlap,
        alpha: 0,
        previousAlpha: 0,
        critical: 0.25,
        separation: 0,
        stalled: false,
        speed: 0,
        lift: 0,
        drag: 0,
        groundEffect: 0,
        wind: new Vector3(),
      })
    }
  }
  return sections
}

export type WingSection = ReturnType<typeof strips>[number]

// Continuous, signed angle response. Static separation is the target of
// the lagged section state, not a global switch at a critical airspeed.
function liftCurve(alpha: number, attached: number, separation: number, spoilers: number) {
  return (attached * (1 - separation) + 0.85 * Math.sin(2 * alpha) * separation) * (1 - 0.68 * spoilers)
}

export class Aerodynamics {
  sections = strips()
  force = new Vector3()
  moment = new Vector3()
  private flow = new Vector3()
  private air = new Vector3()
  private point = new Vector3()
  private rotational = new Vector3()
  private load = new Vector3()
  private torque = new Vector3()
  private previousFlow = false
  private tail = [new Vector3(-0.93, 0.12, arm), new Vector3(0.93, 0.12, arm)]
  private fin = new Vector3(0, 0.95, 3.86)
  separated = 0
  stalledArea = 0
  margin = 0
  rudderPressure = 0
  rollPower = 0

  // Point speed = relative translation + omega cross r. Wind is evaluated
  // at each moving point in world space, so a gust can hit one wing first.
  private at(sim: FlightSim, inv: Quaternion, offset: Vector3, wind = this.air) {
    const p = this.point.copy(offset).applyQuaternion(sim.orientation).add(sim.position)
    sim.weather.sample(p.x, p.y, p.z, sim.time, sim.wind, wind)
    this.flow.copy(sim.velocity).sub(wind).applyQuaternion(inv)
    return this.flow.add(this.rotational.crossVectors(sim.omega, offset))
  }
  private apply(offset: Vector3) {
    this.force.add(this.load)
    this.moment.add(this.torque.crossVectors(offset, this.load))
  }
  evaluate(
    sim: FlightSim,
    inv: Quaternion,
    local: Vector3,
    density: number,
    thrust: number,
    dt: number,
  ) {
    const s = sim.surfaces
    const speed = sim.airspeed
    const forward = -local.z
    const q = 0.5 * density * speed * speed
    // The clearance of a banked wing can differ by half a span from the CG.
    const nearGround = sim.height < wingspan * 2
    const parallel = sim.upVertical ** 2
    const wash =
      Math.sqrt(forward * forward + (2 * Math.max(0, thrust)) / (density * 2.9)) - Math.abs(forward)
    const alpha = sim.alpha
    const beta = sim.beta
    this.stalledArea = this.separated = this.rollPower = 0
    this.margin = Math.PI
    // Fuselage, wheels, thrust offset, reaction torque and unequal prop
    // blade loading. The propeller turns clockwise as seen by the pilot.
    const drag =
      q * area * (0.014 + 0.015 * s.gear + 0.07 * Math.sin(alpha) ** 2 + 0.22 * Math.sin(beta) ** 2)
    this.force.copy(local).multiplyScalar(-drag / Math.max(speed, 0.01))
    this.force.x -= q * area * 0.28 * Math.sin(beta)
    this.force.z -= thrust
    this.moment.set(0.028 * thrust, Math.max(0, thrust) * 0.36 * Math.sin(alpha), sim.driveTorque)
    let circulation = 0
    for (const section of this.sections) {
      const { side, offset, normal, chord } = section
      const v = this.at(sim, inv, offset, section.wind)
      const U = -v.z + wash * 0.68 * clamp((1.27 - Math.abs(offset.x)) / 0.63)
      const W = -v.dot(normal)
      const a = Math.atan2(W, U)
      const u2 = U * U + W * W
      const localSpeed = (section.speed = Math.sqrt(u2))
      const qA = 0.5 * density * u2 * section.area
      const flap = section.flap ? s.flaps : 0
      const spoiler = section.spoiler * s.spoilers
      const ail = section.aileron ? -side * s.aileron : 0
      const incidence = a + section.twist
      section.alpha = incidence
      const critical = (section.critical =
        (incidence >= 0 ? 14.65 - 1.35 * flap - 1.6 * ail : 15.2) * rad)
      const da = this.previousFlow ? clamp((incidence - section.previousAlpha) / dt, -2, 2) : 0
      section.previousAlpha = incidence
      // Goman–Khrabrov-style relaxation. Delayed break under a fast pull,
      // slower reattachment and explicit load loss on the affected strip.
      const transit = chord / Math.max(10, localSpeed)
      const excursion = Math.abs(incidence) - critical
      const lagged = excursion - Math.sign(incidence) * da * 0.65 * transit
      const equilibrium = ease((lagged + 0.012) / 0.142) * ease(localSpeed / 9)
      const tau = transit * (equilibrium > section.separation ? 1.05 : 2.6)
      section.separation += (equilibrium - section.separation) * -Math.expm1(-dt / tau)
      const sep = section.separation
      section.stalled = localSpeed > 6 && (sep > 0.1 || (section.stalled && sep > 0.035))
      this.stalledArea += section.stalled ? section.area / area : 0
      this.separated += (sep * section.area) / area
      if (localSpeed > 8) this.margin = Math.min(this.margin, -excursion)
      // The local height is measured at the lifting surface, not the wheels.
      // Less induced angle steepens the attached lift curve. Keep the section
      // lift cap, stall dynamics and signed post-stall forces intact.
      const relief = (section.groundEffect = nearGround
        ? groundEffectAt(this.point.y - groundAt(this.point.x, this.point.z)) * parallel * (1 - sep)
        : 0)
      const attached = clamp(
        (0.31 + 5.36 * incidence + 1.05 * flap + 0.345 * ail) / (1 - 0.19 * relief),
        -1.18,
        1.68 + 0.92 * flap + 0.15 * ail,
      )
      const cl = liftCurve(a, attached, sep, spoiler)
      const cd =
        0.012 +
        inducedDrag * cl * cl * (1 - relief) +
        0.074 * flap * flap +
        0.25 * spoiler +
        0.014 * ail * ail +
        sep * (0.22 + 1.46 * Math.sin(a) ** 2)
      const lift = (section.lift = cl * qA),
        drag = (section.drag = cd * qA)
      circulation += ((cl * section.area) / area) * (1 - 0.28 * relief)
      if (section.aileron) this.rollPower += qA * 0.345 * (1 - sep) * Math.abs(offset.x)
      // Lift is normal to chord-plane airflow, drag is parallel to it.
      const cos = Math.cos(a),
        sin = Math.sin(a)
      this.load.copy(normal).multiplyScalar(lift * cos + drag * sin)
      this.load.z = drag * cos - lift * sin
      this.apply(offset)
      this.moment.x +=
        qA * chord * ((-0.033 - 0.068 * flap - 0.02 * ail) * (1 - sep) - 0.048 * sep * Math.sin(2 * a))
    }
    this.previousFlow = true
    // Downwash at the tail follows wing circulation. Sample the two
    // halves independently, including the rotational velocity in a spin.
    const downwash = 0.056 * circulation
    for (const offset of this.tail) {
      const v = this.at(sim, inv, offset)
      const U = -v.z + 0.34 * wash
      const W = -v.y
      const a = Math.atan2(W, U)
      const qt = ((0.5 * density * (U * U + W * W) * tailArea) / 2) * (1 - 0.32 * this.separated)
      const incidence = a - 0.014 - downwash
      const loss = ease((Math.abs(incidence) - 0.32) / 0.44)
      const cl =
        clamp(tailSlope * (incidence - elevatorTravel * s.elevator), -1.3, 1.3) * (1 - loss) +
        (0.8 * Math.sin(2 * a) - 0.34 * s.elevator * Math.cos(a)) * loss
      const cd = 0.013 + 0.088 * cl * cl + loss * 1.42 * Math.sin(a) ** 2
      this.load.set(
        0,
        qt * (cl * Math.cos(a) + cd * Math.sin(a)),
        qt * (cd * Math.cos(a) - cl * Math.sin(a)),
      )
      this.apply(offset)
    }
    const vf = this.at(sim, inv, this.fin)
    const U = -vf.z + 0.56 * wash
    const slip = Math.atan2(vf.x, U)
    const qf = (this.rudderPressure =
      0.5 * density * (U * U + vf.x * vf.x) * 1.94 * (1 - 0.39 * this.separated))
    const finLoss = ease((Math.abs(slip) - 0.28) / 0.65)
    const cy =
      clamp(3.05 * slip + 0.69 * s.rudder, -1.28, 1.28) * (1 - finLoss) +
      (0.78 * Math.sin(2 * slip) + 0.28 * s.rudder * Math.cos(slip)) * finLoss
    const cd = 0.014 + 0.09 * cy ** 2 + 1.4 * finLoss * Math.sin(slip) ** 2
    this.load.set(
      -qf * (cy * Math.cos(slip) + cd * Math.sin(slip)),
      0,
      qf * (cd * Math.cos(slip) - cy * Math.sin(slip)),
    )
    this.apply(this.fin)
  }
}
