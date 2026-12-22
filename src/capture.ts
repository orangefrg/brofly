import { Euler, Vector3 } from 'three'
import { seaLevel } from './atmosphere.ts'
import { wheelPoints } from './gear.ts'
import { DT, FlightSim, KT } from './simulation.ts'
import { groundAt, isWater, WATER } from './terrain.ts'

export const crosswinds = ['east-0', 'east-50', 'east-100', 'west-0', 'west-50', 'west-100'] as const
export const captureNames = ['departure', 'approach', 'stall', 'skim', 'verge', ...crosswinds] as const
export type CaptureName = (typeof captureNames)[number]
export const captureTimes: Record<CaptureName, number> = {
  departure: 2,
  approach: 101,
  stall: 7,
  skim: 586 * DT, // Last airborne tick before the right main reaches the river.
  verge: 4,
  'east-0': 102,
  'east-50': 102,
  'east-100': 102,
  'west-0': 102,
  'west-50': 102,
  'west-100': 102,
}

// Hold each control until its next recorded change. Tick n means n completed
// physics steps, so a change at 120 affects the step from 1 s to 1 s + DT.
type Change = { tick: number; input: Partial<FlightSim['input']> }
type Recording = { duration: number; rain: number; schedule: Change[]; crosswind?: number }

// Fly the same final in every rain setting. Start crabbed into the wind,
// straighten with rudder in the flare, and hold a little pedal on rollout.
function landing(rain: number, crosswind = 0): Recording {
  const schedule: Change[] = [
    { tick: 0, input: { throttle: 0.43 } },
    { tick: 11830, input: { throttle: 0 } },
    { tick: 12017, input: { pitch: 0.14 } },
    { tick: 12090, input: { pitch: 0 } },
    { tick: 12120, input: { spoilers: 1 } },
    { tick: 12930, input: { brake: 1 } },
  ]
  if (crosswind) {
    const sign = Math.sign(crosswind)
    schedule.push(
      { tick: 12018, input: { yaw: sign * 0.5 } },
      { tick: 12095, input: { yaw: sign * 0.25 } },
      { tick: 12860, input: { yaw: 0 } },
    )
    schedule.sort((a, b) => a.tick - b.tick)
  }
  return { duration: 120, rain, crosswind, schedule }
}
const recordings: Record<CaptureName, Recording> = {
  departure: {
    duration: 8,
    rain: 0,
    schedule: [{ tick: 0, input: { brake: 1 } }],
  },
  approach: landing(1),
  'east-0': landing(0, -3),
  'east-50': landing(0.5, -3),
  'east-100': landing(1, -3),
  'west-0': landing(0, 3),
  'west-50': landing(0.5, 3),
  'west-100': landing(1, 3),
  verge: {
    duration: 8,
    rain: 0,
    schedule: [
      { tick: 0, input: { brake: 1 } },
      { tick: 180, input: { throttle: 0.8 } },
      { tick: 600, input: { throttle: 0 } },
    ],
  },
  stall: {
    duration: 12,
    rain: 0,
    schedule: [
      { tick: 0, input: { throttle: 0 } },
      { tick: 120, input: { pitch: 0.55 } },
      { tick: 780, input: { pitch: 0 } },
      { tick: 840, input: { throttle: 0.65 } },
    ],
  },
  skim: {
    duration: 5,
    rain: 0,
    schedule: [
      { tick: 0, input: { throttle: 0.43 } },
      { tick: 184, input: { throttle: 0 } },
      { tick: 480, input: { pitch: 0.192, roll: 0.05 } },
    ],
  },
}

