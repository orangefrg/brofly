import { Euler, Quaternion, Vector3 } from 'three'
import { clamp, ease } from './flight.ts'
import { collapseDepth, LandingGear, wheelPoints } from './gear.ts'
import { maxRelief, wheelHeightAt } from './ground-surface.ts'
import { Aerodynamics, propwashSpeed, staticRpm } from './aerodynamics.ts'
import { densityAt, seaLevel, temperatureAt } from './atmosphere.ts'
import type { Axis } from './pilot.ts'
import { Weather } from './weather.ts'
import { Wake } from './wake.ts'
import { Hydrodynamics } from './hydrodynamics.ts'
import { Water } from './water.ts'
import { GroundFilm } from './film.ts'
import { DT } from './timestep.ts'
import { bedAt, groundAt, isWater, runway, obstacleAt, solidAt, WATER } from './terrain.ts'
export { DT, groundAt, runway }

// SI units. The runway points north (-Z), east is +X, up is +Y.
// Positive commands mean pull, roll right, yaw right. No route targets enter the flight model.
export const KT = 1.94384449
export const FT = 3.28084
export const DEG = 180 / Math.PI
const gravity = 9.81
const ratedTorque = 440 // N·m, about 115 kW peak near 2,500 RPM
const shaftInertia = 1.5 // kg m², combined propeller and direct-drive engine
const rpmToRad = Math.PI / 30
const throttleLag = 0.25 // seconds, approximate manifold filling time
const approachAngle = 0.05
const thrustAt = (ratio: number, shaft: number, advance: number) =>
  ratio * (2800 * shaft - 1880 * advance)
// Fractions of full surface travel at the trim stops. Taper toward each
// stop so either extreme of pilot stick/pedal travel always wins.
const trimRange = { pitch: 0.32, roll: 0.2, yaw: 0.22 }
function trimmed(axis: Axis, input: number, trim: number) {
  return input + trimRange[axis] * trim * (1 - Math.abs(input))
}
export const glideHeight = (z: number) => Math.max(0, (z + 165) * 0.0524)
const move = (a: number, b: number, rate: number, dt: number) => a + clamp(b - a, -rate * dt, rate * dt)

export type Outcome =
  | 'Arrived'
  | 'Hard landing'
  | 'Off field'
  | 'Returned'
  | 'Gear failure'
  | 'Belly landing'
  | 'Ditching'
  | 'Crash'
  | 'Outside valley'
type Damage = 'Gear failure' | 'Belly landing'
export type End = { title: Outcome; detail: string }
type Contact = 'wheel' | 'belly' | 'wing' | 'nose'
const probes: [Contact, number, number, number][] = [
  ...wheelPoints.map(([x, y, z]): [Contact, number, number, number] => ['wheel', x, y, z]),
  ['belly', 0, -0.58, 0],
  ['nose', 0, -0.43, -2.84],
  ['wing', -5.36, -0.08, 0.35],
  ['wing', 5.36, -0.08, 0.35],
]

export class FlightSim {
  position = new Vector3()
  velocity = new Vector3()
  wind = new Vector3(0, 0, 1.5)
  orientation = new Quaternion()
  private inverse = new Quaternion()
  private angles = new Euler(0, 0, 0, 'YXZ')
  private turn = new Quaternion()
  private local = new Vector3()
  private force = new Vector3()
  private offset = new Vector3()
  private previous = new Quaternion()
  private oldPoint = new Vector3()

