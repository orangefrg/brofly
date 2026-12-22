import { Vector3, type Quaternion } from 'three'
import { panelAngle, panelSpan, rudderTravel, type PanelKind } from './control-surfaces.ts'
import { clamp, ease } from './flight.ts'
import { groundAt } from './terrain.ts'
import type { FlightSim } from './simulation.ts'

// All forces use aircraft axes (+X right, +Y up, -Z forward). Positive
// pitch, right yaw and right roll correspond to +X, -Y and -Z moments.
// Coefficients are game tuning for a fictional low-wing tourer. They are
// finite-wing approximations and include no separate induced-velocity solve.
const { flap, aileron } = panelSpan
const wingStations = [0, flap[0], 0.32, flap[1], 0.76, aileron[1], 1]
const tailStations = [0, 1 / 3, 2 / 3, 1]
const panelFraction = 0.25
const area = 16
const tailArea = 3.25
const tailSlope = 3.8
const finSlope = 3.05
const rudderEffect = 0.69
const propellerHeight = 0.023 // shaft center above the CG, m
const rad = Math.PI / 180

const wingspan = 11
const inducedDrag = 0.048
export const staticRpm = 2250 // full throttle at zero forward speed

// Added axial airspeed through the slipstream, in m/s.
export function propwashSpeed(forward: number, density: number, thrust: number) {
  return Math.sqrt(forward * forward + (2 * Math.max(0, thrust)) / (density * 2.9)) - Math.abs(forward)
}

// Induced drag relief at fixed lift. Approximate the height/span examples
// in FAA PHAK ch. 5 (1/10, 1/4 and one span), then fade out smoothly.
export function groundEffectAt(clearance: number) {
  const h = Math.max(0, clearance) / wingspan
  if (h >= 1.5) return 0
  return (0.75 * Math.exp(-4.8 * h) + 0.015 * Math.exp(-0.7 * h)) * (1 - ease((h - 1) * 2))
}

function airfoil(
  side: number,
  area: number,
  chord: number,
  offset: Vector3,
  normal: Vector3,
  washFraction: number,
) {
  return {
    side,
    area,
    chord,
    offset,
    normal,
    washFraction,
    propwash: 0,
    alpha: 0,
    critical: 0.25,
    separation: 0,
    stalled: false,
    speed: 0,
    lift: 0,
    drag: 0,
    wind: new Vector3(),
  }
}

// A broad strip or rigid flap can have only its inboard edge in the
// slipstream. Average the radial falloff by chord once at construction.
function wingWash(a: number, b: number) {
  let washed = 0,
    total = 0
  for (let i = 0; i < 12; i++) {
    const u = a + ((i + 0.5) / 12) * (b - a)
    const chord = 2.06 - 0.99 * u
    const x = 0.41 + 5.09 * u
    washed += chord * clamp((1.27 - x) / 0.63)
    total += chord
  }
  return (0.68 * washed) / total
}

// Integrate the linear taper over a span interval. Areas are normalized
// to the reference planforms, including the last quarter of the chord.
function element(tail: boolean, side: number, a: number, b: number) {
  const root = tail ? 1.48 : 2.06
  const taper = tail ? 0.64 : 0.99
  const width = b - a
  const mean = root - (taper * (a + b)) / 2
  const u = (a + b) / 2 - (taper * width ** 2) / (12 * mean)
  const chord = root - taper * u
  const slope = side * (tail ? 0.046 : 0.094)
  const offset = tail
    ? new Vector3(side * (0.06 + 1.9 * u), 0.173 + 0.088 * u, 4.05 + 0.22 * (u - 0.45))
    : new Vector3(side * (0.41 + 5.09 * u), -0.27 + 0.48 * u, 0.025 + 0.2 * (u - 0.44))
  const trailingEdge = tail ? 4.52 + 0.01 * u : 0.89 - 0.5 * u
  const normal = new Vector3(-Math.sin(slope), Math.cos(slope), 0)
  const size = ((tail ? tailArea : area) * width * mean) / (2 * root - taper)
  const wash = tail ? 0.68 * clamp((1.58 - Math.abs(offset.x)) / 1.3) : wingWash(a, b)
  return {
    ...airfoil(side, size, chord, offset, normal, wash),
    trailingEdge,
    twist: tail ? -0.014 : (0.55 - 1.8 * u * u) * rad,
    spoiler: tail ? 0 : Math.max(0, Math.min(b, 0.533) - Math.max(a, 0.125)) / width,
    groundEffect: 0,
  }
}

