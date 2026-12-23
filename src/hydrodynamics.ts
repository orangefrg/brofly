import { Quaternion, Vector3 } from 'three'
import { stations } from './airframe-points.ts'
import { clamp } from './flight.ts'
import { gearHinges, wheelPoints, wheelRadius } from './gear.ts'
import type { End, FlightSim } from './simulation.ts'
import { WATER } from './terrain.ts'
import { waterSample } from './water.ts'

type Part = 'wheel' | 'nose' | 'belly' | 'wing' | 'tail'
const density = 1000 // fresh water, kg/m³
const gravity = 9.81

// Approximate the free surface by its tangent plane through each section.
// In unit-sphere coordinates the wet region is a spherical cap. For cap
// height h in [0,2], V/Vfull = h²(3-h)/4 and the first moment along the
// normal gives a centroid offset of -3(2-h)²/(4(3-h)) from the centre.
function probe() {
  return {
    water: waterSample(),
    center: new Vector3(),
    local: new Vector3(),
    axis: new Vector3(),
    radius: 0,
    depth: 0,
    wet: false,
  }
}
type Probe = ReturnType<typeof probe>

function section(
  part: Part,
  x: number,
  y: number,
  z: number,
  a: number,
  b: number,
  c: number,
  wheel = -1,
) {
  return {
    part,
    wheel,
    origin: new Vector3(x, y, z),
    radii: new Vector3(a, b, c),
    volume: (4 * Math.PI * a * b * c) / 3,
    start: probe(),
    finish: probe(),
    // Only the sections that are wet this tick are exposed to the renderer.
    point: new Vector3(),
    velocity: new Vector3(),
    impulse: new Vector3(),
    sink: 0,
    entry: 0,
    reaction: new Vector3(),
  }
}
type Section = ReturnType<typeof section>

function airframe() {
  const parts = wheelPoints.map(([x, y, z], i) => {
    const r = wheelRadius(i === 2)
    return section('wheel', x, y + r, z, i === 2 ? 0.057 : 0.073, r, r, i)
  })
  // Give each station interval the volume of an elliptical cylinder at
  // its midpoint. A longitudinal radius of 3/4 the interval preserves it.
  for (let i = 1; i < stations.length; i++) {
    const [z, a, top, bottom] = stations[i]
    const [prev, width, crown, keel] = stations[i - 1]
    const mid = (z + prev) / 2
    parts.push(
      section(
        mid < -1.6 ? 'nose' : mid > 2.4 ? 'tail' : 'belly',
        0,
        (top + crown + bottom + keel) / 4,
        mid,
        (a + width) / 2,
        (top + crown - bottom - keel) / 4,
        0.75 * (z - prev),
      ),
    )
  }
  // The exposed low wing rises toward the tips. Use four sealed panels
  // per side and a smaller pair for the horizontal stabilizer.
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const x = 0.68 + (i + 0.5) * 1.2
      const u = (x - 0.41) / 5.09
      const chord = 2.06 - 0.99 * u
      parts.push(section('wing', side * x, -0.28 + 0.48 * u, -0.15, 0.8, 0.065 * chord, chord / 2))
    }
    parts.push(section('tail', side, 0.21, 3.95, 1.1, 0.057, 0.55))
  }
  return parts
}

export class Hydrodynamics {
  private readonly sections = airframe()
  readonly contacts: Section[] = []
  readonly impulse = new Vector3() // accumulated aircraft impulse in world N·s
  readonly force = new Vector3() // mean over this step, world N
  readonly moment = new Vector3() // mean over this step, body N·m
  readonly drag = new Vector3()
  volume = 0
  immersed = false
  private near = false
  private wetTime = 0
  private readonly inverse = new Quaternion()
  private readonly arm = new Vector3()
  private readonly normal = new Vector3()
  private readonly scratch = new Vector3()
  private readonly local = new Vector3()
  private readonly load = new Vector3()
  private readonly active: Section[] = []
  private readonly subForce = new Vector3()
  private readonly subMoment = new Vector3()

