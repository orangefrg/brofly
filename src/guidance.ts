import { DEG, glideHeight, type FlightSim } from './simulation.ts'
import { clamp } from './flight.ts'
import { isWater } from './terrain.ts'

type Action =
  | 'Full power'
  | 'Clean up'
  | 'Cruise'
  | 'Configure'
  | 'Idle'
  | 'Power 43%'
  | 'Gear down'
  | '4× time'
  | '1× time'
  | 'Spoilers'
  | 'Retract'
  | 'Go around'
type Cue = [phase: string, hint: string, action?: Action, danger?: boolean]

export function configure(sim: FlightSim, action: Action) {
  const i = sim.input
  switch (action) {
    case 'Full power':
      i.throttle = 1
      break
    case 'Clean up':
      if (i.gear) sim.toggleGear()
      i.flaps = 0
      break
    case 'Cruise':
      i.throttle = 0.65
      break
    case 'Configure':
      i.gear = 1
      i.flaps = 1
      i.throttle = 0.43
      i.spoilers = 0
      break
    case 'Power 43%':
      i.throttle = 0.43
      break
    case 'Idle':
      i.throttle = 0
      break
    case 'Gear down':
      i.gear = 1
      break
    case 'Spoilers':
      i.spoilers = 1
      break
    case 'Retract':
      i.spoilers = 0
      break
    case 'Go around':
      i.spoilers = 0
      i.flaps = 0.5
      i.throttle = 1
      break
  }
}

export function navigation(sim: FlightSim) {
  const { x, y, z } = sim.position
  const altitude = y - 1.35
  const course = Math.atan2(-x, z + 165) * DEG
  const delta = ((course - sim.heading * DEG + 540) % 360) - 180
  const error = altitude - glideHeight(z)
  const approach = sim.airborne && z < clamp(altitude / 0.0524 + 70, 2550, 9700)
  return { delta, altitude, approach, error }
}