function movingPanel(kind: PanelKind, side: number) {
  const [a, b] = panelSpan[kind]
  const panel = element(kind === 'elevator', side, a, b)
  panel.area *= panelFraction
  const radius = (panel.chord * panelFraction) / 2
  const hinge = panel.offset.clone()
  hinge.z = panel.trailingEdge - 2 * radius
  panel.offset.z = hinge.z + radius
  return { ...panel, kind, hinge, radius, deflection: 0 }
}

type ControlPanel = ReturnType<typeof movingPanel>

function liftingSurface(tail: boolean) {
  const panels: ControlPanel[] = []
  const sections = []
  const stations = tail ? tailStations : wingStations
  for (const side of [-1, 1]) {
    if (tail) panels.push(movingPanel('elevator', side))
    else panels.push(movingPanel('flap', side), movingPanel('aileron', side))
    for (let j = 1; j < stations.length; j++) {
      const a = stations[j - 1],
        b = stations[j]
      const strip = element(tail, side, a, b)
      const panel = panels.find(
        (p) => p.side === side && panelSpan[p.kind][0] <= a && panelSpan[p.kind][1] >= b,
      )
      // Preserve the clean airfoil's center of pressure when the trailing
      // quarter moves to its own force point aft of the hinge.
      const panelArea = panel ? strip.area * panelFraction : 0
      const fixedArea = strip.area - panelArea
      if (panel) {
        const aft = strip.trailingEdge - (strip.chord * panelFraction) / 2
        strip.offset.z -= ((aft - strip.offset.z) * panelArea) / fixedArea
      }
      sections.push({ ...strip, panel, fixedArea, panelShare: panel ? panelArea / panel.area : 0 })
    }
  }
  return { panels, sections, elements: [...panels, ...sections] }
}

// Three equal-height bands of the tapered fin. Rounded area fractions
// and force points follow the mesh, normalized to the tuned 1.94 m²
// reference and a combined pressure center 0.95 m high and 3.86 m aft.
// Positive side lift points left, so positive rudder yaws the nose right.
function verticalTail() {
  const area = 1.94
  const normal = new Vector3(-1, 0, 0)
  const chord = 1.396
  const radius = (chord * panelFraction) / 2
  const center = new Vector3(0, 0.95, 4.48)
  const hinge = center.clone()
  hinge.z -= radius
  const rudder = {
    ...airfoil(0, area * panelFraction, chord, center, normal, 0.65),
    swirl: 0,
    kind: 'rudder' as const,
    hinge,
    radius,
    deflection: 0,
  }
  function strip(panelShare: number, y: number, z: number, chord: number, wash: number) {
    const size = area * panelShare
    return {
      ...airfoil(0, size, chord, new Vector3(0, y, z), normal, wash),
      swirl: 0,
      fixedArea: size * (1 - panelFraction),
      panel: rudder,
      panelShare,
    }
  }
  const sections = [
    strip(0.455, 0.5, 3.37, 1.77, 0.76),
    strip(0.318, 1.09, 3.78, 1.22, 0.5),
    strip(0.227, 1.66, 4.05, 0.88, 0.12),
  ]
  return { rudder, sections, elements: [rudder, ...sections] }
}

export type WingSection = ReturnType<typeof liftingSurface>['sections'][number]
export type Airfoil = WingSection | ControlPanel | ReturnType<typeof verticalTail>['elements'][number]

// Continuous, signed angle response. Static separation is the target of
// the lagged section state, not a global switch at a critical airspeed.
function liftCurve(alpha: number, attached: number, separation: number, spoilers: number) {
  return (attached * (1 - separation) + 0.85 * Math.sin(2 * alpha) * separation) * (1 - 0.68 * spoilers)
}

export class Aerodynamics {
  private readonly wing = liftingSurface(false)
  private readonly tail = liftingSurface(true)
  private readonly fin = verticalTail()
  readonly finSections = this.fin.sections
  readonly rudder = this.fin.rudder
  readonly sections = this.wing.sections
  readonly tailSections = this.tail.sections
  readonly panels = [...this.wing.panels, ...this.tail.panels, this.rudder]
  propwash = 0
  readonly wingLoads = { left: 0, right: 0 } // signed strip lift in N
  force = new Vector3()
  moment = new Vector3()
  private flow = new Vector3()
  private point = new Vector3()
  private rotational = new Vector3()
  private load = new Vector3()
  private torque = new Vector3()
  private previousFlow = false
  separated = 0
  stalledArea = 0
  margin = 0
  rudderPower = 0
  swirlYaw = 0
  rollPower = 0

