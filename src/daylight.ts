import { Vector3 } from 'three'
import { fade } from './terrain.ts'

// A reproducible local sky clock for this fictional valley, with a tilted
// solar arc and an opposing full moon. One game second advances one second.
export function daylightAt(start: number, seconds: number) {
  const hour = (start + seconds / 3600) % 24
  const angle = ((hour - 12) * Math.PI) / 12
  const arc = Math.cos(angle)
  const sun = new Vector3(-Math.sin(angle), 0.84 * arc, -Math.sqrt(1 - 0.84 ** 2) * arc)
  const daylight = fade(-0.15, 0.23, sun.y)
  const twilight = fade(-0.14, 0.06, sun.y) * (1 - fade(0.08, 0.44, sun.y))
  const direct = fade(0, 0.11, sun.y) + 0.14 * fade(0, 0.13, -sun.y)
  const direction = sun.clone().multiplyScalar(sun.y < 0 ? -1 : 1)
  // Cap shadow length close to the horizon. Both lights reach zero
  // intensity at handover, before the shadow direction reverses.
  direction.y = Math.max(0.04, direction.y)
  direction.normalize()
  return { hour, sun, daylight, twilight, direct, direction }
}
