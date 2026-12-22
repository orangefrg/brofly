import { captureNames, captureTimes, createCapture, type CaptureName } from './capture.ts'
import { flightAt, LOOP, type View } from './flight.ts'
import { KT } from './simulation.ts'
import type { World } from './world.ts'

export type SceneName = 'scripted' | CaptureName
export const sceneTitles: Record<SceneName, string> = {
  scripted: 'Scripted approach',
  departure: 'Mill Field · brakes held',
  approach: 'Wet landing',
  stall: 'Stall and recovery',
  skim: 'River skim',
}
export const sceneName = (value: string | null): SceneName =>
  captureNames.find((name) => name === value) ?? 'scripted'

export function createReplay(name: SceneName) {
  const scripted = name === 'scripted'
  let flight = scripted ? null : createCapture(name)
  let current: World | undefined
  // A new renderer has no prop, skid or camera history. Reconstruct all three
  // along with the 120 Hz input stream, including on a backward seek.
  function draw(world: World, t: number, view: View) {
    if (name === 'scripted') {
      world.render(t, view)
      return
    }
    if (current !== world || !flight) {
      current = world
      flight = createCapture(name)
    }
    flight.advanceTo(t, world.captureStep)
    world.fly(flight.sim, view, 0, true)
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
    scripted,
    draw,
    readings,
    finish,
    duration: flight?.duration ?? LOOP,
    scene: scripted ? 'pine-bend-v1' : 'pine-bend-flight-v1',
    references: scripted ? [2, 38.55, 78, 80.5] : [captureTimes[name]],
    snapshot: (t: number) => flight?.snapshot() ?? flightAt(t),
  }
}
export type Replay = ReturnType<typeof createReplay>
