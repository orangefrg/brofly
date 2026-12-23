import { Vector3 } from 'three'
import { clamp } from './flight.ts'
import { DT } from './timestep.ts'
import type { FlightSim } from './simulation.ts'

// Ground footprint of the slipstream and wing downwash. Each packet keeps
// the heading, local wind and loads at release, even after a turn or climb.
const stride = 5
const lifetime = 1.5
const capacity = Math.round(lifetime / (stride * DT))

class Packet {
  born = -Infinity
  x = 0
  z = 0
  wind = new Vector3()
  sin = 0
  cos = 1
  wash = 0
  left = 0
  right = 0
  centerX = 0
  centerZ = 0
  reach = 0
  spread = 0
  strength = 0

  release(sim: FlightSim, time: number, height: number) {
    this.born = time
    const { x, y, z } = sim.position
    this.x = x
    this.z = z
    sim.weather.sample(x, y, z, time, sim.wind, this.wind)
    this.sin = Math.sin(sim.heading)
    this.cos = Math.cos(sim.heading)
    const influence = (1 - height / 15) / (1 + (height / 5) ** 2)
    this.wash = sim.propwash * influence
    // A normally loaded wing pushes air out from under each half-span.
    const scale = (influence * sim.upVertical) / 850
    this.left = clamp(sim.wingLoads.left * scale, -12, 12)
    this.right = clamp(sim.wingLoads.right * scale, -12, 12)
  }

  drift(time: number) {
    const age = time - this.born
    this.centerX = this.x + this.wind.x * age
    this.centerZ = this.z + this.wind.z * age
    this.reach = (this.wash * age) / (1 + 0.65 * age)
    this.spread = 1 / (2.2 + 1.6 * age) ** 2
    this.strength = (1 - age / lifetime) ** 2
  }
}

export class Wake {
  private readonly packets = Array.from({ length: capacity }, () => new Packet())
  private cursor = 0
  private count = 0
  private flight?: FlightSim
  private time = 0
  private preview = false

  get active() {
    return this.count > 0
  }

  step(sim: FlightSim, time = sim.time) {
    const preview = sim.time === 0
    if (sim !== this.flight || time < this.time || preview !== this.preview) {
      this.cursor = this.count = 0
    } else if (time === this.time) return
    this.time = time
    this.flight = sim
    this.preview = preview

    // Fractional solver steps must not emit several copies of one packet.
    const tick = Math.round(sim.time / DT)
    const emit = preview || (tick % stride === 1 && Math.abs(sim.time - tick * DT) < 1e-6)
    const height = emit ? sim.height : Infinity
    if (height < 15) {
      if (preview) {
        // Rebuild a stationary plume without stepping the parked aircraft.
        for (let i = 0; i < capacity; i++)
          this.packets[capacity - 1 - i].release(sim, time - i * stride * DT, height)
        this.count = capacity
      } else {
        this.packets[this.cursor].release(sim, time, height)
        this.cursor = (this.cursor + 1) % capacity
        this.count = Math.min(capacity, this.count + 1)
      }
    }
    for (let i = 0; i < this.count; i++) {
      const packet = this.packets[(this.cursor + capacity - 1 - i) % capacity]
      if (time - packet.born >= lifetime) {
        this.count = i
        break
      }
      packet.drift(time)
    }
  }

  // Additional horizontal air speed in world m/s. Use the strongest
  // overlapping footprint so a stationary prop cannot accumulate energy.
  sample(x: number, z: number, out: Vector3) {
    out.set(0, 0, 0)
    let peak = 0
    for (let i = 0; i < this.count; i++) {
      const p = this.packets[(this.cursor + capacity - 1 - i) % capacity]
      const dx = x - p.centerX
      const dz = z - p.centerZ
      const cross = dx * p.cos + dz * p.sin
      if (Math.abs(cross) > 8) continue
      const aft = dz * p.cos - dx * p.sin - 2
      const core = 1 - cross * cross * p.spread - ((aft - p.reach) / 3.5) ** 2
      const wing = 1 - ((Math.abs(cross) - 3.5) / 4) ** 2 - (aft / 4.5) ** 2
      const along = core > 0 ? p.wash * core * core * p.strength : 0
      const lateral = wing > 0 ? (cross < 0 ? -p.left : p.right) * wing * wing * p.strength : 0
      const speed2 = along * along + lateral * lateral
      if (speed2 <= peak) continue
      peak = speed2
      out.set(lateral * p.cos - along * p.sin, 0, lateral * p.sin + along * p.cos)
    }
    return out
  }
}