export function createCapture(name: CaptureName) {
  const { duration, rain, schedule, crosswind } = recordings[name]
  function spawn() {
    const sim = new FlightSim(crosswind !== undefined || name === 'skim', 1, name === 'stall')
    if (crosswind) {
      sim.wind.x = crosswind
      sim.heading = -Math.atan(crosswind / 32.95)
      sim.orientation.setFromEuler(new Euler(sim.pitch, -sim.heading, 0, 'YXZ'))
      sim.localWind.copy(sim.wind)
      sim.airspeed = sim.velocity.distanceTo(sim.wind)
      sim.ias = sim.airspeed * Math.sqrt(sim.density / seaLevel) * KT
    }
    if (name === 'verge') {
      const p = sim.position
      p.y -= groundAt(p.x, p.z)
      p.set(-24, p.y + groundAt(-24, -32), -32)
      for (const wheel of sim.gearState.wheels) wheel.paved = false
    }
    if (name === 'skim') {
      // Start six metres above the lower crossing in the approach configuration.
      sim.position.set(0, WATER + 1.35 + 6, 1100)
      sim.ias = sim.airspeed * Math.sqrt(sim.density / seaLevel) * KT
    }
    sim.weather.rain = rain
    Object.assign(sim.input, schedule[0].input)
    return sim
  }

  let sim = spawn()
  let tick = 0
  let next = 1
  const conditions = {
    stepSeconds: DT,
    layoutSeed: 1089, // terrain.ts buildLayout
    aircraft: 'N62PB',
    fuelKg: sim.initialFuel,
    assists: sim.assists,
    position: sim.position.toArray(),
    velocity: sim.velocity.toArray(),
    orientation: sim.orientation.toArray(),
    input: { ...sim.input },
    weather: sim.weather.mode,
    rain,
    gusts: sim.weather.gusts,
    turbulence: sim.weather.turbulence,
    baseWind: sim.wind.toArray(),
  }

  function advanceTo(t: number, onStep?: (sim: FlightSim) => void) {
    // Absolute time avoids accumulating display cadence and seek rounding errors.
    const target = Math.floor(Math.max(0, Math.min(duration, t)) / DT + 1e-8)
    if (target < tick) {
      sim = spawn()
      tick = 0
      next = 1
    }
    while (tick < target && !sim.end) {
      if (schedule[next]?.tick === tick) Object.assign(sim.input, schedule[next++].input)
      sim.step()
      tick++
      onStep?.(sim)
    }
  }

  function snapshot() {
    const { x, y, z } = sim.position
    const { wind, ...environment } = sim.weather.sampleEnvironment(x, y, z, sim.time, sim.wind)
    return {
      name,
      duration,
      tick,
      time: tick * DT,
      conditions: structuredClone(conditions),
      schedule: structuredClone(schedule),
      input: { ...sim.input },
      surfaces: { ...sim.surfaces },
      position: sim.position.toArray(),
      velocity: sim.velocity.toArray(),
      orientation: sim.orientation.toArray(),
      fuelKg: sim.fuel,
      wind: wind.toArray(),
      environment,
      engineThrottle: sim.engineThrottle,
      driveTorqueNm: sim.driveTorque,
      shaftPowerKW: sim.powerKW,
      thrustN: sim.thrust,
      propwashMps: sim.propwash,
      sectionPropwashMps: {
        wing: sim.sections.map((s) => s.propwash),
        tail: sim.aero.tailSections.map((s) => s.propwash),
        fin: sim.aero.finSections.map((s) => s.propwash),
      },
      tailSwirlMps: {
        fin: sim.aero.finSections.map((s) => s.swirl),
        rudder: sim.aero.rudder.swirl,
      },
      wingLiftN: { ...sim.wingLoads },
      stall: sim.stall,
      separation: sim.sections.map((s) => s.separation),
      tailSeparation: sim.aero.tailSections.map((s) => s.separation),
      finSeparation: sim.aero.finSections.map((s) => s.separation),
      controlPanels: sim.aero.panels.map(({ kind, side, lift, drag, separation, propwash }) => ({
        kind,
        side,
        liftN: lift,
        dragN: drag,
        propwashMps: propwash,
        separation,
      })),
      runwayWaterMm: sim.weather.waterMm,
      wheels: sim.gearState.wheels.map((wheel, i) => {
        // Evaluate the same full-extension probes as groundContact. The tire
        // solver's contact point is from before integration and can be stale.
        const p = new Vector3(...wheelPoints[i]).applyQuaternion(sim.orientation).add(sim.position)
        return {
          loadN: wheel.load,
          aquaplaning: wheel.aquaplaning,
          waterClearanceM: sim.wheels && isWater(p.x, p.z) ? p.y - WATER : null,
        }
      }),
      waterImpulseNs: null, // Unavailable until the water force model is integrated.
      touchdown: sim.touchdown && { ...sim.touchdown },
      rolloutM: sim.gearState.rolloutDistance,
      outcome: sim.end && { ...sim.end },
    }
  }

  return {
    get sim() {
      return sim
    },
    duration,
    advanceTo,
    snapshot,
  }
}
