import { Vector3 } from 'three'
import { seaLevel } from './atmosphere.ts'
import { wheelPoints } from './gear.ts'
import { DT, FlightSim, KT } from './simulation.ts'
import { isWater, WATER } from './terrain.ts'

export const captureNames = ['departure', 'approach', 'stall', 'skim'] as const
export type CaptureName = (typeof captureNames)[number]
export const captureTimes: Record<CaptureName, number> = {
  departure: 2,
  approach: 101,
  stall: 7,
  skim: 586 * DT, // Last airborne tick before the right main reaches the river.
}

// Hold each control until its next recorded change. Tick n means n completed
// physics steps, so a change at 120 affects the step from 1 s to 1 s + DT.
type Change = { tick: number; input: Partial<FlightSim['input']> }
type Recording = { duration: number; rain: number; schedule: Change[] }
const recordings: Record<CaptureName, Recording> = {
  departure: {
    duration: 8,
    rain: 0,
    schedule: [{ tick: 0, input: { brake: 1 } }],
  },
  approach: {
    duration: 120,
    rain: 1,
    // Practice approach from 3 km. Cut power, flare, then deploy spoilers
    // and wait for the tires to regain traction before braking.
    schedule: [
      { tick: 0, input: { throttle: 0.43 } },
      { tick: 11910, input: { throttle: 0 } },
      { tick: 12030, input: { pitch: 0.12 } },
      { tick: 12090, input: { pitch: 0 } },
      { tick: 12120, input: { spoilers: 1 } },
      { tick: 12930, input: { brake: 1 } },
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
      { tick: 240, input: { throttle: 0 } },
      { tick: 480, input: { pitch: 0.17, roll: 0.05 } },
    ],
  },
}

export function createCapture(name: CaptureName) {
  const { duration, rain, schedule } = recordings[name]
  function spawn() {
    const sim = new FlightSim(name === 'approach' || name === 'skim', 1, name === 'stall')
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
      wind: sim.localWind.toArray(),
      stall: sim.stall,
      separation: sim.sections.map((s) => s.separation),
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
