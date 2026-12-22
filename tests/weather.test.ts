import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { terrainAt } from '../src/terrain.ts'
import { Weather, planingDepthMm, visibilityKm, type WeatherMode } from '../src/weather.ts'

const ambient = new Vector3(0, 0, 1.5)

test('local environment matches solver wind and blends lighting through 80% rain', () => {
  const field = new Weather()
  field.mode = 'valley'
  field.gusts = 0.6
  const wind = field.sample(0, 90, 1500, 45, ambient, new Vector3())
  const read = (rain: number) => {
    field.rain = rain
    const sample = field.sampleEnvironment(0, 90, 1500, 45, ambient)
    assert.deepEqual(sample.wind, wind)
    assert.equal(sample.waterMm, field.waterMm)
    assert.equal(sample.visibilityKm, visibilityKm(rain))
    assert.ok(sample.humidity > 0 && sample.humidity <= 1)
    return sample
  }
  const dry = read(0)
  const wet = read(1)
  assert.ok(wet.direct < dry.direct && wet.ambient > dry.ambient && wet.humidity > dry.humidity)
  const before = read(0.7999)
  const after = read(0.8001)
  for (const key of ['direct', 'ambient', 'cover', 'exposure', 'cloudCover', 'threshold'] as const) {
    assert.ok(Math.abs(before[key] - after[key]) < 0.001)
  }
  assert.ok(Math.abs(before.cloudBase - after.cloudBase) < 0.15)
  assert.ok(Math.abs(before.fogDensity - after.fogDensity) < 0.000001)
  assert.ok(Math.abs(before.visibilityKm - after.visibilityKm) < 0.001)
})

test('rain shortens visibility and deepens runway water independently of each wind preset', () => {
  const field = new Weather()
  field.gusts = 0.3
  field.turbulence = 0.4
  const wind = () => field.sample(0, 90, 1500, 45, ambient, new Vector3())
  for (const mode of ['steady', 'valley', 'microburst'] as const) {
    field.mode = mode
    field.rain = 0
    const dry = wind()
    assert.equal(field.waterMm, 0)
    assert.equal(field.fogDensity, 0.000165)
    let range = visibilityKm(0)
    for (const rain of [0.25, 0.5, 0.75, 1]) {
      field.rain = rain
      const distance = visibilityKm(rain)
      assert.ok(distance < range && distance > 1)
      assert.ok(Math.abs(Math.exp(-((distance * 1000 * field.fogDensity) ** 2)) - 0.05) < 1e-6)
      assert.ok(field.waterMm > 0 && field.waterMm > planingDepthMm === (rain === 1))
      assert.deepEqual(wind(), dry)
      range = distance
    }
  }
})

function sample(mode: WeatherMode, x: number, agl: number, z: number, time: number, wind = ambient) {
  const field = new Weather()
  field.mode = mode
  return field.sample(x, terrainAt(x, z) + agl, z, time, wind, new Vector3())
}

test('steady is an exact pass-through, including crosswind and vertical wind', () => {
  const field = new Weather()
  const wind = new Vector3(-4, 0.25, 8)
  const scratch = new Vector3()
  assert.equal(field.sample(0, 90, 1500, 45, wind, scratch), scratch)
  assert.deepEqual(scratch, wind)
  field.mode = 'microburst'
  field.sample(0, 90, 1500, 45, wind, scratch)
  assert.deepEqual(wind, new Vector3(-4, 0.25, 8))
  assert.deepEqual(field.sample(0, 2200, 1500, 45, wind, scratch), wind)
})

test('gusts and turbulence scale independently on top of each weather mode', () => {
  const field = new Weather()
  const read = (gusts: number, turbulence: number) => {
    field.gusts = gusts
    field.turbulence = turbulence
    return field.sample(0, 90, 1500, 45, ambient, new Vector3())
  }
  for (const mode of ['steady', 'valley', 'microburst'] as const) {
    field.mode = mode
    // Directly on the microburst axis there is no radial outflow.
    const baseline = read(0, 0)
    assert.equal(baseline.x, ambient.x)
    assert.equal(baseline.z, ambient.z)
    const gust = read(1, 0).sub(baseline)
    const eddy = read(0, 1).sub(baseline)
    assert.ok(gust.length() > 1 && eddy.length() > 0.1)
    const expected = baseline.addScaledVector(gust, 0.25).addScaledVector(eddy, 0.75)
    assert.ok(read(0.25, 0.75).distanceTo(expected) < 1e-10)
  }
})

