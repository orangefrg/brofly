import { Vector2, Vector3 } from 'three'
import { Storm } from './storm.ts'
import { fade, terrainAt } from './terrain.ts'
import { cloudAt, cloudThickness } from './sky-field.ts'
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
  readonly mist = new Vector2()
  readonly storm = new Storm()
  private readonly layerWind = new Vector3()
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
    this.mist.copy(other.mist)
    this.storm.copy(other.storm)
    this.layerWind.copy(other.layerWind)
  }

  // A flash lights the lower deck and the air beneath it. In the upper
  // layer only the cloud still surrounding the aircraft and eye scatters
  // light. Keep the storm clock and sound delay running above the clouds.
  updateStorm(sim: FlightSim, eye = sim.position) {
    const { rain, reducedFlash, cloudBase, threshold } = sim.weather.environment
    const lightAt = ({ x, y, z }: Vector3) => {
      const h = (y - cloudBase) / cloudThickness
      if (h <= 0.35) return 1
      const density = cloudAt(x, y, z, cloudBase, threshold, this.clouds)
      return 1 - fade(0.35, 0.55, h) * (1 - density)
    }
    let gain = 1
    if (rain > 0.7 && !reducedFlash) {
      gain = lightAt(sim.position)
      if (eye !== sim.position) gain = Math.min(gain, lightAt(eye))
    }
    this.storm.advance(this.time, rain, reducedFlash, gain)
  }

  advance(sim: FlightSim, previewDt = 0) {
    const parked = sim.time === 0
    const restart = sim !== this.flight || (!parked && (this.preview || sim.time < this.time))
    if (restart) {
      this.flight = sim
      this.time = this.phase = 0
      this.clouds.set(0, 0)
      this.mist.set(0, 0)
      this.storm.reset()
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
    // Integrate each layer separately. Changes to wind and height affect
    // the next displacement without moving the already advected field.
    const { x, z } = sim.position
    const env = sim.weather.environment
    const drift = (at: number, displacement: Vector2) => {
      const v = sim.weather.sample(x, at, z, this.time, sim.wind, this.layerWind)
      displacement.x += dt * v.x
      displacement.y += dt * v.z
    }
    drift(env.cloudBase, this.clouds)
    drift(terrainAt(x, z) + Math.min(5, env.mistDepth / 2), this.mist)
    this.updateStorm(sim)
    this.rain.addScaledVector(this.wind, dt)
    this.rain.y -= 13 * dt
    return dt
  }
}