  // Surface commands are separate from their actual, rate-limited positions.
  input = { pitch: 0, roll: 0, yaw: 0, brake: 0, throttle: 0, flaps: 0.5, spoilers: 0, gear: 1 }
  surfaces = {
    elevator: 0,
    aileron: 0,
    rudder: 0,
    steering: 0,
    flaps: 0.5,
    spoilers: 0,
    gear: 1,
    rpm: 740,
  }
  pitch = 0
  bank = 0
  heading = 0
  // Body rates, rad/s. Inertia in kg m² about pitch, yaw and roll.
  omega = new Vector3()
  readonly inertia = new Vector3(1630, 2560, 1160)
  // Y component of the airplane's up vector in world space. Continuous
  // through the vertical and through the ±180° bank-angle wrap.
  get upVertical() {
    const { x, z } = this.orientation
    return 1 - 2 * (x * x + z * z)
  }
  get pitchRate() {
    return this.omega.x
  }
  get yawRate() {
    return -this.omega.y
  }
  get rollRate() {
    return -this.omega.z
  }
  readonly gearState = new LandingGear()
  private readonly totalMoment = new Vector3()
  readonly aero = new Aerodynamics()
  readonly sections = this.aero.sections
  readonly wingLoads = this.aero.wingLoads
  get propwash() {
    // Preview the parked engine without consuming fuel or advancing a tick.
    if (this.time || !this.grounded) return this.aero.propwash
    const forward = this.localWind.z
    const density = this.density
    const shaft = (this.surfaces.rpm / staticRpm) ** 2
    const advance = (Math.max(0, forward) / 56) ** 2
    return propwashSpeed(forward, density, thrustAt(density / seaLevel, shaft, advance))
  }
  readonly weather = new Weather()
  readonly wake = new Wake()
  readonly water = new Water()
  readonly hydro = new Hydrodynamics()
  private waterTicks = 0
  private waterRemainder = 0
  get waterTime() {
    return this.time + this.waterTicks * DT
  }
  get settling() {
    return !!this.end && this.hydro.contacts.length > 0 && this.waterTicks < 2 / DT
  }
  // The terminal report and aircraft stay at the impact tick. Only the
  // disturbed water and the spray clock continue, for at most two seconds.
  advanceWater(elapsed: number) {
    if (!this.settling) return
    this.waterRemainder += elapsed
    while (this.settling && this.waterRemainder + 1e-10 >= DT) {
      this.waterRemainder -= DT
      this.waterTicks++
      this.water.grid.step(DT)
    }
  }
  readonly film = new GroundFilm()
  readonly localWind = new Vector3(0, 0, 1.5)
  assists = true
  spinPractice: boolean
  shear = false
  spinning = false
  private spinDuration = 0
  spinDirection = 0
  verticalTurn = 0
  engineThrottle = 0
  driveTorque = 0
  powerKW = 0
  thrust = 0
  get propellerMomentum() {
    // Magnitude in N·m·s, including when windmilling without combustion.
    return shaftInertia * this.surfaces.rpm * rpmToRad
  }
  alpha = 0
  beta = 0
  readonly trim = { pitch: 0, roll: 0, yaw: 0 }
  private pitchTrim = 0.058
  private autoElevator: number
  private lateralTrim = 0
  private headingDatum = 0

