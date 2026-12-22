import { fade, rng } from './terrain.ts'

// NWS approximation of five seconds per mile from flash to thunder.
// https://www.weather.gov/safety/lightning-science-overview
export const thunderDelay = (metres: number) => (metres * 5) / 1609.344
const rollSeconds = 4

function nextStrike(after: number, index: number, rain: number) {
  const random = rng(13281 + index * 8867)
  const distance = 750 + random() * 1700
  const time = after + 1.8 + random() * (4 + 16 * (1 - rain))
  const strength = (0.78 + 0.22 * random()) * Math.sqrt(750 / distance)
  return { time, distance, strength, arrival: time + thunderDelay(distance) } as const
}

// One immutable strike at a time. Both envelopes follow the flight clock,
// so a paused, accelerated or replayed flight needs no wall-clock timers.
export class Storm {
  private time = 0
  private index = 0
  strike?: ReturnType<typeof nextStrike>
  flash = 0
  thunder = 0
  crack = 0

  reset() {
    this.copy(new Storm())
  }

  copy(other: Storm) {
    Object.assign(this, other)
  }

  advance(time: number, rain: number, reducedFlash: boolean, lightTransmission = 1) {
    if (time < this.time) this.reset()
    const previous = this.time
    this.time = time
    this.flash = this.thunder = this.crack = 0
    if (rain <= 0.7) {
      this.strike = undefined
      return
    }
    this.strike ??= nextStrike(previous, this.index++, rain)
    // Anchor to the exact end of each roll, even across skipped frames.
    while (time >= this.strike.arrival + rollSeconds) {
      this.strike = nextStrike(this.strike.arrival + rollSeconds, this.index++, rain)
    }
    const { time: onset, arrival, strength } = this.strike
    if (time < onset) return
    if (time < arrival) {
      const age = time - onset
      if (!reducedFlash && age < 0.8) {
        this.flash = lightTransmission * strength * Math.exp(-5 * age) * (1 - fade(0.5, 0.8, age))
      }
      return
    }
    const age = time - arrival
    this.crack = strength * Math.exp(-9 * age)
    const echoes = 0.77 + 0.14 * Math.cos(7 * age) + 0.09 * Math.cos(13 * age)
    this.thunder = strength * echoes * Math.exp(-0.72 * age) * (1 - fade(3, rollSeconds, age))
  }
}