  private sample(sim: FlightSim, s: Section, p: Probe) {
    const { wheel, radii } = s
    const local = p.local.copy(s.origin)
    let sin = 0,
      cos = 1
    if (wheel >= 0) {
      if (sim.surfaces.gear <= 0.001) return false
      const { pivotX, top, fold } = gearHinges[wheel]
      const angle = (1 - sim.surfaces.gear) * fold
      sin = Math.sin(angle)
      cos = Math.cos(angle)
      const dx = local.x - pivotX,
        dy = local.y - top + sim.gearState.wheels[wheel].compression
      if (wheel === 2) {
        local.z += sin * dy
        local.y = top + cos * dy
        sin = 0
        cos = 1 // round tire in the YZ plane
      } else {
        local.x = pivotX + cos * dx - sin * dy
        local.y = top + sin * dx + cos * dy
      }
    }
    const c = p.center.copy(local).applyQuaternion(sim.orientation).add(sim.position)
    if (c.y > WATER + 0.7 + Math.max(radii.x, radii.y, radii.z)) return false
    const water = sim.water.sample(c.x, c.z, sim.time, p.water)
    if (!water) return false
    const n = this.normal.copy(water.normal).applyQuaternion(this.inverse)
    // Transform the plane into the folded wheel frame, then map its
    // support point back into body coordinates.
    const x = cos * n.x + sin * n.y,
      y = cos * n.y - sin * n.x
    const a = radii.x ** 2 * x,
      b = radii.y ** 2 * y,
      d = radii.z ** 2 * n.z
    p.radius = Math.sqrt(a * x + b * y + d * n.z)
    p.axis.set(cos * a - sin * b, sin * a + cos * b, d).divideScalar(p.radius)
    p.depth = (water.height - c.y) * water.normal.y + p.radius
    return true
  }

  startTick() {
    for (const s of this.contacts) s.impulse.set(0, 0, 0)
    this.contacts.length = 0
    this.force.set(0, 0, 0)
    this.moment.set(0, 0, 0)
    this.drag.set(0, 0, 0)
    this.volume = 0
  }

  // Bracket the free-flight predictor, including the old and new gear
  // travel, wave phase, local current and the previous reaction wake.
  begin(sim: FlightSim, dt: number) {
    const tilt = Math.sqrt(Math.max(0, 1 - sim.upVertical ** 2))
    this.near =
      sim.position.y - WATER < 2.3 + 6 * (tilt + dt * sim.omega.length()) + dt * Math.abs(sim.velocity.y)
    if (!this.near) {
      this.wetTime = 0
      return
    }
    this.inverse.copy(sim.orientation).invert()
    for (const s of this.sections) s.start.wet = this.sample(sim, s, s.start)
  }