  airspeed = 1.5
  ias = 0
  stall = false
  lastStall = -Infinity
  warning = false
  grounded = true
  airborne = false
  fuel: number
  initialFuel: number
  flow = 0
  time = 0
  impact = 0
  touchdown: { z: number; x: number; speed: number } | null = null
  damage: Damage | null = null
  end: End | null = null
  practice: boolean
  get mass() {
    return 930 + this.fuel
  }
  get temperature() {
    return temperatureAt(this.position.y)
  }
  get density() {
    return densityAt(this.position.y)
  }
  get height() {
    return Math.max(0, this.position.y - groundAt(this.position.x, this.position.z) - 1.35)
  }
  get distance() {
    return Math.hypot(this.position.x, this.position.z)
  }
  get running() {
    return !this.damage && !this.hydro.immersed && this.fuel > 0
  }
  get wheels() {
    return !this.damage && this.surfaces.gear >= 0.999
  }
  get canSkip() {
    return (
      this.airborne &&
      !this.warning &&
      !this.spinning &&
      !this.shear &&
      !this.spinPractice &&
      Math.abs(this.bank) < 0.38 &&
      Math.abs(this.input.pitch) < 0.25 &&
      Math.abs(this.input.roll) < 0.15 &&
      Math.abs(this.input.yaw) < 0.15 &&
      !this.end &&
      ((this.height > 120 && this.position.z > 7700) ||
        (this.height > 54 && this.position.z > 1200 && this.position.z < 6200))
    )
  }
  constructor(practice = false, fuelFraction = 1, spinPractice = false) {
    this.spinPractice = spinPractice
    this.practice = practice
    this.initialFuel = this.fuel = 120 * clamp(fuelFraction)
    if (spinPractice) {
      this.position.set(0, 2250, 13000)
      this.velocity.set(0, 0, -43)
      this.airspeed = 44.5
      this.input.throttle = 0.48
      this.input.gear = this.surfaces.gear = 0
      this.input.flaps = this.surfaces.flaps = 0
      this.surfaces.rpm = 1980
      this.pitch = 0.074
      this.pitchTrim = this.surfaces.elevator = 0.19
      this.orientation.setFromEuler(this.angles.set(this.pitch, 0, 0))
      this.grounded = false
      this.airborne = true
    } else if (practice) {
      this.position.set(0, glideHeight(3000) + 1.35, 3000)
      this.velocity.set(0, -1.67, -32)
      this.airspeed = 33.54
      this.surfaces.flaps = this.input.flaps = 1
      this.input.throttle = 0.43
      this.surfaces.rpm = 1750
      this.pitchTrim = this.surfaces.elevator = -0.061
      this.pitch = 0.013 - approachAngle
      this.orientation.setFromEuler(this.angles.set(this.pitch, 0, 0))
      this.grounded = false
      this.airborne = true
    }
    if (this.grounded) this.parkAt(0, 19980)
    this.autoElevator = this.pitchTrim
    const ratio = this.density / seaLevel
    if (this.airborne) this.ias = this.airspeed * Math.sqrt(ratio) * KT
    this.engineThrottle = this.running ? this.input.throttle : 0
    this.local
      .copy(this.velocity)
      .sub(this.wind)
      .applyQuaternion(this.inverse.copy(this.orientation).invert())
    this.updateEngine(ratio, -this.local.z, 0)
    this.film.reset(this)
    this.water.reset(this)
  }

  // Start over the lower river crossing just as the throttle closes.
  static riverApproach(fuelFraction = 1) {
    const sim = new FlightSim(true, fuelFraction)
    sim.position.set(0, WATER + 1.35 + 6, 1100)
    sim.ias = sim.airspeed * Math.sqrt(sim.density / seaLevel) * KT
    sim.input.throttle = 0
    return sim
  }

  parkAt(x: number, z: number) {
    const { y, pitch, bank } = this.gearState.park(this.mass * gravity, x, z)
    this.position.set(x, y, z)
    this.pitch = pitch
    this.bank = bank
    this.orientation.setFromEuler(this.angles.set(pitch, 0, -bank))
  }

  setTrim(axis: Axis, value: number) {
    if (!Number.isFinite(value)) return
    this.trim[axis] = clamp(value, -1, 1)
  }
  resetTrim() {
    this.trim.pitch = this.trim.roll = this.trim.yaw = 0
  }

  toggleGear() {
    if (this.grounded || this.damage || this.height < 0.6) return false
    this.input.gear = 1 - this.input.gear
    return true
  }

