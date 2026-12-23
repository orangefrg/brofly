import { captureNames, captureTimes, createCapture, crosswinds, type CaptureName } from './capture.ts'
import { ease, flightAt, LOOP, type View } from './flight.ts'
import { KT } from './simulation.ts'
import type { World } from './world.ts'

export type SceneName = 'scripted' | CaptureName
export const sceneTitles: Record<SceneName, string> = {
  scripted: 'Scripted approach',
  departure: 'Mill Field · brakes held',
  approach: 'Wet landing',
  stall: 'Stall · dry air',
  'stall-humid': 'Stall · saturated air',
  walkaround: 'N62PB · rainy walkaround',
  'wet-takeoff': 'Wet takeoff and gear cycle',
  'low-pass': 'Wet runway · low pass',
  skim: 'River skim',
  'ditch-up': 'Ditching · gear up',
  'ditch-down': 'Ditching · gear down',
  'water-impact': 'Pond · severe impact',
  'river-bend': 'River · bridge and bend',
  'pond-calm': 'Meadow pond · calm',
  'pond-wind': 'Meadow pond · crosswind',
  'pond-rain': 'Meadow pond · rain',
  drying: 'Pine Bend · drying runway',
  verge: 'Propwash on grass',
  valley: 'Valley · field and ridge turn',
  village: 'Village flyover',
  'bank-east': 'Riverbank · east wind',
  'bank-west': 'Riverbank · west wind',
  'grove-calm': 'Grove · calm',
  'grove-east': 'Grove · east wind',
  'grove-west': 'Grove · west wind',
  'cloud-pass': 'Cloud climb and valley mist',
  'cloud-rain': 'Cloud climb in heavy rain',
  'storm-70': 'Night approach · 70% rain',
  'storm-71': 'Night approach · 71% rain',
  'storm-100': 'Night approach · 100% rain',
  'east-0': 'East wind · Dry',
  'east-50': 'East wind · 50% rain',
  'east-100': 'East wind · 100% rain',
  'west-0': 'West wind · Dry',
  'west-50': 'West wind · 50% rain',
  'west-100': 'West wind · 100% rain',
}
export const sceneName = (value: string | null): SceneName =>
  captureNames.find((name) => name === value) ?? 'scripted'

export function createReplay(name: SceneName, reducedFlash = false, training = false) {
  const scripted = name === 'scripted'
  const crosswind = crosswinds.some((scene) => scene === name)
  const groups = ['ditch', 'bank', 'grove', 'cloud', 'storm', 'pond', 'stall'] as const
  const comparison = crosswind
    ? 'landing'
    : (groups.find((group) => name === group || name.startsWith(group + '-')) ?? null)
  const references = scripted ? [2, 38.55, 78, 80.5] : [captureTimes[name]]
  if (comparison === 'stall') references.push(5.8, 6.2, 6.75, 9)
  if (name === 'walkaround') references.push(0.5, 3, 9, 10, 19, 31)
  if (name === 'wet-takeoff') references.push(2, 18, 20, 22, 24.5, 27)
  if (name === 'low-pass') references.push(2, 6, 10.5)
  if (name === 'skim') references.push(587 / 120, 5.1, 5.45, 6.75)
  if (comparison === 'ditch') references.push(0.125, 2.25, 4, 9.5)
  if (name === 'water-impact') references.push(0.2, 0.9, 2.3)
  if (name === 'valley') references.push(2, 12)
  if (name === 'drying') references.push(60, 61, 90, 100, 115)
  if (name === 'river-bend') references.push(2, 4.6, 6.5)
  if (name === 'cloud-pass') references.push(2, 20, 120, 166)
  if (name === 'cloud-rain') references.push(2, 10, 30.65, 81, 120, 166)
  if (crosswind) references.push(60, 100.825, 106)
  if (comparison === 'storm') references.push(60, 100.9, 104.075, 106)
  let flight = scripted ? null : createCapture(name, reducedFlash)
  let current: World | undefined
  // Compute orbit offsets from the flight clock so paused views and seeks
  // reproduce the same angle. Manual camera controls remain relative.
  function camera(view: View): View {
    const time = flight?.sim.time ?? 0
    if (name === 'walkaround') {
      const orbit = (Math.PI * time) / 10
      return {
        ...view,
        yaw: view.yaw + orbit,
        elevation: view.elevation - 0.025 + 0.205 * Math.cos(orbit),
        zoom: view.zoom * 0.51,
      }
    }
    if (name === 'wet-takeoff') {
      // Dip below the wing once safely airborne to follow the gear doors.
      const lift = ease((time - 17) / 3)
      return {
        ...view,
        yaw: view.yaw + 0.75 * lift,
        elevation: view.elevation - 0.5 * lift,
        zoom: view.zoom * (1 - 0.32 * lift),
      }
    }
    if (comparison === 'ditch' || name === 'water-impact')
      return { ...view, yaw: view.yaw + 0.94, elevation: view.elevation + 0.06, zoom: view.zoom * 0.82 }
    if (name === 'low-pass')
      return { ...view, yaw: view.yaw + 0.42, elevation: view.elevation + 0.095, zoom: view.zoom * 0.81 }
    if (comparison === 'pond' || name === 'river-bend')
      return { ...view, elevation: view.elevation + 0.42 }
    if (name === 'drying') return { ...view, yaw: view.yaw + 0.58, elevation: view.elevation - 0.115 }
    if (comparison !== 'grove') return view
    return {
      ...view,
      elevation: view.elevation - 0.205,
      yaw: view.yaw - (view.mode === 'Side' ? 0 : 0.42),
    }
  }
  // Reconstruct camera, weather, wake and tire histories from the fixed
  // ticks when changing renderer or seeking backwards.
  function draw(world: World, t: number, view: View) {
    if (name === 'scripted') {
      world.render(t, view)
      return
    }
    if (current !== world || !flight) {
      current = world
      flight = createCapture(name, reducedFlash)
    }
    flight.advanceTo(t, world.captureStep)
    world.fly(flight.sim, camera(view), 0, true, training)
  }
  function readings(t: number) {
    if (!flight) return flightAt(t)
    const sim = flight.sim
    return { speed: sim.ias / KT, height: sim.height, z: sim.position.z }
  }
  function finish() {
    if (!flight) return
    flight.advanceTo(flight.duration, current?.captureStep)
    return flight.snapshot()
  }
  return {
    name,
    setTraining(enabled: boolean) {
      training = enabled
    },
    scripted,
    crosswind,
    comparison,
    camera,
    draw,
    readings,
    finish,
    duration: flight?.duration ?? LOOP,
    scene: scripted ? 'pine-bend-v1' : 'pine-bend-flight-v1',
    references,
    snapshot: (t: number) => flight?.snapshot() ?? flightAt(t),
  }
}
export type Replay = ReturnType<typeof createReplay>
