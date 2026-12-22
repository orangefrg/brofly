import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { validHistory } from '../src/cloud-volume.ts'
import { daylightAt } from '../src/daylight.ts'
import { FlightMotion } from '../src/flight-motion.ts'
import { FlightSim } from '../src/simulation.ts'
import {
  cloudAt,
  cloudScale,
  cloudThickness,
  cloudThreshold,
  mistAt,
  mistPool,
  noiseAt,
  noiseSize,
  skyNoise,
  still,
} from '../src/sky-field.ts'
import { terrainAt } from '../src/terrain.ts'
import { defaultSky, rainAt, Weather } from '../src/weather.ts'

test('sky defaults preserve dry visibility and bound invalid scenario settings', () => {
  const weather = new Weather()
  assert.equal(weather.environment.hour, 17.5)
  assert.equal(weather.environment.cloudCover, 0.35)
  assert.equal(weather.environment.cloudBase, 2200 * 0.3048)
  assert.equal(weather.visibilityAt(0, 2, 0), defaultSky.clearKm)
  weather.configure({
    ...defaultSky,
    hour: 24,
    cloudCover: -1,
    cloudBase: NaN,
    clearKm: 0,
    mist: 2,
    mistDepth: -4,
    humidity: 5,
    reducedFlash: true,
  })
  const env = weather.environment
  assert.equal(env.hour, 0)
  assert.equal(env.cloudCover, 0)
  assert.equal(env.cloudBase, defaultSky.cloudBase)
  assert.equal(env.clearKm, 0.1)
  assert.equal(env.mist, 1)
  assert.equal(env.mistDepth, 1)
  assert.equal(env.humidity, 1)
  assert.ok(env.reducedFlash)
})

test('linking rain thickens and lowers the deck without overwriting manual settings', () => {
  const weather = new Weather()
  const manual = { ...defaultSky, cloudCover: 0.2, cloudBase: 800, humidity: 0, linked: false }
  weather.configure(manual)
  for (const rain of [0, 0.7, 0.71, 1]) {
    weather.rain = rain
    assert.equal(weather.environment.cloudCover, manual.cloudCover)
    assert.equal(weather.environment.cloudBase, manual.cloudBase)
    assert.equal(weather.environment.humidity, 0)
  }
  weather.configure({ ...manual, linked: true, humidity: null })
  const storm = weather.environment
  assert.equal(storm.cloudCover, 1)
  assert.ok(storm.cloudBase < manual.cloudBase)
  assert.equal(storm.waterMm, 4)
  weather.rain = 0.5
  const shower = weather.environment
  assert.ok(shower.cloudBase > storm.cloudBase && shower.cloudBase < manual.cloudBase)
  assert.ok(shower.cloudCover < storm.cloudCover && shower.cloudCover > manual.cloudCover)
  weather.rain = 0
  assert.equal(weather.environment.cloudBase, manual.cloudBase)
  assert.equal(weather.environment.cloudCover, manual.cloudCover)
  assert.ok(weather.environment.humidity < shower.humidity && shower.humidity < storm.humidity)
})

test('the CPU field wraps at the texture seam and cover controls the filled area at mid-deck', () => {
  const half = 0.5 / noiseSize
  assert.equal(noiseAt(half, half), skyNoise[0] / 255)
  assert.equal(noiseAt(-half, half), skyNoise[noiseSize - 1] / 255)
  assert.equal(noiseAt(0, half), (skyNoise[0] + skyNoise[noiseSize - 1]) / 510)
  for (const cover of [0, 0.25, 0.5, 0.75, 1]) {
    const threshold = cloudThreshold(cover)
    const step = cloudScale / 64
    let filled = 0
    for (let x = 0; x < 64; x++) {
      for (let z = 0; z < 64; z++) {
        const density = cloudAt(x * step, 0.4 * cloudThickness, z * step, 0, threshold, still)
        if (density > 0.25) filled++
      }
    }
    assert.ok(Math.abs(filled / (64 * 64) - cover) < 0.05)
    if (cover === 0 || cover === 1) assert.equal(filled, cover * 64 * 64)
  }
})

test('climb through valley mist, rain and cloud reaches clear air with 5% contrast at each reported range', () => {
  const weather = new Weather()
  const base = 200
  weather.configure({
    ...defaultSky,
    cloudBase: base,
    cloudCover: 1,
    linked: false,
    clearKm: 24,
    mist: 1,
    mistDepth: 30,
  })
  weather.rain = 1
  const clouds = { x: 200, y: -23 }
  const mist = { x: 13, y: 71 }
  const at = (y: number) => {
    const sample = weather.sampleEnvironment(0, y, 0, 10, new Vector3(), clouds, mist)
    const km = weather.visibilityAt(0, y, 0, clouds, mist)
    assert.equal(km, sample.visibilityKm)
    assert.ok(Math.abs(Math.exp(-((1000 * km * sample.fogDensity) ** 2)) - 0.05) < 1e-10)
    return km
  }
  const runway = at(2)
  const rain = at(30)
  assert.ok(runway < rain && rain < 2)
  assert.equal(at(base), rain)
  assert.ok(at(base + cloudThickness / 2) < 0.15)
  assert.equal(at(base + cloudThickness), 24)
  assert.equal(at(base + cloudThickness + 100), 24)
  assert.equal(at(2), runway)
})