  private updateEngine(ratio: number, forward: number, dt: number) {
    const s = this.surfaces
    const running = this.running
    if (!running) this.engineThrottle = 0
    else
      this.engineThrottle += (this.input.throttle - this.engineThrottle) * -Math.expm1(-dt / throttleLag)
    const throttle = this.engineThrottle
    // Naturally aspirated full-throttle power lapse at fixed RPM. Apply
    // the same fractional loss at part throttle as a game approximation.
    // https://society-of-flight-test-engineers.github.io/quarto-handbook/10-reciprocating-engines.html
    const available = Math.max(0, 1.1324 * ratio - 0.1324)
    const torqueCurve = (0.108 + 0.892 * throttle) * (1 - 0.24 * ease((s.rpm - 2470) / 410))
    this.driveTorque = running ? ratedTorque * torqueCurve * available : 0
    // Fixed-pitch propeller. A negative load lets the airflow turn the
    // shaft after cutoff. Use the same inertia for spin-up and precession.
    const advance = (Math.max(0, forward) / 56) ** 2
    const load = ratedTorque * ratio * ((s.rpm / staticRpm) ** 2 - 0.38 * advance)
    // Quadratic prop drag alone approaches zero RPM asymptotically. Let
    // internal friction stop a parked, unpowered engine in light wind.
    const friction = !running && this.grounded && Math.abs(forward) < 3 ? 6 : 0
    const acceleration = (this.driveTorque - load - friction) / shaftInertia
    s.rpm =
      this.damage || this.hydro.immersed ? 0 : clamp(s.rpm + (dt * acceleration) / rpmToRad, 0, 2950)
    this.thrust = this.hydro.immersed ? 0 : thrustAt(ratio, (s.rpm / staticRpm) ** 2, advance)
    this.powerKW = (this.driveTorque * s.rpm * rpmToRad) / 1000
    // Automatic mixture. Tune idle plus specific consumption (kg/kWh)
    // for ~24 kg/h cruise and richer operation at high throttle.
    const consumption = 0.31 + 0.015 * ease((throttle - 0.75) / 0.25)
    this.flow = running ? 1.5 * ratio + consumption * this.powerKW : 0
    this.fuel = Math.max(0, this.fuel - (this.flow * dt) / 3600)
  }

