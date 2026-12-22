import { clamp } from './flight.ts'

const bindings = {
  pitch: ['ArrowDown', 'ArrowUp'],
  roll: ['ArrowRight', 'ArrowLeft'],
  yaw: ['KeyD', 'KeyA'],
} as const
export type Axis = keyof typeof bindings

// Trim key repeats run on the flight clock, independent of OS key repeat.
type Nudge = (axis: Axis, direction: number) => void
const trimBindings = new Map<string, { axis: Axis; direction: number }>()
for (const axis of Object.keys(bindings) as Axis[]) {
  const [plus, minus] = bindings[axis]
  trimBindings.set(plus, { axis, direction: 1 })
  trimBindings.set(minus, { axis, direction: -1 })
}

// Give a brief correction right away, then reach the stops on a sustained hold.
// The first second of pull averages 16% elevator travel.
export function keyboardResponse(axis: Axis, seconds: number) {
  const t = Math.max(0, seconds)
  if (axis === 'pitch') return Math.min(1, 0.09 + 0.12 * t + 0.042 * t ** 4)
  if (axis === 'roll') return Math.min(1, 0.125 + 0.875 * (t / 1.3) ** 2)
  // Rudder taps are for tracking the centerline. Leave the last part of
  // the hold for the large deflections needed in a slip or a spin.
  const u = Math.min(1, t / 1.5)
  return 0.035 + 0.255 * u + 0.71 * u ** 2.5
}

export class PilotKeys {
  private held = new Map<string, number>()

  private adjusting = new Map<string, number>()
  get trimModifier() {
    return this.held.has('KeyT')
  }

  pressTrim(code: string, nudge: Nudge, repeat = false) {
    const command = trimBindings.get(code)
    if (!command) return false
    if (!repeat && !this.adjusting.has(code)) {
      this.held.delete(code)
      this.adjusting.set(code, 0.35)
      nudge(command.axis, command.direction)
    }
    return true
  }

  repeatTrim(dt: number, nudge: Nudge) {
    if (!this.adjusting.size) return
    for (const [code, remaining] of this.adjusting) {
      const { axis, direction } = trimBindings.get(code)!
      let next = remaining - dt
      while (next <= 1e-9) {
        nudge(axis, direction)
        next += 0.05
      }
      this.adjusting.set(code, next)
    }
  }

  press(code: string) {
    if (!this.held.has(code)) this.held.set(code, 0)
  }

  release(code: string) {
    this.held.delete(code)
    this.adjusting.delete(code)
    if (code === 'KeyT' || code === 'ControlLeft' || code === 'ControlRight') this.adjusting.clear()
  }

  clearTrim() {
    this.adjusting.clear()
  }

  clear() {
    this.held.clear()
    this.adjusting.clear()
  }

  get brake() {
    return this.held.has('Space')
  }

  get throttleDirection() {
    return Number(this.held.has('KeyW')) - Number(this.held.has('KeyS'))
  }

  sample(axis: Axis, dt: number) {
    const [positive, negative] = bindings[axis]
    const pos = this.held.has(positive)
    const neg = this.held.has(negative)
    if (pos === neg) {
      // Opposed keys cancel. Start gently again when either key is released.
      if (pos) {
        this.held.set(positive, 0)
        this.held.set(negative, 0)
      }
      return 0
    }
    const code = pos ? positive : negative
    const seconds = this.held.get(code)! + dt
    this.held.set(code, seconds)
    const full = this.held.has('ShiftLeft') || this.held.has('ShiftRight')
    return (pos ? 1 : -1) * (full ? 1 : keyboardResponse(axis, seconds))
  }
}

// Sensitivity changes the curvature inside the travel. The endpoints always
// command full deflection, even at the lowest sensitivity.
export function analogResponse(value: number, dead = 0.1, sensitivity = 1) {
  const magnitude = clamp(Math.abs(value))
  if (magnitude <= dead) return 0
  const travel = (magnitude - dead) / (1 - dead)
  return Math.sign(value) * travel * magnitude ** (1 / sensitivity)
}
