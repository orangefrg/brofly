import * as T from 'three/webgpu'
import {
  Fn,
  backgroundRotation,
  cameraPosition,
  equirectUV,
  float,
  fog as sceneFog,
  mix,
  normalWorldGeometry,
  pmremTexture,
  positionWorld,
  renderGroup,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { cloudRange, cloudVolume } from './cloud-volume.ts'
import { densityAt } from './cloud-density.ts'
import { groundMist } from './ground-mist.ts'
import { createRainCurtains } from './rain.ts'
import { cloudAt, cloudExtinction, cloudThickness, noiseSize, skyNoise } from './sky-field.ts'
import type { daylightAt } from './daylight.ts'
import type { Quality } from './quality.ts'
import { airDensityAt, extinctionAt, type Environment } from './weather.ts'

type Point = T.Node<'vec3'>
type Scalar = T.Node<'float'>
export type CloudLayer = Pick<
  ReturnType<typeof createSky>,
  | 'map'
  | 'mistOffset'
  | 'shadow'
  | 'direction'
  | 'shadowStrength'
  | 'fill'
  | 'transmittance'
  | 'fogLight'
>

export function createSky(
  scene: T.Scene,
  sky: T.Texture,
  fog: T.FogExp2,
  offset: T.Vector2,
  mistOffset = new T.Vector2(),
  quality: Quality = 'balanced',
) {
  const map = new T.DataTexture(skyNoise, noiseSize, noiseSize, T.RedFormat)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  const drift = uniform(offset).setGroup(renderGroup)
  const horizon = uniform(new T.Vector3()).setGroup(renderGroup)
  const base = uniform(0).setGroup(renderGroup)
  const threshold = uniform(0).setGroup(renderGroup)
  const cover = uniform(0).setGroup(renderGroup)
  const rain = uniform(0).setGroup(renderGroup)
  const extinction = uniform(fog.density).setGroup(renderGroup)
  const immersion = uniform(0).setGroup(renderGroup)
  const fill = uniform(1).setGroup(renderGroup)
  const day = uniform(1).setGroup(renderGroup)
  const dusk = uniform(0).setGroup(renderGroup)
  const flash = uniform(0).setGroup(renderGroup)
  const sun = uniform(new T.Vector3()).setGroup(renderGroup)
  const light = uniform(new T.Vector3()).setGroup(renderGroup)
  const shadowStrength = uniform(1).setGroup(renderGroup)

  const sampleCloud = (p: Point, mip: Scalar) => densityAt(map, drift, base, threshold, p, mip)
  function scatter(p: Point, mip: Scalar) {
    const { density, h, body, grain } = sampleCloud(p, mip)
    // A probe towards the primary light darkens recesses between towers.
    // Use a softer low-frequency approximation on the two layered presets.
    const shadow =
      quality === 'high' || quality === 'ultra'
        ? sampleCloud(p.add(light.mul(85)), mip.add(0.65)).density
        : body.mul(smoothstep(0.35, 0.84, h).oneMinus())
    const detail = texture(
      map,
      p.xz
        .sub(drift)
        .add(p.y.mul(vec2(0.4, -0.28)))
        .div(355),
    ).level(mip).r
    const brightness = h
      .mul(0.44)
      .add(0.45)
      .sub(shadow.mul(0.37))
      .sub(body.sub(0.5).mul(0.41))
      .add(grain.sub(0.5).mul(0.34))
      .add(detail.sub(0.5).mul(0.21))
    return { density, light: brightness.clamp(0, 1) }
  }
  const volume = cloudVolume(quality, base, immersion, scatter)
  const mist = groundMist(map, mistOffset, quality)
  const showers = createRainCurtains(map, offset)
  const layer = volume.image
  const front = layer.b.mul(layer.b).mul(cloudRange)
  const center = layer.a.mul(layer.a).mul(cloudRange)
  const energy = day.mul(0.94).add(0.06)
  const lightning = vec3(0.78, 0.88, 1).mul(flash)
  const gold = mix(vec3(1, 0.92, 0.77), vec3(1, 0.39, 0.13), dusk)
  const tint = mix(vec3(0.4, 0.58, 1), gold, day)
  const horizonLight = horizon.add(lightning.mul(0.74))
  function shadeCloud(ray: Point, brightness: Scalar) {
    const rim = ray.dot(light).clamp(0, 1).pow(9).mul(cover.oneMinus()).mul(0.52)
    const grey = mix(vec3(0.099, 0.136, 0.195), vec3(0.97, 1.03, 1.08), brightness.mul(brightness))
    const lit = grey.mul(mix(vec3(1), tint, dusk.mul(0.58).add(day.oneMinus().mul(0.88))))
    return lit
      .add(tint.mul(rim))
      .mul(energy)
      .add(lightning.mul(brightness.add(0.9)))
  }
  function clearSky(ray: Point, hdr: Point, blur: Scalar) {
    // Suppress the photographed solar disc. Both radiance queries and the
    // backdrop get the same moving sun, lunar disc and twilight gradient.
    const elevation = smoothstep(-0.03, 0.68, ray.y)
    const zenith = mix(vec3(0.005, 0.013, 0.034), vec3(0.075, 0.255, 0.54), day)
    const blue = mix(horizonLight, zenith, elevation)
    const sky = blue.add(hdr.min(1.2).mul(energy).mul(0.13).mul(elevation))
    const facing = ray.dot(sun).clamp(-1, 1)
    const sunset = facing.max(0).pow(4).mul(dusk).mul(elevation.oneMinus())
    const disc = smoothstep(0.99996, 0.999985, facing).mul(15).add(facing.max(0).pow(110).mul(1.4))
    const lunar = smoothstep(0.99992, 0.99996, facing.negate()).add(
      facing.negate().max(0).pow(95).mul(0.06),
    )
    return sky
      .add(gold.mul(sunset.mul(1.45).add(disc.mul(day).mul(blur.oneMinus()))))
      .add(vec3(0.75, 0.84, 1).mul(lunar).mul(day.oneMinus()).mul(blur.oneMinus()))
  }
  // The ray is integrated once, before opaque geometry. Each surface
  // clips the integrated cloud to its own distance. Keep nearby aircraft
  // and houses in front of a deck even when looking down from above.
  const ray = positionWorld.sub(cameraPosition).normalize()
  const distance = positionWorld.sub(cameraPosition).length()
  const localMist = mist.opticalDepth(cameraPosition, positionWorld)
  const shaftTransmission = showers.opacity(ray, distance).oneMinus()
  const fullMass = layer.r.oneMinus().max(1e-7).log().negate().sqrt()
  // Include the local probe on short rays. A grazing ray on Low can
  // travel kilometres before its first coarse sample inside the layer.
  const localMass = distance.min(190).mul(immersion)
  const mass = distance.sub(front).max(0).mul(cloudExtinction).min(fullMass).max(localMass)
  const cloudOpacity = mass.mul(mass).negate().exp().oneMinus()
  const cloudHaze = center.mul(extinction.max(0.00013)).mul(1.3)
  function deck(direction: Point, foregroundMist: Scalar) {
    const color = shadeCloud(direction, layer.g.div(layer.r.max(0.01)))
    // Blend into the horizon before the last grazing samples separate.
    const depth = cloudHaze.add(foregroundMist)
    const haze = depth.mul(depth).negate().exp()
    return mix(horizonLight, color, haze.mul(smoothstep(6900, 13000, center).oneMinus()))
  }
  // Cloud colour needs the same foreground mist on each side of a ridge
  // silhouette. Stop at the cloud rather than sampling terrain behind it.
  const deckMist = (dir: Point) => mist.opticalDepth(cameraPosition, cameraPosition.add(dir.mul(center)))
  const fogLight = mix(horizonLight, deck(ray, deckMist(ray)), cloudOpacity)
  function transmission(thinning: Scalar) {
    const air = extinction.sub(thinning).max(0).mul(distance).add(localMist)
    const depth = air.add(mass)
    return depth.mul(depth).negate().exp().mul(shaftTransmission)
  }
  const transmittance = transmission(float(0))
  scene.fogNode = sceneFog(fogLight, transmittance.oneMinus())
  scene.background = null
  scene.backgroundIntensity = 1
  const view = normalWorldGeometry
  const direction = backgroundRotation.mul(vec4(view, 0)).xyz
  const backdrop = texture(sky, equirectUV(direction)).rgb
  const skyRange = center.max(1800)
  const skyMist = mist.opticalDepth(cameraPosition, cameraPosition.add(view.mul(skyRange)))
  const skyHaze = smoothstep(0, 0.32, view.y).oneMinus().mul(cover).add(skyMist).clamp(0, 1)
  const clearTransmission = skyHaze.oneMinus().mul(showers.opacity(view, skyRange).oneMinus())
  const background = mix(horizonLight, clearSky(view, backdrop, float(0)), clearTransmission)
  const inside = immersion.mul(190)
  const localOpacity = inside.mul(inside).negate().exp().oneMinus()
  scene.backgroundNode = mix(background, deck(view, deckMist(view)), layer.r.max(localOpacity))

  // Reflections use a single roughness-filtered sample in world space.
  // The view-dependent screen buffer must never enter the reflection.
  const hdr = pmremTexture(sky)
  scene.environmentNode = Fn(({ context }) => {
    const lighting = context as { getUV(): Point; getTextureLevel(): Scalar }
    const ray = lighting.getUV()
    const blur = lighting.getTextureLevel()
    const midpoint = base.add(cloudThickness * 0.42)
    const along = midpoint.sub(positionWorld.y).div(ray.y.abs().max(0.025))
    const p = positionWorld.add(ray.mul(along.abs().min(cloudRange)))
    const sample = sampleCloud(vec3(p.x, midpoint, p.z), blur.mul(5))
    // Fade the reflection through the layer as the aircraft crosses its centre.
    const side = midpoint.sub(positionWorld.y).div(35).clamp(-1, 1)
    const intersects = smoothstep(-0.025, 0.04, ray.y.mul(side))
    const alpha = sample.density.mul(intersects)
    const clear = clearSky(ray, hdr, blur)
    return mix(clear, shadeCloud(ray, float(0.72).sub(sample.body.mul(0.58))), alpha).div(0.24)
  })()

  function shadow(p: Point) {
    const travel = base
      .add(cloudThickness * 0.42)
      .sub(p.y)
      .div(light.y.max(0.04))
    const density = sampleCloud(p.add(light.mul(travel)), float(1)).density
    return density.mul(smoothstep(0, 35, travel)).mul(shadowStrength)
  }

  function update(
    env: Environment,
    clock: ReturnType<typeof daylightAt>,
    pulse: number,
    camera: T.PerspectiveCamera,
    renderer: T.WebGPURenderer,
    time: number,
    rainOffset: T.Vector3,
  ) {
    const eye = camera.position
    base.value = env.cloudBase
    threshold.value = env.threshold
    cover.value = env.cover
    rain.value = env.rain
    day.value = clock.daylight
    fill.value = 0.045 + 0.955 * clock.daylight + 1.35 * pulse
    dusk.value = clock.twilight
    flash.value = pulse
    sun.value.copy(clock.sun)
    light.value.copy(clock.direction)
    shadowStrength.value = (1 - env.cover) * clock.direct
    scene.environmentIntensity = 0.34 - 0.09 * env.cover
    fog.color
      .setHex(0xa8bfd8)
      .lerp(storm, env.cover)
      .lerp(sunset, clock.twilight * (1 - env.cover))
      .lerp(night, 1 - clock.daylight)
    horizon.value.set(fog.color.r, fog.color.g, fog.color.b)
    immersion.value =
      cloudExtinction * cloudAt(eye.x, eye.y, eye.z, env.cloudBase, env.threshold, offset)
    extinction.value = airDensityAt(env, eye.x, eye.y, eye.z, offset)
    fog.density = extinctionAt(env, eye.x, eye.y, eye.z, offset, mistOffset)
    mist.update(env, eye)
    showers.update(env, rainOffset)
    volume.draw(renderer, camera, time, offset, env)
  }
  function dispose() {
    scene.backgroundNode?.dispose()
    scene.environmentNode?.dispose()
    scene.fogNode?.dispose()
    volume.dispose()
    mist.dispose()
    map.dispose()
  }
  return {
    map,
    mistOffset,
    drift,
    cover,
    rain,
    extinction,
    fogLight,
    fill,
    transmission,
    transmittance,
    shadow,
    direction: light.value,
    shadowStrength,
    update,
    dispose,
    setDetail: volume.setDetail,
  }
}
const storm = new T.Color(0x98a4b0)
const sunset = new T.Color(0xd5a890)
const night = new T.Color(0x1c2941)