  // Surface deflection is the pilot's command. Trim is a limited bias,
  // frozen during a pull. Near separation all leveling and coordination
  // disappear. Neither a stall nor a spin flag ever drives the attitude.
  private controls(thrust: number, dt: number) {
    const s = this.surfaces,
      i = this.input
    const trim = this.trim
    const neutralPitch = i.pitch === 0 && trim.pitch === 0
    const manualRoll = i.roll !== 0
    const manualYaw = i.yaw !== 0
    const active = this.assists && !this.damage
    const availability = active
      ? ease((this.aero.margin - 0.008) / 0.085) * (1 - ease(this.aero.separated / 0.08))
      : 0
    const slow = ease((this.ias - 12) / 35)
    const help = availability * slow
    let pitchBias = 0,
      rollBias = 0,
      yawBias = 0
    if (!active) {
      this.headingDatum = this.heading
      this.autoElevator = 0
      this.lateralTrim = 0
    } else {
      const landing = clamp(2 * s.flaps - 1) * s.gear
      const power = this.engineThrottle
      const climb =
        0.103 * ease((power - 0.67) / 0.33) * (1 - 0.32 * s.flaps) * ease((this.ias - 50) / 15)
      // Keep the approach descent reference at approach power with the
      // gear down. Retracting flaps alone should not request a climb.
      const approach = s.gear * ease((0.6 - power) / 0.17)
      const sink =
        0.05 * approach + (0.109 + 0.079 * s.flaps) * ease((0.56 - 0.18 * s.gear - power) / 0.33)
      // With the elevator released, accumulate only the trim needed to
      // follow a shallow power-dependent flight path through the air mass.
      // Fade the correction during round-out so idle cannot command a dive.
      const path = Math.asin(
        clamp((this.velocity.y - this.localWind.y) / Math.max(2, this.airspeed), -1, 1),
      )
      const error = climb - sink - path
      const trimAuthority = 1 - landing * (1 - ease((this.height - 5) / 6))
      const upright = Math.abs(this.bank) < 0.9 && Math.abs(this.pitch) < 1.35
      // An upright trim offset would push the nose toward the ground
      // inverted. Blend it out by knife-edge and leave the axes direct.
      const uprightBlend = ease(this.upVertical / 0.55)
      // Let the change in lift and downwash lead auto-trim as flaps
      // retract. Restore a faster response if the path error grows.
      const retracting = s.flaps > i.flaps
      const assistRate = retracting ? 0.02 + 0.14 * ease((Math.abs(error) - 0.012) / 0.068) : 0.45
      const trimRate = Math.min(0.125, assistRate)
      const correcting = neutralPitch && !this.grounded && upright
      if (correcting && availability > 0.8 && !this.warning)
        this.pitchTrim = clamp(
          this.pitchTrim +
            dt * trimAuthority * clamp(1.55 * error - 0.33 * this.pitchRate, -trimRate, trimRate),
          -0.23,
          0.42,
        )
      if (this.grounded) this.pitchTrim = move(this.pitchTrim, 0.058, 0.15, dt)
      // Rate-limit the assist alone. The stick always gets full authority.
      const target =
        this.pitchTrim +
        (correcting ? clamp(2.4 * error - 0.36 * this.pitchRate, -0.24, 0.24) * help * trimAuthority : 0)
      this.autoElevator = correcting ? move(this.autoElevator, target, assistRate, dt) : target
      pitchBias = this.autoElevator * uprightBlend * (1 - Math.abs(i.pitch))
      // Capture the pilot’s last heading only after roll-out. No waypoint,
      // ground track or wind correction enters this loop.
      if (
        manualRoll ||
        manualYaw ||
        trim.roll ||
        trim.yaw ||
        !upright ||
        availability < 0.8 ||
        Math.abs(this.bank) > 0.09
      ) {
        this.headingDatum = this.heading
        this.lateralTrim = 0
      }
      const levelHelp =
        help *
        uprightBlend *
        (1 - ease((Math.abs(this.bank) - 1.1) / 0.5)) *
        (1 - ease((Math.abs(this.pitch) - 1.05) / 0.3))
      if (!manualRoll && !manualYaw) {
        const torqueTrim = this.driveTorque / Math.max(1800, this.aero.rollPower)
        const bankError =
          clamp(1.5 * Math.sin(this.headingDatum - this.heading), -0.065, 0.065) - this.bank
        if (
          !trim.roll &&
          !trim.yaw &&
          !this.grounded &&
          Math.abs(this.bank) < 0.09 &&
          availability > 0.8
        )
          this.lateralTrim = clamp(
            this.lateralTrim + dt * (0.14 * bankError - 0.18 * this.rollRate),
            -0.045,
            0.045,
          )
        // A pilot-set roll bias replaces leveling, but the engine still
        // gets the same torque compensation around that new neutral.
        const level = trim.roll ? 0 : clamp(bankError * 0.95 - 0.15 * this.rollRate, -0.34, 0.34)
        rollBias = (level + torqueTrim + this.lateralTrim) * levelHelp
      }
      if (!manualYaw && !trim.yaw) {
        const authority = Math.max(900, this.aero.rudderPower)
        if (this.grounded) {
          // Counter the spiraling slipstream on the takeoff roll. Coordinating
          // on sideslip here would also steer the plane into a crosswind.
          yawBias = (this.aero.swirlYaw / authority) * availability
        } else {
          const asymmetry = Math.max(0, thrust) * 0.36 * Math.sin(this.alpha)
          const yawTrim = (this.aero.swirlYaw + asymmetry) / authority
          const coordinated = (gravity * Math.sin(this.bank)) / Math.max(18, this.airspeed)
          yawBias =
            (yawTrim +
              clamp(
                (17 * coordinated) / Math.max(20, this.airspeed) +
                  1.6 * this.beta +
                  0.25 * (coordinated - this.yawRate),
                -0.32,
                0.32,
              )) *
            levelHelp
        }
      }
    }
    s.elevator = move(
      s.elevator,
      clamp(trimmed('pitch', i.pitch, trim.pitch) + pitchBias, -1, 1),
      2.3,
      dt,
    )
    s.aileron = move(s.aileron, clamp(trimmed('roll', i.roll, trim.roll) + rollBias, -1, 1), 3.8, dt)
    s.rudder = move(s.rudder, clamp(trimmed('yaw', i.yaw, trim.yaw) + yawBias, -1, 1), 3.6, dt)
    // The nosewheel follows the pedals. Rudder trim only offsets the surface.
    s.steering = move(s.steering, i.yaw, 3.6, dt)
  }