  // Point speed = relative translation + omega cross r. Wind is evaluated
  // at each moving point in world space, so a gust can hit one wing first.
  private at(sim: FlightSim, inv: Quaternion, offset: Vector3, wind: Vector3) {
    const p = this.point.copy(offset).applyQuaternion(sim.orientation).add(sim.position)
    sim.weather.sample(p.x, p.y, p.z, sim.time, sim.wind, wind)
    this.flow.copy(sim.velocity).sub(wind).applyQuaternion(inv)
    return this.flow.add(this.rotational.crossVectors(sim.omega, offset))
  }

  private apply(offset: Vector3) {
    this.force.add(this.load)
    this.moment.add(this.torque.crossVectors(offset, this.load))
  }

  // Swirl is the air's rightward velocity in body axes. Subtract it from
  // the surface's air-relative velocity before projecting out spanwise flow.
  private airflow(sim: FlightSim, inv: Quaternion, section: Airfoil, wash: number, swirl = 0) {
    const v = this.at(sim, inv, section.offset, section.wind)
    v.x -= swirl
    section.propwash = wash * section.washFraction
    const U = -v.z + section.propwash
    const W = -v.dot(section.normal)
    section.speed = Math.sqrt(U * U + W * W)
    return Math.atan2(W, U)
  }

  // Delayed break under a fast pull and slower reattachment. Tail flow
  // separates over a broader angle range than the main wing.
  private separate(
    section: Airfoil,
    incidence: number,
    critical: number,
    dt: number,
    width: number,
    onset = 0,
  ) {
    const da = this.previousFlow ? clamp((incidence - section.alpha) / dt, -2, 2) : 0
    section.alpha = incidence
    section.critical = critical
    const transit = section.chord / Math.max(10, section.speed)
    const lagged = Math.abs(incidence) - critical - Math.sign(incidence) * da * 0.65 * transit
    const equilibrium = ease((lagged + onset) / width) * ease(section.speed / 9)
    const tau = transit * (equilibrium > section.separation ? 1.05 : 2.6)
    section.separation += (equilibrium - section.separation) * -Math.expm1(-dt / tau)
    const sep = section.separation
    section.stalled = section.speed > 6 && (sep > 0.1 || (section.stalled && sep > 0.035))
    return sep
  }

