import { Vector2, Vector3 } from 'three'
import type { FlightSim } from './simulation.ts'

// Visual integrals advance at the physics cadence even when multiple steps
// fit in a single frame. Preview samples use a disposable clock and never
// advance the solver, consume fuel or change the launch weather.
export class FlightMotion {
  private flight?: FlightSim
  private preview = false
  time = 0
  phase = 0
  readonly clouds = new Vector2()
  readonly rain = new Vector3()
  readonly wind = new Vector3()

  copy(other: FlightMotion) {
    this.flight = other.flight
    this.preview = other.preview
    this.time = other.time
    this.phase = other.phase
    this.rain.copy(other.rain)
    this.wind.copy(other.wind)
    this.clouds.copy(other.clouds)
  }

  advance(sim: FlightSim, previewDt = 0) {
    const parked = sim.time === 0
    const restart = sim !== this.flight || (!parked && (this.preview || sim.time < this.time))
    if (restart) {
      this.flight = sim
      this.time = this.phase = 0
      this.clouds.set(0, 0)
      this.rain.set(0, 0, 0)
    }
    this.preview = parked
    const dt = parked ? previewDt : sim.time - this.time
    this.time = parked ? this.time + dt : sim.time
    if (parked) {
      const { x, y, z } = sim.position
      sim.weather.sample(x, y, z, this.time, sim.wind, this.wind)
    } else this.wind.copy(sim.localWind)
    // Clockwise from the pilot's seat is a rotation about body −Z.
    this.phase = (this.phase - (dt * sim.surfaces.rpm * Math.PI) / 30) % (2 * Math.PI)
    // The cloud deck follows the prevailing horizontal wind. Streaks near
    // the camera drift with local gusts. Turning the wind moves neither
    // layer retroactively.
    this.clouds.x += dt * sim.wind.x
    this.clouds.y += dt * sim.wind.z
    this.rain.addScaledVector(this.wind, dt)
    this.rain.y -= 13 * dt
    return dt
  }
}