  private integrateBody(dt: number) {
    const { x, y, z } = this.omega
    const { x: Ix, y: Iy, z: Iz } = this.inertia
    const M = this.totalMoment.addVectors(this.aero.moment, this.gearState.moment)
    // Euler's angular momentum equation in principal body axes.
    this.omega.set(
      x + (dt * (M.x + (Iy - Iz) * y * z)) / Ix,
      y + (dt * (M.y + (Iz - Ix) * z * x)) / Iy,
      z + (dt * (M.z + (Ix - Iy) * x * y)) / Iz,
    )
    this.gearState.hold(this, dt)
    this.previous.copy(this.orientation)
    const speed = this.omega.length()
    if (speed > 1e-10) {
      this.turn.setFromAxisAngle(this.offset.copy(this.omega).multiplyScalar(1 / speed), speed * dt)
      this.orientation.multiply(this.turn).normalize()
    }
    this.angles.setFromQuaternion(this.orientation)
    this.pitch = this.angles.x
    this.heading = -this.angles.y
    this.bank = -this.angles.z
  }

  // Allow a control check while parked, before starting the trip clock.
  actuate(dt: number, parked = false) {
    const s = this.surfaces,
      i = this.input
    s.flaps = move(s.flaps, i.flaps, 0.31, dt)
    s.spoilers = move(s.spoilers, i.spoilers, 1.7, dt)
    if (!this.damage && (!this.grounded || i.gear === 1)) s.gear = move(s.gear, i.gear, 0.32, dt)
    if (parked) {
      s.aileron = move(s.aileron, trimmed('roll', i.roll, this.trim.roll), 4, dt)
      s.elevator = move(s.elevator, trimmed('pitch', i.pitch, this.trim.pitch), 4, dt)
      s.rudder = move(s.rudder, trimmed('yaw', i.yaw, this.trim.yaw), 5, dt)
      s.steering = move(s.steering, i.yaw, 5, dt)
      this.gearState.steer(s.steering, 0)
    }
  }

  // Live and recorded flights always use DT. The half-step is for convergence checks.
  step(dt = DT) {
    if (this.end) return
    // Pick up launch settings made after construction, including recorded
    // winds. The renderer never advances or rebuilds these histories.
    if (this.time === 0) this.water.reset(this)
    this.hydro.startTick()
    // A steep descent can bury several centimetres of the bow in one
    // tick. Resolve that short pressure pulse at up to 1/480 s, retaining
    // the original control, capture and presentation clock.
    const { x, y, z } = this.position
    if (this.velocity.y < -6 && y < WATER + 7 && isWater(x, z)) {
      const endTime = this.time + dt
      const steps = Math.ceil(dt * 480)
      for (let i = 0; i < steps && !this.end; i++) this.integrate(dt / steps, i, steps)
      this.time = endTime
    } else this.integrate(dt)
  }

  private integrate(dt: number, index = 0, steps = 1) {
    this.hydro.begin(this, dt)
    this.time += dt
    this.actuate(dt)
    const v = this.velocity,
      p = this.position
    this.weather.sample(p.x, p.y, p.z, this.time, this.wind, this.localWind)
    this.local.copy(v).sub(this.localWind).applyQuaternion(this.inverse.copy(this.orientation).invert())
    const forward = -this.local.z,
      V = (this.airspeed = this.local.length())
    const density = this.density
    this.ias = V * Math.sqrt(density / seaLevel) * KT
    this.alpha = Math.atan2(-this.local.y, forward)
    this.beta = Math.atan2(this.local.x, Math.hypot(this.local.y, forward))
    this.updateEngine(density / seaLevel, forward, dt)
    this.controls(this.thrust, dt)
    this.aero.evaluate(this, this.inverse, this.local, density, this.thrust, dt)
    this.stall = !this.grounded && this.aero.stalledArea >= 0.13
    if (this.stall) this.lastStall = this.time
    this.warning = !this.grounded && (this.stall || this.aero.margin < 0.043)
    // Measure rotation around the vertical even when Euler heading wraps
    // or passes through the vertical. A fast steep turn alone isn't a spin.
    this.verticalTurn = -this.offset.copy(this.omega).applyQuaternion(this.orientation).y
    const rotating = this.stall && Math.abs(this.verticalTurn) > 0.52 && v.y < -4
    // Require persistent rotation in one direction. Drop the opposite-rudder
    // cue promptly on arrest, even if a few sections are still separated.
    const direction = Math.sign(this.verticalTurn)
    if (this.spinDirection !== direction || this.grounded) this.spinDuration = 0
    this.spinDirection = direction
    this.spinDuration = clamp(this.spinDuration + (rotating ? dt : -3 * dt), 0, 0.7)
    this.spinning = this.spinDuration > 0.36
    this.shear =
      this.weather.mode === 'microburst' &&
      (Math.abs(this.localWind.y - this.wind.y) > 2.8 ||
        Math.hypot(this.localWind.x - this.wind.x, this.localWind.z - this.wind.z) > 3.6)
    const force = this.force.copy(this.aero.force).applyQuaternion(this.orientation)
    force.y -= this.mass * gravity
    this.film.step(this, dt)
    this.gearState.evaluate(this, dt)
    v.addScaledVector(force.add(this.gearState.force), dt / this.mass)
    this.integrateBody(dt)
    p.addScaledVector(v, dt)
    this.wake.step(this)
    this.water.step(this, dt)
    const outcome = this.hydro.resolve(this, dt, index, steps)
    if (this.hydro.immersed) {
      this.surfaces.rpm = 0
      this.engineThrottle = this.driveTorque = this.powerKW = this.flow = this.thrust = 0
    }
    if (outcome) this.end = outcome
    else this.groundContact(dt)
    if (!this.end && (Math.abs(p.x) > 4500 || p.z < -4000 || p.z > 24000))
      this.end = {
        title: 'Outside valley',
        detail: 'You flew beyond this valley. Follow the bearing to Pine Bend on your next flight.',
      }
  }

