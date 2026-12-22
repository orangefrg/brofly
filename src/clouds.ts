import * as T from 'three/webgpu'
import {
  Fn,
  backgroundRotation,
  cameraPosition,
  densityFogFactor,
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
import { clamp, ease } from './flight.ts'
import { rng } from './terrain.ts'
import type { Environment } from './weather.ts'

// Periodic value noise, shared by the sky, image-based lighting and ground.
// Bake once. Motion changes only the world-space sample origin.
function densityTexture() {
  const size = 256
  const rand = rng(419)
  const field = new Float32Array(size * size)
  let gain = 0.65
  for (let n = 4; n <= size; n *= 2) {
    const grid = Float32Array.from({ length: n * n }, rand)
    const at = (x: number, z: number) => grid[(x % n) + (z % n) * n]
    for (let j = 0; j < size; j++) {
      const z = (j * n) / size
      const b = Math.floor(z)
      const v = ease(z - b)
      for (let i = 0; i < size; i++) {
        const x = (i * n) / size
        const a = Math.floor(x)
        const u = ease(x - a)
        const top = at(a, b) * (1 - u) + at(a + 1, b) * u
        const bottom = at(a, b + 1) * (1 - u) + at(a + 1, b + 1) * u
        field[i + j * size] += gain * (top * (1 - v) + bottom * v - 0.5)
      }
    }
    gain *= 0.59
  }
  const map = new T.DataTexture(
    Uint8Array.from(field, (x) => 255 * clamp(x + 0.5)),
    size,
    size,
    T.RedFormat,
  )
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

export type CloudLayer = { map: T.DataTexture; offset: T.Vector2 }

export function createSky(scene: T.Scene, sky: T.Texture, fog: T.FogExp2, offset: T.Vector2) {
  const map = densityTexture()
  // Shared per-render uniforms also refresh on static instanced trees
  // when switching weather with a fixed camera.
  const drift = uniform(offset).setGroup(renderGroup)
  const horizon = uniform(fog.color).setGroup(renderGroup)
  const cover = uniform(0).setGroup(renderGroup)
  const extinction = uniform(fog.density).setGroup(renderGroup)
  // The same lookup is used for a sky ray and a reflected ray. Foreshorten
  // the deck near the horizon, where haze hides the finite projection.
  function clouds(ray: T.Node<'vec3'>, blur: T.Node<'float'>) {
    const altitude = ray.y.max(0)
    const height = float(680).sub(cameraPosition.y).max(220)
    const projection = ray.xz.div(altitude.add(0.14)).sub(vec2(1.06, -2.51))
    const uv = cameraPosition.xz.sub(drift).add(projection.mul(height)).div(1600)
    const density = texture(map, uv).level(blur.mul(6)).r
    const depth = smoothstep(0.018, 0.29, altitude)
    const light = vec3(0.36, 0.43, 0.54).mul(float(1.31).sub(density.mul(1.14)))
    const deck = mix(horizon, light, depth)
    const broken = smoothstep(0.43, 0.77, density).mul(depth).mul(0.38)
    return { deck, broken }
  }

  function shade(ray: T.Node<'vec3'>, clear: T.Node<'vec3'>, blur: T.Node<'float'>) {
    const { deck, broken } = clouds(ray, blur)
    // Attenuate even the HDR solar disc before fading through the rain.
    const filtered = clear.div(clear.mul(cover).mul(2.5).add(1))
    const haze = smoothstep(0.02, 0.6, cover).mul(smoothstep(0.1, 0.43, ray.y).oneMinus())
    return mix(filtered, deck, mix(broken, 1, cover.max(haze)))
  }

  scene.background = null
  scene.backgroundIntensity = 1
  const direction = backgroundRotation.mul(vec4(normalWorldGeometry, 0)).xyz
  const backdrop = texture(sky, equirectUV(direction)).rgb
  scene.backgroundNode = shade(normalWorldGeometry, backdrop.mul(0.24), float(0))
  // A completely obscured hill must disappear into the same cloud deck
  // as the sky beyond it, including when looking up from the valley floor.
  const ray = positionWorld.sub(cameraPosition).normalize()
  const fogLight = mix(horizon, clouds(ray, float(0)).deck, smoothstep(0.02, 0.6, cover))
  scene.fogNode = sceneFog(fogLight, densityFogFactor(extinction))
  // Three supplies a different world direction and roughness for each
  // radiance/irradiance query. Keep the clear HDR prefiltered by Three.
  const hdr = pmremTexture(sky)
  scene.environmentNode = Fn(({ context }) => {
    const lighting = context as {
      getUV(): T.Node<'vec3'>
      getTextureLevel(): T.Node<'float'>
    }
    return shade(lighting.getUV(), hdr.mul(0.24), lighting.getTextureLevel()).div(0.24)
  })()

  function update(env: Environment) {
    cover.value = env.cover
    scene.environmentIntensity = 0.4 - 0.1 * env.cover
    fog.color.setHex(0x919aaa).lerp(storm, env.cover)
    extinction.value = fog.density = env.fogDensity
  }
  function dispose() {
    scene.backgroundNode?.dispose()
    scene.environmentNode?.dispose()
    scene.fogNode?.dispose()
    map.dispose()
  }
  return { map, offset, update, dispose }
}
const storm = new T.Color(0x98a4b0)
