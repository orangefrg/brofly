import { Quaternion, Vector3 } from 'three'
import { clamp, ease } from './flight.ts'
import type { FlightSim } from './simulation.ts'
import { groundAt, runway, terrainAt } from './terrain.ts'
import { planingDepthMm, type Weather } from './weather.ts'

// Body coordinates at full extension. Order is left main, right main, nose.
export const wheelPoints = [
  [-1.55, -1.35, 0.4],
  [1.55, -1.35, 0.4],
  [0, -1.35, -2],
] as const
export const travel = 0.16
export const wheelRadius = (nose: boolean) => (nose ? 0.195 : 0.252)
// Allow 15 mm of tire compliance at the stop, then fail the leg.
export const collapseDepth = travel + 0.015
const mainSpring = 102000 // N/m
const maxBrake = 1650 // equivalent force at the tread of one main tire, N
const slow = (speed: number, delta: number) => speed - clamp(speed, -delta, delta)

class Wheel {
  readonly point = new Vector3()
  readonly nose: boolean
  readonly radius: number
  // Rotating inertia divided by radius squared, in kg.
  readonly rimMass: number
  private readonly pressureRoot: number
  private friction = 0.76
  aquaplaning = 0 // fraction of normal load carried by the water
  compression = 0
  peakCompression = 0
  load = 0
  steering = 0
  angle = 0
  omega = 0
  slip = 0
  skid = 0
  longitudinal = 0
  lateral = 0
  paved = false
  contact = false

  constructor(nose: boolean) {
    this.nose = nose
    this.radius = wheelRadius(nose)
    this.rimMass = nose ? 3.6 : 6
    this.pressureRoot = Math.sqrt(nose ? 36 : 30) // tire pressure in psi
  }

  get gripLimit() {
    return this.load * this.friction * (1 - this.aquaplaning)
  }

  unload() {
    this.compression = this.load = this.skid = this.slip = this.aquaplaning = 0
    this.longitudinal = this.lateral = 0
    this.contact = this.paved = false
  }

  coast(brake: number, dt: number) {
    this.unload()
    // Bearings and the main wheel brakes can slow a tire after liftoff.
    const drag = (this.nose ? 0 : brake * maxBrake) / (this.rimMass * this.radius)
    this.omega = slow(this.omega, (drag + 3.5) * dt)
    this.angle += this.omega * dt
  }

  // https://ntrs.nasa.gov/api/citations/19830019708/downloads/19830019708.pdf#page=9
  // An already rolling tire planes at a higher ground
  // speed than a stationary tire spins up. Interpolate with actual wheel
  // spin so a locked tire on landing recovers later than a rolling one.
  private surface(weather: Weather, speed: number, rim: number) {
    this.aquaplaning = 0
    const wet = Math.sqrt(weather.rain)
    if (!this.paved) {
      this.friction = 0.48 - 0.23 * wet
      return
    }
    this.friction = 0.76 - wet * (0.26 + 0.29 * ease(speed / 27))
    if (weather.waterMm <= planingDepthMm || !this.load) return
    const rolling = clamp(Math.abs(rim) / Math.max(speed, 1.5))
    const critical = (7.7 + 1.3 * rolling) * this.pressureRoot * (1852 / 3600)
    const water = ease((weather.waterMm - planingDepthMm) / 1.1)
    this.aquaplaning = water * ease((speed / critical - 0.9) / 0.1)
  }