  private groundContact(dt: number) {
    const p = this.position,
      v = this.velocity
    const height = this.height
    if (height > 2 && !this.damage) {
      if (this.grounded || (this.touchdown && height > 12)) {
        this.touchdown = null
        this.impact = 0
      }
      this.airborne = true
    }
    const wasGrounded = this.grounded
    this.grounded = false
    if (height > 65) return

    let depth = -Infinity,
      hit: Contact = 'belly',
      sink = 0,
      contactX = 0,
      contactZ = 0
    let struck = false
    for (let i = 0; i < probes.length; i++) {
      const [kind, x, y, z] = probes[i]
      if (kind === 'wheel' && !this.wheels) continue
      this.offset.set(x, y, z).applyQuaternion(this.orientation).add(p)
      const { x: px, y: py, z: pz } = this.offset
      if (py < obstacleAt(px, pz)) {
        this.end = {
          title: 'Crash',
          detail: 'Obstacle strike. Climb clear of trees and buildings before turning.',
        }
        return
      }
      // A water surface supplies no ground support. Shallow water
      // can still let a tire or the hull reach the solid bed.
      const base = solidAt(px, pz)
      if (py > base + maxRelief) continue
      const penetration = (kind === 'wheel' ? wheelHeightAt(px, pz, base) : base) - py
      if (penetration < 0) continue
      depth = Math.max(depth, penetration)
      // A second leg can strike hard while the first already carries load.
      if (kind === 'wheel' && wasGrounded && this.gearState.wheels[i].contact) continue
      // Point velocity includes rotation and the local terrain gradient.
      this.oldPoint.set(x, y, z).applyQuaternion(this.previous).add(p).addScaledVector(v, -dt)
      // The thin visual asphalt overlay is not a vertical step in terrain.
      const track = kind === 'wheel' ? wheelHeightAt : bedAt
      const before = this.oldPoint.y - track(this.oldPoint.x, this.oldPoint.z)
      const normalSpeed = Math.max(0, (before + track(px, pz) - py) / dt)
      if (struck && kind === 'wheel' && normalSpeed <= sink) continue
      struck = true
      sink = normalSpeed
      hit = kind
      contactX = px
      contactZ = pz
    }
    if (depth < 0) return
    const side = v.x * Math.cos(this.heading) + v.z * Math.sin(this.heading)
    if (struck && this.airborne && !this.damage) {
      this.impact = Math.max(this.impact, sink)
      this.touchdown ??= { x: contactX, z: contactZ, speed: this.ias }
      if (
        sink >= 7.5 ||
        Math.abs(side) > 12 ||
        hit === 'wing' ||
        hit === 'nose' ||
        Math.abs(this.bank) > 0.38
      ) {
        this.end = {
          title: 'Crash',
          detail:
            hit === 'wing' || Math.abs(this.bank) > 0.38
              ? 'Wing strike. Level the wings before touchdown.'
              : hit === 'nose'
                ? 'Nose strike. Raise the nose gently just before landing.'
                : Math.abs(side) > 12
                  ? 'Too much sideways speed. Align with runway 36.'
                  : 'Severe impact. Reduce your descent rate and flare above the runway.',
        }
        return
      }
    }
    const hardStrike =
      struck &&
      this.airborne &&
      (hit !== 'wheel' || sink >= 4.3 || Math.abs(side) > 6.5 || Math.abs(this.bank) > 0.19)
    // A leg can bottom out several ticks after an otherwise survivable impact.
    const bottomed = this.wheels && depth > collapseDepth
    if (!this.damage && (hardStrike || bottomed)) {
      this.damage = bottomed || hit === 'wheel' ? 'Gear failure' : 'Belly landing'
      this.input.throttle = 0
      this.surfaces.gear = this.input.gear = 0
      for (const wheel of this.gearState.wheels) wheel.unload()
      if (this.damage === 'Gear failure') return
    }
    this.grounded = true
    const paved = runway(p.x, p.z)
    if (!this.wheels && hit !== 'wheel') {
      const support = clamp(920 * depth - 47 * v.y, 0, 120)
      v.y += support * dt
      const scale = Math.max(0, 1 - (4.3 * dt) / Math.max(0.001, Math.hypot(v.x, v.z)))
      v.x *= scale
      v.z *= scale
      this.omega.set(-this.pitch * 8, 0, this.bank * 8)
      if (depth > 0.13) {
        p.y += depth - 0.13
        v.y = Math.max(v.y, -0.8)
      }
    }
    const magnitude = Math.hypot(v.x, v.z)
    if (this.airborne && magnitude < 0.7 && Math.abs(v.y) < 0.3) {
      v.set(0, 0, 0)
      this.gearState.stop()
      if (this.hydro.contacts.length)
        this.end = { title: 'Ditching', detail: 'The aircraft came to rest in shallow water.' }
      else if (this.damage)
        this.end = {
          title: this.damage,
          detail:
            this.damage === 'Belly landing'
              ? 'The gear was up or still moving at contact. Wait for DOWN before landing.'
              : this.touchdown && !runway(this.touchdown.x, this.touchdown.z)
                ? 'The gear collapsed. On rough ground, flare close to stall speed and settle gently on the main wheels.'
                : 'The landing gear collapsed. Aim for a softer, wings-level touchdown.',
        }
      else if (
        paved === 'Pine Bend' &&
        this.touchdown &&
        runway(this.touchdown.x, this.touchdown.z) === 'Pine Bend'
      )
        this.end =
          this.impact >= 2.5
            ? {
                title: 'Hard landing',
                detail: 'You stopped safely at Pine Bend. A gentler flare will soften the next landing.',
              }
            : { title: 'Arrived', detail: 'Wheels down and stopped on runway 36 at Pine Bend.' }
      else
        this.end =
          paved === 'Mill Field'
            ? { title: 'Returned', detail: 'You stopped back at Mill Field.' }
            : {
                title: 'Off field',
                detail:
                  'You stopped safely. Touch down and stop on the pavement at Pine Bend to finish the route.',
              }
    }
  }
}

// Accumulate wall time in seconds. Time compression changes the number of
// physics steps per frame, never the size of a step or its contact checks.
export class FlightClock {
  private remainder = 0
  fast = false
  advance(
    elapsed: number,
    sim: FlightSim,
    readControls: (dt: number) => void,
    onStep?: (sim: FlightSim) => void,
  ) {
    this.remainder += elapsed
    while (!sim.end) {
      if (this.fast && !sim.canSkip) this.fast = false
      const cost = this.fast ? DT / 4 : DT
      if (this.remainder + 1e-10 < cost) break
      this.remainder -= cost
      readControls(DT)
      sim.step()
      onStep?.(sim)
    }
  }
}