test('changing mist cannot move the rain cutoff in linked or manual weather', () => {
  const weather = new Weather()
  weather.rain = 1
  for (const linked of [true, false]) {
    const settings = { ...defaultSky, linked, cloudBase: 800, cloudCover: 1 }
    weather.configure(settings)
    const base = weather.environment.cloudBase
    const profile = () =>
      [10, 45, 90, 160, base, base + 90, base + cloudThickness].map((y) =>
        rainAt(weather.environment, 0, y, 0),
      )
    const dryAir = profile()
    assert.deepEqual(dryAir, [1, 1, 1, 1, 1, 1, 0])
    for (const mistDepth of [1, 45, 200]) {
      weather.configure({ ...settings, mist: 1, mistDepth })
      assert.deepEqual(profile(), dryAir)
    }
  }
})

test('rain follows the moving local cloud top, including thinner parts of a broken deck', () => {
  const weather = new Weather()
  weather.rain = 1
  weather.configure({ ...defaultSky, linked: false, cloudBase: 200, cloudCover: 0.6 })
  const env = weather.environment
  const y = env.cloudBase + 0.78 * cloudThickness
  const amounts = []
  for (let x = 0; x < cloudScale; x += 100) {
    for (let z = 0; z < cloudScale; z += 100) {
      const amount = rainAt(env, x, y, z)
      assert.equal(rainAt(env, x + 132, y, z - 410, { x: 132, y: -410 }), amount)
      amounts.push(amount)
    }
  }
  assert.ok(amounts.includes(0) && Math.max(...amounts) > 0.5)
})

test('mist pools in hollows, on steep slopes and over the river, with depth measured from terrain', () => {
  const pool = (x: number, z: number) => mistPool(x, z, terrainAt(x, z))
  // An exposed crest, a nearby bowl and a steep hillside on the eastern flank.
  const crest = pool(4328, 5320)
  assert.ok(pool(4072, 1960) > crest)
  assert.ok(pool(4392, 4552) > crest)
  assert.ok(pool(0, 1010) > pool(0, 0))
  for (const [x, z] of [
    [0, 1010],
    [4072, 1960],
    [4392, 4552],
  ]) {
    const sample = (height: number) => mistAt(x, terrainAt(x, z) + height, z, 40, still)
    assert.ok(sample(0) > sample(20) && sample(20) > 0)
    assert.equal(sample(40), 0)
  }
})

test('clouds and runway wisps retain their phase as the wind turns, then move at their own altitude', () => {
  const sim = new FlightSim()
  const motion = new FlightMotion()
  sim.weather.configure({ ...defaultSky, cloudCover: 0.5, cloudBase: 100, mist: 1 })
  const { cloudBase, threshold, mistDepth } = sim.weather.environment
  const height = cloudBase + 0.4 * cloudThickness
  const deck = (x: number, z: number) => cloudAt(x, height, z, cloudBase, threshold, motion.clouds)
  const wisp = (x: number, z: number) => mistAt(x, 2, z, mistDepth, motion.mist)
  const cloud = deck(0, 900)
  const mist = wisp(0, 0)
  const range = sim.weather.visibilityAt(0, height, 900)
  assert.ok(cloud > 0 && cloud < 1)
  sim.wind.set(5, 0, 2)
  motion.advance(sim, 10)
  assert.equal(deck(50, 920), cloud)
  assert.equal(wisp(50, 20), mist)
  sim.wind.set(-8, 0, 3)
  sim.weather.gusts = 0.8
  motion.advance(sim, 0)
  assert.equal(deck(50, 920), cloud)
  assert.equal(wisp(50, 20), mist)
  assert.equal(sim.weather.visibilityAt(50, height, 920, motion.clouds, motion.mist), range)
  const { x, z } = sim.position
  const drift = (height: number) => {
    const wind = sim.weather.sample(x, height, z, 11, sim.wind, new Vector3())
    return [50 + wind.x, 20 + wind.z]
  }
  motion.advance(sim, 1)
  assert.deepEqual(motion.clouds.toArray(), drift(cloudBase))
  assert.deepEqual(motion.mist.toArray(), drift(terrainAt(x, z) + 5))
  assert.notDeepEqual(motion.clouds, motion.mist)
})

test('the sky clock wraps at midnight and hands the shadow direction from sun to moon at dusk', () => {
  const day = daylightAt(12, 0)
  const night = daylightAt(23.75, 900)
  assert.deepEqual(night, daylightAt(0, 0))
  assert.equal(day.daylight, 1)
  assert.equal(night.daylight, 0)
  assert.ok(day.direction.dot(day.sun) > 0.999)
  assert.ok(night.direction.dot(night.sun) < -0.999)
  assert.ok(night.direct > 0 && night.direct < day.direct)
  assert.ok(daylightAt(9, 0).sun.x > 0 && daylightAt(15, 0).sun.x < 0)
  const dusk = daylightAt(17.5, 1800)
  assert.ok(dusk.twilight > 0 && dusk.direct < 1e-8)
  assert.ok(dusk.direction.y > 0)
})

test('cloud history rejects rapid rolls, camera jumps, frame gaps, pauses and backwards seeks', () => {
  assert.ok(validHistory(1 / 30, 0.02, 3))
  assert.ok(!validHistory(1 / 30, Math.PI / 12, 3))
  assert.ok(!validHistory(1 / 30, 0.02, 30))
  for (const dt of [0, -1, 0.5]) assert.ok(!validHistory(dt, 0, 0))
})
