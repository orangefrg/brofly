import { Euler, Vector3 } from 'three'
import { seaLevel } from './atmosphere.ts'
import { FlightMotion } from './flight-motion.ts'
import { wheelPoints } from './gear.ts'
import { DEG, DT, FlightSim, KT } from './simulation.ts'
import { bridgeX, bridgeZ, pond, WATER } from './terrain.ts'
import { defaultSky, type SkySettings } from './weather.ts'
import type { WaterSample } from './water.ts'

export const crosswinds = ['east-0', 'east-50', 'east-100', 'west-0', 'west-50', 'west-100'] as const
export const captureNames = [
  'departure',
  'approach',
  'stall',
  'stall-humid',
  'walkaround',
  'wet-takeoff',
  'low-pass',
  'skim',
  'ditch-up',
  'ditch-down',
  'water-impact',
  'river-bend',
  'pond-calm',
  'pond-wind',
  'pond-rain',
  'drying',
  'verge',
  'valley',
  'village',
  'bank-east',
  'bank-west',
  'grove-calm',
  'grove-east',
  'grove-west',
  'cloud-pass',
  'cloud-rain',
  'storm-70',
  'storm-71',
  'storm-100',
  ...crosswinds,
] as const
export type CaptureName = (typeof captureNames)[number]
export const captureTimes: Record<CaptureName, number> = {
  departure: 2,
  approach: 101,
  stall: 7,
  'stall-humid': 7,
  walkaround: 5.75,
  'wet-takeoff': 15,
  'low-pass': 8,
  skim: 586 * DT, // Last airborne tick before the right main reaches the river.
  'ditch-up': 0.7,
  'ditch-down': 0.7,
  'water-impact': 0.55,
  'river-bend': 3.3,
  'pond-calm': 2,
  'pond-wind': 2,
  'pond-rain': 2,
  drying: 80,
  verge: 4,
  valley: 8.5,
  village: 4.5,
  'bank-east': 4,
  'bank-west': 4,
  'grove-calm': 4,
  'grove-east': 4,
  'grove-west': 4,
  'cloud-pass': 80,
  'cloud-rain': 81.95, // Scheduled lightning below the aircraft at the top of the climb.
  'storm-70': 9.72,
  'storm-71': 9.72,
  'storm-100': 5.47,
  'east-0': 102,
  'east-50': 102,
  'east-100': 102,
  'west-0': 102,
  'west-50': 102,
  'west-100': 102,
}

// Hold each control until its next recorded change. Tick n means n completed
// physics steps, so a change at 120 affects the step from 1 s to 1 s + DT.
type Change = { tick: number; input: Partial<FlightSim['input']>; rain?: number }
type Recording = {
  duration: number
  rain: number
  fuelKg?: number
  sky?: Partial<SkySettings>
  schedule: Change[]
  crosswind?: number
  headwind?: number
  cruise?: [number, number, number]
  parked?: [number, number]
  entry?: { gear: number; sink: number; pitch: number; clearance: number }
}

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
function riverPass(crosswind: number): Recording {
  return {
    duration: 8,
    rain: 0,
    cruise: [559, 11, 16100],
    crosswind,
    schedule: [{ tick: 0, input: { throttle: 0.48 } }],
  }
}
function pondPass(crosswind = 0, rain = 0): Recording {
  return {
    duration: 6,
    rain,
    sky: { hour: 16 },
    cruise: [pond.x, 15, pond.z + 105],
    crosswind,
    headwind: 0,
    schedule: [{ tick: 0, input: { throttle: 0.48 } }],
  }
}
// Match speed, incidence, flap position and the approach to the pond.
// Adjust the initial height for the exposed wheels so contact times agree.
function ditch(gear: number): Recording {
  return {
    duration: 12,
    rain: 0,
    entry: { gear, sink: 1.5, pitch: 8, clearance: 0.06 },
    schedule: [{ tick: 0, input: { throttle: 0 } }],
  }
}
function nightLanding(rain: number): Recording {
  return { ...landing(rain), sky: { hour: 22 } }
}
// Vary only humidity so each strip sees the same lift, deflection and
// separation on the dry and saturated passes.
function stall(humidity: number | null): Recording {
  return {
    duration: 12,
    rain: 0,
    sky: { humidity },
    schedule: [
      { tick: 0, input: { throttle: 0 } },
      { tick: 120, input: { pitch: 0.55 } },
      { tick: 780, input: { pitch: 0 } },
      { tick: 840, input: { throttle: 0.65 } },
    ],
  }
}
// A level patch among the alders east of Pine Bend. Keep the pilot on
// the brakes and let the ordinary tyre and suspension solver hold the pose.
function grove(crosswind: number): Recording {
  return {
    duration: 30,
    rain: 0,
    parked: [215, -227],
    crosswind,
    schedule: [{ tick: 0, input: { brake: 1 } }],
  }
}
// Fly the same climb and descent in clear and stormy weather. At 10 s
// the aircraft is between the mist and the rain cloud, at 82 s above it.
function cloudPass(rain: number): Recording {
  return {
    duration: 176,
    rain,
    sky: {
      hour: 14,
      cloudCover: rain ? 1 : 0.78,
      cloudBase: rain ? 150 : 90,
      mist: 0.8,
      mistDepth: rain ? 80 : 50,
      linked: false,
    },
    cruise: [0, 65, 8000],
    schedule: [
      { tick: 0, input: { throttle: 1 } },
      { tick: 78 * 120, input: { throttle: 0.12 } },
      { tick: 157 * 120, input: { throttle: 0.6 } },
    ],
  }
}