test('broad gusts move together across the wings while eddies load each wing differently', () => {
  const field = new Weather()
  const at = (x: number, time = 5) => field.sample(x, 240, 6700, time, ambient, new Vector3())
  field.gusts = 1
  assert.ok(at(-5).distanceTo(at(5)) < 1)
  assert.ok(at(0).distanceTo(at(0, 15)) > 2)

  field.gusts = 0
  field.turbulence = 1
  const left = at(-5)
  const right = at(5)
  assert.ok(Math.abs(left.y - right.y) > 1)
  assert.ok(at(-5, 15).distanceTo(left) > 0.3)
  assert.deepEqual(at(5), right)
  assert.deepEqual(at(-5), left)
})

test('maximum variation stays bounded and does not blow through the ground', () => {
  const field = new Weather()
  field.turbulence = field.gusts = 1
  const wind = new Vector3()
  for (let t = 0; t < 60; t += 0.25) {
    const z = 3000 - 40 * t
    const ground = terrainAt(0, z)
    field.sample(0, ground, z, t, ambient, wind)
    assert.equal(wind.y, 0)
    field.sample(0, ground + 110, z, t, ambient, wind)
    assert.ok(Math.abs(wind.y) < 3.4 && wind.distanceTo(ambient) < 10.5)
  }
})

test('reversing the wind swaps updrafts and downdrafts on opposite slopes of the pass', () => {
  for (const direction of [-1, 1]) {
    const wind = new Vector3(0, 0, 6 * direction)
    const north = sample('valley', 0, 110, 8850, 45, wind)
    const south = sample('valley', 0, 110, 11100, 45, wind)
    assert.ok(north.y * direction > 1)
    assert.ok(south.y * direction < -1)
  }
})

test('warm field lift is surrounded by sink and fades at ground level, river air sinks', () => {
  const calm = new Vector3()
  const thermal = (z: number) => sample('valley', -25, 125, z, 0, calm).y
  assert.ok(thermal(5700) > 1.5)
  assert.ok(thermal(5700 + 255 * Math.SQRT2) < 0)
  assert.equal(sample('valley', -25, 0, 5700, 0, calm).y, 0)
  assert.ok(sample('valley', 0, 95, 1010, 0, calm).y < -0.2)
})

test('a microburst turns downward flow into a radial jet peaking near the surface', () => {
  function cell(x: number, h: number, z: number, t = 45) {
    return sample('microburst', x, h, z, t).sub(sample('valley', x, h, z, t))
  }
  assert.ok(cell(0, 160, 1500).y < -8)
  assert.equal(cell(0, 0, 1500).y, 0)
  assert.ok(cell(0, 160, 1500, 100).y > cell(0, 160, 1500).y + 1)
  for (const sign of [-1, 1]) {
    const x = sign * 335
    const peak = cell(x, 38, 1500)
    assert.ok(peak.x * sign > 9)
    assert.ok(Math.abs(peak.z) < 1e-6)
    assert.ok(Math.abs(cell(x, 160, 1500).x) < 3)
    assert.ok(Math.abs(cell(x, 5, 1500).x) < 5)
    assert.ok(cell(x, 38, 1500).x * sign > cell(x * 3, 38, 1500).x * sign)
  }
  assert.equal(cell(0, 50, 10000).length(), 0)
})

test('the practice glide crosses headwind, downdraft and tailwind in order', () => {
  const field = new Weather()
  field.mode = 'microburst'
  const crossing = (z: number) =>
    field.sample(0, (z + 165) * 0.0524 + 1.35, z, (3000 - z) / 32, ambient, new Vector3())
  assert.ok(crossing(1850).z > 5)
  assert.ok(crossing(1500).y < -5)
  assert.ok(crossing(1165).z < -5)
  assert.ok(crossing(0).distanceTo(ambient) < 0.5)
})