  // Rim speed is positive when rolling forward. Implicitly solve the linear
  // tire stiffness with brake torque first. This prevents low-speed chatter
  // when a light wheel would otherwise overshoot the road speed in one tick.
  tire(along: number, side: number, brake: number, dt: number, weather: Weather) {
    const rim = this.omega * this.radius
    this.surface(weather, Math.hypot(along, side), rim)
    const scale = Math.max(1.5, Math.abs(along), Math.abs(rim))
    const limit = this.gripLimit
    const brakeForce = this.nose ? 0 : maxBrake * brake
    const resistance = this.load * (this.paved ? 0.018 : 0.08)
    const rate = this.rimMass / dt
    const stiffness = Math.min(16000, limit / (0.15 * scale))
    const rolling = slow(rate * rim + stiffness * along, brakeForce + resistance) / (rate + stiffness)

    // A single friction circle for braking and cornering. Force peaks at
    // about 15% slip and falls toward sliding friction as the wheel locks.
    const slipSpeed = along - rolling
    // Rolling tires resist lateral motion even near walking pace. The
    // steering linkage has more give at speed. Once the wheel starts
    // sliding, the resultant force turns to oppose the actual slip vector.
    const cornering = this.nose ? 15000 / (1 + (scale / 11) ** 6) : 15000
    const lock = ease((Math.abs(slipSpeed) / scale - 0.09) / 0.28)
    let sideK = Math.max(stiffness * 0.5, cornering * (1 - this.aquaplaning))
    if (this.nose) {
      // Under braking, let the sprung nosewheel caster into the path of
      // travel. A rigid nosewheel acts like a pivot with both mains locked.
      const caster = ease((scale - 1.5) / 4) * ease(brake / 0.5)
      sideK += caster * (Math.min(sideK, limit / scale) - sideK)
    }
    const lateral = -side * (sideK + (stiffness - sideK) * lock)
    const longitudinal = -slipSpeed * stiffness
    const slip = Math.hypot(slipSpeed, side) / scale
    const grip = limit * (1 - 0.21 * ease((slip - 0.15) / 0.65))
    const gain = Math.min(1, grip / Math.max(0.0001, Math.hypot(lateral, longitudinal)))
    this.lateral = lateral * gain
    this.longitudinal = longitudinal * gain
    const next = slow(rim * rate - this.longitudinal, brakeForce + resistance) / rate
    this.omega = next / this.radius
    this.angle += this.omega * dt
    this.slip = (along - next) / scale
    const scrub = Math.abs(along - next)
    const braking = ease((Math.abs(this.slip) - 0.15) / 0.28) * ease((scrub - 0.55) / 1.8)
    const sideways = (1 - gain) * ease((Math.abs(side) - 0.55) / 2.5)
    this.skid = Math.max(braking, sideways) * ease(this.load / 600) * (1 - this.aquaplaning)
  }
}

export class LandingGear {
  readonly wheels = [new Wheel(false), new Wheel(false), new Wheel(true)]
  readonly force = new Vector3() // world
  readonly moment = new Vector3() // body
  private readonly inverse = new Quaternion()
  private readonly normal = new Vector3()
  private readonly forward = new Vector3()
  private readonly right = new Vector3()
  private readonly arm = new Vector3()
  private readonly speed = new Vector3()
  private readonly reaction = new Vector3()
  private readonly torque = new Vector3()
  private skidTime = 0
  skid = 0
  skidDistance = 0
  aquaplaneDistance = 0
  rolloutDistance = 0
  get aquaplaning() {
    return this.wheels.some((w) => w.load > 100 && w.aquaplaning > 0.2)
  }
  get skidding() {
    return this.skidTime > 0.14
  }

  // The CG is 1/6 of the wheelbase ahead of the mains. Equal static sag
  // keeps the airframe level, including on the very first rendered frame.
  park(weight: number) {
    const sag = weight / (2.4 * mainSpring)
    for (const w of this.wheels) {
      w.compression = w.peakCompression = sag
      w.load = mainSpring * sag * (w.nose ? 0.4 : 1)
      w.contact = w.paved = true
    }
    return sag
  }

  steer(command: number, speed: number) {
    this.wheels[2].steering = (0.39 * command) / (1 + speed * 0.077)
  }

  stop() {
    this.skidTime = this.skid = 0
    for (const w of this.wheels) w.omega = w.skid = w.slip = w.aquaplaning = 0
  }