const recordings: Record<CaptureName, Recording> = {
  'river-bend': {
    duration: 9,
    rain: 0,
    sky: { hour: 14.5 },
    cruise: [bridgeX - 18, 48, bridgeZ + 208],
    crosswind: -4,
    schedule: [{ tick: 0, input: { throttle: 0.48 } }],
  },
  'pond-calm': pondPass(),
  'pond-wind': pondPass(8),
  'pond-rain': pondPass(0, 0.65),
  drying: {
    duration: 120,
    rain: 1,
    parked: [4.25, -209],
    schedule: [
      { tick: 0, input: { brake: 1 } },
      { tick: 60 * 120, input: {}, rain: 0 },
    ],
  },
  valley: {
    duration: 14,
    rain: 0,
    cruise: [-660, 329, 8500],
    schedule: [
      { tick: 0, input: { throttle: 0.48 } },
      { tick: 600, input: { roll: 0.6 } },
      { tick: 960, input: { roll: 0 } },
    ],
  },
  village: {
    duration: 9,
    rain: 0,
    cruise: [751, 61, 12200],
    schedule: [{ tick: 0, input: { throttle: 0.48 } }],
  },
  'bank-east': riverPass(-4),
  'bank-west': riverPass(4),
  'grove-calm': grove(0),
  'grove-east': grove(-5),
  'grove-west': grove(5),
  'cloud-pass': cloudPass(0),
  'cloud-rain': cloudPass(1),
  'storm-70': nightLanding(0.7),
  'storm-71': nightLanding(0.71),
  'storm-100': nightLanding(1),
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
    parked: [-24, -32],
    schedule: [
      { tick: 0, input: { brake: 1 } },
      { tick: 180, input: { throttle: 0.8 } },
      { tick: 600, input: { throttle: 0 } },
    ],
  },
  stall: stall(null),
  'stall-humid': stall(1),
  walkaround: {
    duration: 32,
    rain: 0.68,
    fuelKg: 0.02, // Run out at 9.45 s, then let the shaft coast under its own inertia.
    parked: [0, 19980],
    crosswind: 0,
    schedule: [
      { tick: 0, input: { brake: 1 } },
      { tick: 120, input: { pitch: 1, yaw: 1, roll: 1, flaps: 1, spoilers: 1, throttle: 0.4 } },
      { tick: 480, input: { pitch: -1, yaw: -1, roll: -1 } },
      { tick: 780, input: { pitch: 0, yaw: 0, roll: 0, flaps: 0, spoilers: 0, throttle: 0 } },
    ],
  },
  'wet-takeoff': {
    duration: 30,
    rain: 1,
    schedule: [
      { tick: 0, input: { throttle: 1 } },
      { tick: 2220, input: { gear: 0, flaps: 0 } },
      { tick: 2760, input: { gear: 1 } },
    ],
  },
  'low-pass': {
    duration: 12,
    rain: 0.68,
    cruise: [0, 3.2, -145],
    schedule: [
      { tick: 0, input: { throttle: 0.48 } },
      { tick: 900, input: { throttle: 0.9 } },
    ],
  },
  'ditch-up': ditch(0),
  'ditch-down': ditch(1),
  'water-impact': {
    ...ditch(0),
    duration: 3,
    entry: { gear: 0, sink: 12, pitch: 0, clearance: 3 },
  },
  skim: {
    duration: 7,
    rain: 0,
    schedule: [
      { tick: 0, input: { throttle: 0.43 } },
      { tick: 184, input: { throttle: 0 } },
      { tick: 480, input: { pitch: 0.192, roll: 0.05 } },
      { tick: 600, input: { throttle: 1, pitch: 0.32, roll: 0 } },
      { tick: 756, input: { pitch: 0 } },
    ],
  },
}