  private applyLift(section: Airfoil, a: number, lift: number, drag: number) {
    // Lift is normal to chord-plane airflow, drag is parallel to it.
    const cos = Math.cos(a),
      sin = Math.sin(a)
    this.load.copy(section.normal).multiplyScalar(lift * cos + drag * sin)
    this.load.z = drag * cos - lift * sin
    this.apply(section.offset)
    section.lift = lift
    section.drag = drag
    // Panels are solved first. Report full-chord strip totals to the wake
    // and instrumentation, without applying any panel force a second time.
    if ('panel' in section && section.panel) {
      section.lift += section.panelShare * section.panel.lift
      section.drag += section.panelShare * section.panel.drag
    }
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
    const wash = (this.propwash = propwashSpeed(forward, density, thrust))
    this.wingLoads.left = this.wingLoads.right = 0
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
    // Shaft momentum points along −Z. The gyroscopic reaction on the
    // airframe is −omega × H. Engine torque already includes spin-up.
    const H = sim.propellerMomentum
    this.moment.set(
      0.028 * thrust + H * sim.omega.y,
      Math.max(0, thrust) * 0.36 * Math.sin(alpha) - H * sim.omega.x,
      sim.driveTorque,
    )
    // One pressure point per rigid panel. Deflection changes camber over
    // the entire chord, but each part carries only its own share of area.
    for (const panel of this.panels) {
      const vertical = panel.kind === 'rudder'
      const angle = vertical ? rudderTravel * s.rudder : panelAngle(panel.kind, panel.side, s)
      panel.deflection = angle * rad
      const travel = panel.radius * Math.sin(panel.deflection)
      if (vertical) panel.offset.x = travel
      else panel.offset.y = panel.hinge.y - travel
      panel.offset.z = panel.hinge.z + panel.radius * Math.cos(panel.deflection)
    }
    let circulation = 0,
      differential = 0
    for (const section of this.wing.elements) {
      const { side, offset, chord } = section
      const moving = 'kind' in section
      const panel = moving ? section : section.panel
      const surfaceArea = moving ? section.area : section.fixedArea
      const a = this.airflow(sim, inv, section, wash)
      const qA = 0.5 * density * section.speed ** 2 * surfaceArea
      const flap = panel?.kind === 'flap' ? panel.deflection / (30 * rad) : 0
      const spoiler = section.spoiler * s.spoilers
      // Normalize differential travel by the mean of the two stops.
      const ail = panel?.kind === 'aileron' ? panel.deflection / (18.5 * rad) : 0
      const incidence = a + section.twist
      const critical = (incidence >= 0 ? 14.65 - 1.35 * flap - 1.6 * ail : 15.2) * rad
      const sep = this.separate(section, incidence, critical, dt, 0.142, 0.012)
      this.stalledArea += section.stalled ? surfaceArea / area : 0
      this.separated += (sep * surfaceArea) / area
      if (section.speed > 8) this.margin = Math.min(this.margin, critical - Math.abs(incidence))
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
      this.applyLift(section, a, cl * qA, cd * qA)
      if (!moving) {
        if (side < 0) this.wingLoads.left += section.lift
        else this.wingLoads.right += section.lift
      }
      const strength = ((cl * surfaceArea) / area) * (1 - 0.28 * relief)
      circulation += strength
      differential += strength * side
      if (panel?.kind === 'aileron') this.rollPower += qA * 0.345 * (1 - sep) * Math.abs(offset.x)
      this.moment.x +=
        qA * chord * ((-0.033 - 0.071 * flap - 0.02 * ail) * (1 - sep) - 0.048 * sep * Math.sin(2 * a))
    }
    // Interpolate between the two wing wakes. Both sides see the mean
    // downwash near the centerline, with a bias toward the nearer wing
    // farther out. Tail separation never feeds the main wing stall flag.
    for (const section of this.tail.elements) {
      const x = section.offset.x
      const moving = 'kind' in section
      const panel = moving ? section : section.panel
      const surfaceArea = moving ? section.area : section.fixedArea
      const a = this.airflow(sim, inv, section, wash)
      const qA = 0.5 * density * section.speed ** 2 * surfaceArea * (1 - 0.32 * this.separated)
      const downwash = 0.056 * (circulation + ((2 * x) / wingspan) * differential)
      const incidence = a + section.twist - downwash
      // Camber changes the lift of the whole airfoil. Only the moving
      // elevator tests its deflected incidence for local separation.
      const elevator = panel ? panel.deflection / (24 * rad) : 0
      const effective = incidence + 0.265 * elevator
      const loss = this.separate(section, moving ? effective : incidence, 0.32, dt, 0.44)
      const cl =
        clamp(tailSlope * effective, -1.3, 1.3) * (1 - loss) +
        (0.8 * Math.sin(2 * a) + 0.34 * elevator * Math.cos(a)) * loss
      const cd = 0.013 + 0.088 * cl * cl + loss * 1.42 * Math.sin(a) ** 2
      this.applyLift(section, a, cl * qA, cd * qA)
    }
    // Clockwise rotation carries air right above the shaft. At 2,250 RPM
    // and 1 m radius, tangential speed is tuned to 10% of local axial wash.
    const swirlRate = 0.1 * wash * clamp(s.rpm / staticRpm)
    this.rudderPower = this.swirlYaw = 0
    for (const section of this.fin.elements) {
      const moving = 'kind' in section
      const surfaceArea = moving ? section.area : section.fixedArea
      section.swirl = swirlRate * (section.offset.y - propellerHeight) * section.washFraction
      const slip = this.airflow(sim, inv, section, wash, section.swirl)
      const qA = 0.5 * density * section.speed ** 2 * surfaceArea * (1 - 0.39 * this.separated)
      const effective = slip + (rudderEffect / finSlope) * s.rudder
      const loss = this.separate(section, moving ? effective : slip, 0.28, dt, 0.65)
      const cy =
        clamp(finSlope * effective, -1.28, 1.28) * (1 - loss) +
        (0.78 * Math.sin(2 * slip) + 0.28 * s.rudder * Math.cos(slip)) * loss
      const cd = 0.014 + 0.09 * cy ** 2 + 1.4 * loss * Math.sin(slip) ** 2
      this.applyLift(section, slip, cy * qA, cd * qA)
      // Estimate the attached yaw moment from swirl alone for rudder trim.
      // The actual force and moment have already been applied above.
      const leverage = qA * section.offset.z * (1 - loss)
      const swirlAngle = Math.atan2(section.swirl, Math.max(0, forward) + section.propwash)
      this.swirlYaw += finSlope * swirlAngle * leverage
      this.rudderPower += rudderEffect * leverage
    }
    this.previousFlow = true
  }
}