  resolve(sim: FlightSim, dt: number, index = 0, steps = 1): End | null {
    if (!this.near) return null
    this.active.length = 0
    this.subForce.set(0, 0, 0)
    this.subMoment.set(0, 0, 0)
    this.inverse.copy(sim.orientation).invert()
    let crash = ''
    let hull = false
    let speed = 0
    for (const s of this.sections) {
      const a = s.start,
        b = s.finish
      b.wet = this.sample(sim, s, b)
      if (!(a.wet && a.depth > 0) && !(b.wet && b.depth > 0)) continue
      const first = a.wet ? a : b
      const last = b.wet ? b : a
      const d0 = first.depth,
        d1 = last.depth
      // Interpolate the zero crossing and integrate at the midpoint of
      // just the wet interval, also on the tick the part leaves the water.
      const enter = d0 < 0 ? d0 / (d0 - d1) : 0
      const exit = d1 < 0 ? d0 / (d0 - d1) : 1
      const fraction = exit - enter
      const t = (enter + exit) / 2
      const depth = d0 + t * (d1 - d0)
      const r = first.radius + t * (last.radius - first.radius)
      const h = clamp(depth / r, 0, 2)
      const submerged = (h * h * (3 - h)) / 4
      const displaced = submerged * s.volume
      this.volume += (fraction * displaced) / steps
      const arm = this.arm.copy(first.local).lerp(last.local, t)
      arm.addScaledVector(
        this.scratch.copy(first.axis).lerp(last.axis, t),
        (-0.75 * (2 - h) ** 2) / (3 - h),
      )
      const n = this.normal.copy(first.water.normal).lerp(last.water.normal, t).normalize()
      const flow = this.scratch.copy(first.water.velocity).lerp(last.water.velocity, t)
      const v = s.velocity.crossVectors(sim.omega, arm)
      if (s.wheel >= 0) v.addScaledVector(this.local.subVectors(last.local, first.local), 1 / dt)
      v.applyQuaternion(sim.orientation).add(sim.velocity).sub(flow)
      s.point.copy(first.center).lerp(last.center, t)
      s.point.y = first.water.height + t * (last.water.height - first.water.height)
      const vn = v.dot(n)
      s.sink = Math.max(0, -vn)
      const horizontal = Math.hypot(v.x, v.z)
      speed = Math.max(speed, v.length())
      const tire = s.part === 'wheel'
      const foil = s.part === 'wing' || s.part === 'tail'
      if (!tire) hull = true

      // Pressure drag uses projected areas normal to each body axis.
      // Fuselage slices share the frontal area along the length. The
      // broadside projection remains exposed along the whole hull.
      const u = this.local.copy(v).applyQuaternion(this.inverse)
      const { x, y, z } = s.radii
      const cd = tire ? 0.84 : foil ? 0.28 : (0.8 * z) / 5.6
      const drag = this.scratch
        .set(
          -0.75 * y * z * u.x * Math.abs(u.x),
          -0.9 * x * z * u.y * Math.abs(u.y),
          -cd * x * y * u.z * Math.abs(u.z),
        )
        .multiplyScalar((0.5 * density * Math.PI * h) / 2)
        .applyQuaternion(sim.orientation)
      this.drag.addScaledVector(drag, fraction / steps)
      // Pressure on the growing waterplane supplies the entry pulse.
      // Ventilated planing support vanishes on full immersion and unloads
      // on exit. Coefficients here are gameplay approximations.
      const area = ((0.75 * s.volume) / r) * h * (2 - h)
      const q = 0.5 * density * area
      const planing =
        q *
        (tire ? 0.27 : foil ? 0.075 : s.part === 'nose' ? 0.13 : 0.028) *
        Math.max(0, v.lengthSq() - vn * vn) *
        clamp(1 - vn / 1.5)
      const entry = q * 2.1 * s.sink ** 2
      const load = this.load.copy(drag).addScaledVector(n, planing + entry)
      load.y += density * gravity * displaced
      load.multiplyScalar(fraction)
      this.subForce.add(load)
      s.reaction.copy(load).multiplyScalar(-dt)
      this.impulse.sub(s.reaction)
      this.subMoment.add(this.scratch.crossVectors(arm, load.applyQuaternion(this.inverse)))
      this.active.push(s)
      // Present one contact per section to the recorder and renderer,
      // even if the entry was integrated over several substeps.
      if (!s.impulse.lengthSq()) {
        s.entry = (index + enter) / steps
        this.contacts.push(s)
      }
      s.impulse.sub(s.reaction)

      if (s.part === 'nose' && depth > 0.22) this.immersed = true
      if (s.part === 'wing' && Math.abs(sim.bank) > 0.3 && horizontal > 12 && depth > 0.025)
        crash = 'A low wing caught the water.'
      else if (
        !crash &&
        ((s.sink > 7.5 && depth > 0.035) ||
          horizontal > 54 ||
          sim.upVertical < 0.5 ||
          (s.part === 'nose' && sim.pitch < -0.42 && horizontal > 14))
      )
        crash = 'Severe water impact.'
    }
    // Deposit only after sampling every section. A wheel cannot see the
    // other wheel's reaction until the next physics tick.
    for (const s of this.active) sim.water.grid.deposit(s.point.x, s.point.z, s.reaction)
    this.wetTime = hull ? this.wetTime + dt : 0
    if (!this.active.length) return null
    this.force.addScaledVector(this.subForce, 1 / steps)
    this.moment.addScaledVector(this.subMoment, 1 / steps)
    // Impulse correction to the free-flight predictor. The pose used
    // to measure entry stays fixed until the following integration.
    sim.velocity.addScaledVector(this.subForce, dt / sim.mass)
    sim.omega.addScaledVector(this.scratch.copy(this.subMoment).divide(sim.inertia), dt)
    if (crash) return { title: 'Crash', detail: crash }
    if ((this.wetTime > 0.15 && speed < 3) || this.wetTime > 15) {
      return {
        title: 'Ditching',
        detail: 'The aircraft settled in the water. The flight ended off runway.',
      }
    }
    return null
  }
}