function surfaceData(water: WaterSample | null) {
  return (
    water && {
      body: water.body,
      depthM: water.depth,
      heightM: water.height,
      normal: water.normal.toArray(),
      velocityMps: water.velocity.toArray(),
    }
  )
}

export function createCapture(name: CaptureName, reducedFlash = false) {
  const { duration, rain, schedule, crosswind, cruise, parked, headwind, fuelKg, entry } =
    recordings[name]
  const sky = { ...defaultSky, ...recordings[name].sky, reducedFlash }
  function spawn() {
    // Use the same gear-up trim as the start of the high-altitude recording.
    const fuel = fuelKg === undefined ? 1 : fuelKg / 120
    const sim =
      name === 'skim'
        ? FlightSim.riverApproach(fuel)
        : new FlightSim(
            (!cruise && !parked && crosswind !== undefined) || !!entry,
            fuel,
            name === 'stall' || name === 'stall-humid' || !!cruise,
          )
    if (parked) {
      const [x, z] = parked
      sim.parkAt(x, z)
      const p = sim.position
      if (crosswind !== undefined) {
        sim.wind.set(crosswind, 0, 0)
        sim.weather.gusts = crosswind ? 0.25 : 0
        sim.weather.sample(x, p.y, z, 0, sim.wind, sim.localWind)
        sim.airspeed = sim.localWind.length()
        sim.ias = sim.airspeed * Math.sqrt(sim.density / seaLevel) * KT
      }
    } else if (entry) {
      sim.assists = false
      sim.engineThrottle = sim.surfaces.elevator = 0
      sim.surfaces.gear = sim.input.gear = entry.gear
      sim.wind.setScalar(0)
      sim.localWind.copy(sim.wind)
      sim.position.set(pond.x, WATER + (entry.gear ? 1.35 : 0.6) + entry.clearance, pond.z + 60)
      sim.velocity.set(0, -entry.sink, -56 / KT)
      sim.pitch = entry.pitch / DEG
      sim.orientation.setFromEuler(new Euler(sim.pitch, 0, 0, 'YXZ'))
      sim.airspeed = sim.velocity.length()
      sim.ias = sim.airspeed * Math.sqrt(sim.density / seaLevel) * KT
    } else if (cruise) {
      sim.spinPractice = false
      sim.position.set(...cruise)
      sim.wind.x = crosswind ?? 0
      sim.wind.z = headwind ?? sim.wind.z
      sim.heading = -Math.asin(sim.wind.x / sim.airspeed)
      sim.velocity.z = sim.wind.z - sim.airspeed * Math.cos(sim.heading)
      sim.orientation.setFromEuler(new Euler(sim.pitch, -sim.heading, 0, 'YXZ'))
      sim.localWind.copy(sim.wind)
      sim.ias = sim.airspeed * Math.sqrt(sim.density / seaLevel) * KT
    } else if (crosswind) {
      sim.wind.x = crosswind
      sim.heading = -Math.atan(crosswind / 32.95)
      sim.orientation.setFromEuler(new Euler(sim.pitch, -sim.heading, 0, 'YXZ'))
      sim.localWind.copy(sim.wind)
      sim.airspeed = sim.velocity.distanceTo(sim.wind)
      sim.ias = sim.airspeed * Math.sqrt(sim.density / seaLevel) * KT
    }
    sim.weather.configure(sky)
    sim.weather.rain = rain
    sim.water.reset(sim)
    Object.assign(sim.input, schedule[0].input)
    return sim
  }

  let sim = spawn()
  let tick = 0
  let playhead = 0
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
    sky,
    rain,
    gusts: sim.weather.gusts,
    turbulence: sim.weather.turbulence,
    baseWind: sim.wind.toArray(),
  }

  function advanceTo(t: number, onStep?: (sim: FlightSim) => void) {
    // Absolute time avoids accumulating display cadence and seek rounding errors.
    const target = Math.floor(Math.max(0, Math.min(duration, t)) / DT + 1e-8)
    if (target < playhead) {
      sim = spawn()
      tick = playhead = 0
      next = 1
    }
    while (tick < target && !sim.end) {
      while (schedule[next]?.tick === tick) {
        const change = schedule[next++]
        Object.assign(sim.input, change.input)
        if (change.rain !== undefined) sim.weather.rain = change.rain
      }
      sim.step()
      tick++
      onStep?.(sim)
    }
    // Only the wake and splash advance beyond a terminal impact. Seeking
    // back within this interval also needs to reconstruct the grid.
    if (sim.settling) sim.advanceWater((target - Math.max(tick, playhead)) * DT)
    playhead = target
  }

  function snapshot() {
    const { x, y, z } = sim.position
    // The cloud and storm flights use steady wind and fixed rain, so one
    // step from launch gives the full displacement and storm timeline.
    const motion = new FlightMotion()
    motion.advance(sim)
    const { clouds, mist, storm } = motion
    const { wind, ...environment } = sim.weather.sampleEnvironment(
      x,
      y,
      z,
      sim.time,
      sim.wind,
      clouds,
      mist,
    )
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
      heightM: sim.height,
      fuelKg: sim.fuel,
      running: sim.running,
      fuelFlowKgPerHour: sim.flow,
      wind: wind.toArray(),
      environment,
      storm: { strike: storm.strike ?? null, flash: storm.flash, thunder: storm.thunder },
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
      // Retain the nominal steady-rain value for old benchmark readers.
      runwayWaterMm: sim.weather.waterMm,
      thresholdWaterMm: sim.film.depthAt(0, z > 10000 ? 20000 : 0),
      waterBelow: surfaceData(sim.water.sample(x, z, sim.time)),
      wheels: sim.gearState.wheels.map((wheel, i) => {
        // Evaluate the same full-extension probes as groundContact. The tire
        // solver's contact point is from before integration and can be stale.
        const p = new Vector3(...wheelPoints[i]).applyQuaternion(sim.orientation).add(sim.position)
        const water = sim.wheels ? sim.water.sample(p.x, p.z, sim.time) : null
        return {
          contact: wheel.contact,
          loadN: wheel.load,
          compressionM: wheel.compression,
          steeringRad: wheel.steering,
          angleRad: wheel.angle,
          aquaplaning: wheel.aquaplaning,
          filmMm: wheel.load ? (sim.time ? wheel.waterMm : sim.film.depthAt(p.x, p.z)) : null,
          waterClearanceM: water ? p.y - water.height : null,
          water: surfaceData(water),
        }
      }),
      waterTime: sim.waterTime,
      waterImpulseNs: sim.hydro.impulse.toArray(),
      waterReactionNs: sim.water.grid.impulse.toArray(),
      waterForceN: sim.hydro.force.toArray(),
      waterMomentNm: sim.hydro.moment.toArray(),
      displacedM3: sim.hydro.volume,
      engineImmersed: sim.hydro.immersed,
      waterContacts: sim.hydro.contacts.map((c) => ({
        part: c.part,
        wheel: c.wheel < 0 ? null : c.wheel,
        entryFraction: c.entry,
        pointM: c.point.toArray(),
        relativeMps: c.velocity.toArray(),
        impulseNs: c.impulse.toArray(),
      })),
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