export function guide(sim: FlightSim, fast: boolean): Cue {
  const { airborne, grounded, input: i, position: p, ias, height: h } = sim
  const { delta, altitude, approach, error } = navigation(sim)
  const pitchAssisted = sim.assists && !sim.trim.pitch
  const warp = sim.canSkip ? (fast ? '1× time' : '4× time') : undefined
  if (sim.hydro.immersed) return ['Engine out', 'Water entered the engine', undefined, true]
  if (sim.hydro.contacts.length) {
    const skimming = sim.hydro.contacts.every((c) => c.part === 'wheel')
    return [
      'Water contact',
      skimming ? 'Wheels skimming' : 'Airframe in water',
      skimming && sim.running && i.throttle < 0.92 ? 'Go around' : undefined,
      true,
    ]
  }
  if (sim.damage) return [sim.damage, 'Sliding to a stop', undefined, true]
  if (grounded && sim.gearState.aquaplaning) {
    if (sim.touchdown) {
      if (i.throttle > 0.05) return ['Aquaplaning', 'Cut power', 'Idle', true]
      const hint = i.brake ? 'Ease off brakes' : 'Low tire grip'
      return ['Aquaplaning', hint, i.spoilers ? undefined : 'Spoilers', true]
    }
    if (i.brake || i.throttle < 0.92) return ['Aquaplaning', 'Low tire grip', undefined, true]
    if (ias >= 55) return ['Rotate', 'Aquaplaning · pull gently', undefined, true]
    return ['Aquaplaning', 'Rotate at 55 kt', undefined, true]
  }
  if (sim.touchdown && (grounded || (h < 1 && i.throttle < 0.1))) {
    if (i.throttle > 0.05) return ['Rollout', 'Cut power and brake', 'Idle']
    return [
      'Rollout',
      i.brake ? 'Braking · keep straight' : 'Hold brake to stop',
      i.spoilers ? undefined : 'Spoilers',
    ]
  }
  if (sim.spinning) {
    // Rudder acts in body axes. World rotation can run the other way
    // during an inverted spin, and a negative stall calls for unloading a push.
    const rudder = Math.abs(sim.yawRate) < 0.12 ? 'Center' : sim.yawRate > 0 ? 'Left' : 'Right'
    const unload = sim.alpha < 0 ? 'ease off the push' : 'ease stick forward'
    return ['Spin', rudder + ' rudder · ' + unload, i.throttle > 0.02 ? 'Idle' : undefined, true]
  }
  if (sim.warning)
    return [
      sim.stall ? 'Stall' : 'High AoA',
      sim.alpha < 0 ? 'Ease off the push · center roll' : 'Ease the stick forward · center roll',
      undefined,
      true,
    ]
  if (airborne && sim.upVertical < -0.1)
    return ['Inverted', 'Roll upright before pulling', undefined, true]
  if (sim.shear)
    return [
      'Windshear',
      'Shifting wind · check descent',
      i.throttle < 0.92 ? 'Go around' : undefined,
      true,
    ]
  if (sim.fuel <= 0) return ['Engine out', 'Glide to open ground', undefined, true]
  if (airborne && h < 8 && isWater(p.x, p.z))
    return ['Over water', 'Climb clear', i.throttle < 0.92 ? 'Go around' : undefined, true]
  if (Math.abs(p.x) > 3650 || p.z > 23000 || p.z < -3000)
    return ['Map edge', 'Turn back into the valley', undefined, true]
  if (sim.spinPractice && !grounded) {
    if (sim.velocity.y < -10 || Math.abs(sim.bank) > 0.8)
      return ['Recover', 'Center rudder · level wings · ease up', undefined, true]
    if (h < 400)
      return [
        'Low altitude',
        'Climb or restart practice',
        i.throttle < 0.9 ? 'Full power' : undefined,
        true,
      ]
    if (sim.time - sim.lastStall < 15)
      return ['Recover', 'Level out · restore cruise power', i.throttle < 0.55 ? 'Cruise' : undefined]
    if (i.throttle > 0.02) return ['Stall practice', 'Idle, then hold the stick back', 'Idle']
    return ['Spin entry', 'Hold back · add left or right rudder']
  }
  if (i.spoilers) return ['Spoilers', 'Retract for flight', 'Retract', true]
  if (!airborne) {
    if (i.brake) return ['Takeoff', 'Release the brake']
    if (i.throttle < 0.92) return ['Takeoff', 'Pull back at 55 kt', 'Full power']
    if (ias < 55) return ['Takeoff', 'Accelerate to 55 kt · keep straight']
    return ['Rotate', pitchAssisted ? 'Pull gently for 1 second · release' : 'Raise the nose gently']
  }
  if (p.z < -550 && h > 5)
    return ['Missed strip', 'Climb and turn back', i.throttle < 0.9 ? 'Go around' : undefined, true]
  if (h < 40 && p.z > 1500 && sim.velocity.y < -0.8)
    return ['Terrain', 'Pull up and climb', i.throttle < 0.95 ? 'Go around' : undefined, true]
  if (i.flaps === 1 && i.throttle > 0.85 && h < 80) return ['Climb', 'Select 15° flaps', 'Go around']
  if (approach && i.throttle >= 0.92 && i.flaps < 1) {
    if (h > 22 && sim.velocity.y > 0 && (i.gear || i.flaps))
      return ['Go around', 'Climbing · retract gear and flaps', 'Clean up']
    return ['Go around', 'Climb clear before turning']
  }
  if (approach || (i.flaps === 1 && p.z < 10000)) {
    if (!i.gear && h < 80) return ['Gear up', 'Lower the gear now', 'Gear down', true]
    if (h < 2.15 && p.z < 200) {
      const idle = i.throttle > 0.01 ? 'Idle' : undefined
      return h < 0.91
        ? ['Flare', 'Tap back lightly · release', idle]
        : ['Final', 'Idle · tap back at 3 ft', idle]
    }
    if (i.gear !== 1 || i.flaps !== 1)
      return ['Descent', 'Gear down · flaps 30° · power 43%', 'Configure']
    if (p.z > 0 && Math.abs(delta) > 2.5)
      return ['Line up', delta < 0 ? 'Bank slightly left' : 'Bank slightly right']
    if (h > 8 && (ias < 55 || i.throttle < 0.27))
      return ['Final', 'Add power · aim for 65 kt', 'Power 43%', true]
    if (i.throttle > 0.5) return ['Final', 'Slow to 65 kt', 'Power 43%']
    if (sim.surfaces.flaps < 1 && h > 50) return ['Descent', 'Hold steady while the flaps extend']
    if (error > 7 && h > 10) return ['High', 'Ease the nose down briefly', warp]
    if (error < -6 && p.z > 0) return ['Low', 'Gently raise the nose', warp]
    if (h < 25) return ['Final', 'Idle at 7 ft · tap back at 3 ft']
    return [
      'Approach',
      pitchAssisted ? 'Center the stick · aim for 65 kt' : 'Aim for 65 kt · follow the slope',
      warp,
    ]
  }
  if (h > 22 && (i.gear || i.flaps)) return ['Climb', 'Raise gear and retract flaps', 'Clean up']
  if (altitude < 360 && p.z > 8000)
    return [
      'Climb',
      pitchAssisted ? 'Release stick · climb to 1,200 ft' : 'Climb gently to 1,200 ft',
      i.throttle < 0.92 ? 'Full power' : warp,
    ]
  if (Math.abs(delta) > 2)
    return ['Course', 'Bank ' + (delta > 0 ? 'right' : 'left') + ' toward the marker']
  if (i.throttle < 0.55 || i.throttle > 0.75)
    return [
      'Level off',
      pitchAssisted ? 'Center the stick · set 65% power' : 'Level the nose · set 65% power',
      'Cruise',
    ]
  return ['Cruise', 'Hold level until descent', warp]
}