  evaluate(sim: FlightSim, dt: number) {
    const { position, velocity, orientation, input, surfaces } = sim
    const speed = Math.hypot(velocity.x, velocity.z)
    this.steer(surfaces.steering, speed)
    this.force.set(0, 0, 0)
    this.moment.set(0, 0, 0)
    this.skid = 0
    const near = sim.wheels && sim.height < 6
    if (near) this.inverse.copy(orientation).invert()
    for (let i = 0; i < 3; i++) {
      const w = this.wheels[i]
      if (!near) {
        w.coast(input.brake, dt)
        continue
      }
      const [x, y, z] = wheelPoints[i]
      const arm = this.arm.set(x, y, z)
      const point = w.point.copy(arm).applyQuaternion(orientation).add(position)
      const depth = groundAt(point.x, point.z) - point.y
      if (depth < 0) {
        w.coast(input.brake, dt)
        continue
      }
      w.contact = true
      w.paved = !!runway(point.x, point.z)
      const n = this.normal.set(0, 1, 0)
      if (!w.paved) {
        // Sample terrain only. The thin runway overlay is not a slope.
        n.x = terrainAt(point.x - 0.5, point.z) - terrainAt(point.x + 0.5, point.z)
        n.z = terrainAt(point.x, point.z - 0.5) - terrainAt(point.x, point.z + 0.5)
        n.normalize()
      }
      const axis = this.reaction.set(0, 1, 0).applyQuaternion(orientation)
      const stroke = (w.compression = Math.min(travel, (depth * n.y) / Math.max(0.5, axis.dot(n))))
      w.peakCompression = Math.max(stroke, w.peakCompression)
      arm.y += stroke
      point.addScaledVector(axis, stroke)
      const v = this.speed.crossVectors(sim.omega, arm).applyQuaternion(orientation).add(velocity)
      // Progressive spring and end stop, with stronger rebound damping.
      // Unloading must never pull the airplane toward the runway.
      const closing = -v.dot(n)
      const spring =
        mainSpring * stroke +
        3600000 * Math.max(0, stroke - 0.065) ** 2 +
        1500000 * Math.max(0, depth - travel)
      const damping = closing * (closing > 0 ? 7600 : 9900)
      w.load = Math.max(0, spring + damping) * (w.nose ? 0.4 : 1)
      const heading = sim.heading + w.steering
      const forward = this.forward.set(Math.sin(heading), 0, -Math.cos(heading))
      const right = this.right.crossVectors(forward, n).normalize()
      forward.crossVectors(n, right)
      const along = v.dot(forward),
        side = v.dot(right)
      w.tire(along, side, input.brake, dt, sim.weather)
      this.skid = Math.max(this.skid, w.skid)
      const force = this.reaction
        .copy(n)
        .multiplyScalar(w.load)
        .addScaledVector(forward, w.longitudinal)
        .addScaledVector(right, w.lateral)
      if (w.paved && sim.weather.rain > 0) {
        // Water displacement acts against travel even with zero tire
        // contact. Use immersed frontal area and limit it on light wheels.
        const width = w.nose ? 0.114 : 0.146
        const drag =
          0.5 * sim.weather.waterMm * width * Math.hypot(along, side) * 0.4 * ease(w.load / 700)
        force.addScaledVector(forward, -along * drag).addScaledVector(right, -side * drag)
      }
      this.force.add(force)
      // Rotate just the force into the body frame for the moment arm.
      force.applyQuaternion(this.inverse)
      this.moment.add(this.torque.crossVectors(arm, force))
    }
    this.skidTime = this.skid > 0.15 ? this.skidTime + dt : 0
    if (this.skidding) this.skidDistance += speed * dt
    if (this.aquaplaning) this.aquaplaneDistance += speed * dt
    if (sim.touchdown) this.rolloutDistance += speed * dt
    else this.rolloutDistance = 0
  }

  // Resolve static friction before integrating pose. A parked aircraft
  // cannot creep or turn in place simply because the throttle is open.
  hold(sim: FlightSim, dt: number) {
    const { velocity: v, input, omega } = sim
    if (!input.brake || Math.hypot(v.x, v.z) > 0.12 || Math.abs(omega.y) > 0.06) return
    const [l, r] = this.wheels
    const capacity =
      Math.min(maxBrake * input.brake, l.gripLimit) + Math.min(maxBrake * input.brake, r.gripLimit)
    if (capacity > 0 && Math.hypot(v.x, v.z) * sim.mass < capacity * dt) {
      v.x = v.z = omega.y = 0
    }
  }
}
