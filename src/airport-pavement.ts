import * as T from 'three/webgpu'
import {
  cameraPosition,
  positionWorld,
  mix,
  normalMap,
  positionLocal,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import type { GroundFilm } from './film.ts'
import type { RainLight } from './rain.ts'
import { random } from './alpine.ts'
import { runoffRelief } from './wet-ground.ts'

// RG encodes independent slopes, B the exposed stone. Blur the same noise
// into A to get a seamless, low-frequency film mask without blocky edges.
export function aggregate() {
  const rand = random(32867)
  const pixels = Uint8Array.from({ length: 256 * 256 * 4 }, () => rand() * 256)
  const at = (x: number, y: number) => pixels[((x & 255) + 256 * (y & 255)) * 4 + 2]
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      let sum = 0
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) sum += at(x + i, y + j) * (i ? 1 : 2) * (j ? 1 : 2)
      pixels[(y * 256 + x) * 4 + 3] = sum / 16
    }
  }
  const grain = new T.DataTexture(pixels, 256, 256)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.magFilter = T.LinearFilter
  grain.minFilter = T.LinearMipmapLinearFilter
  grain.generateMipmaps = true
  grain.anisotropy = 4
  grain.needsUpdate = true
  return grain
}

type Maps = { markings: T.Texture; apron: T.Texture; grain: T.Texture }

// Match pavementAt in film.ts at the fragment, including where the lamp
// image falls. Filtering a coarse depth texture fills in small dry patches
// and moves the edges of pools away from the corresponding contact points.
function pavementFilm() {
  const state = uniform(new T.Vector4(0, 0, 0, 0))
  const time = uniform(0)
  const p = positionWorld.xz
  const side = p.x.abs()
  const gutter = smoothstep(0.35, 2, side.sub(18).abs()).oneMinus()
  const along = sin(p.y.mul(Math.PI / 24))
  const fall = p.x.mul(1.8).clamp(-1, 1).mul(p.x.greaterThan(18).select(-1, 1))
  const rough = sin(p.dot(vec2(0.74, 0.31)))
    .mul(0.48)
    .add(sin(p.dot(vec2(1.53, -0.54))).mul(0.35))
    .add(sin(p.dot(vec2(0.27, 1.3))).mul(0.17))
  const hollow = rough
    .add(sin(p.dot(vec2(0.31, -0.18))).mul(0.4))
    .add(
      sin(p.dot(vec2(3, 2.6)))
        .mul(sin(p.dot(vec2(1.37, -4.53))))
        .mul(0.16),
    )
    .add(sin(p.dot(vec2(9, -13.67))).mul(0.07))
  const sheet = smoothstep(5, 17, side).mul(-0.08).add(0.96).add(rough.mul(0.14)).add(gutter.mul(0.4))
  const lip = gutter.max(hollow.mul(-1.1).add(1.36).clamp(0, 1)).mul(2)
  const pool = state.z.sub(lip).max(0)
  const depth = state.x.add(sheet.mul(state.y)).add(pool)
  const film = depth.mul(1.25).div(depth.add(1)).min(1)
  const velocity = vec2(
    fall.mul(gutter.oneMinus()).mul(rough.mul(-0.16).add(0.76)),
    gutter.negate().mul(along.mul(4).clamp(-1, 1)),
  ).mul(pool.greaterThan(0).select(0, state.w))
  function setWater(t: number, water: GroundFilm | number) {
    const { base, sheet, level, speed } =
      typeof water === 'number'
        ? { base: T.MathUtils.clamp(water, 0, 4), sheet: 0, level: 0, speed: 0 }
        : water.pavement
    time.value = t
    state.value.set(base, sheet, level, speed)
    // Bound the brightest possible pixel in the instanced lamp batch.
    const peak = base + 1.5 * sheet + level
    const gain = Math.min(1, (1.25 * peak) / (1 + peak))
    return level > 0 ? Math.sqrt(gain) : gain
  }
  return { film, pool: smoothstep(0, 0.38, pool), velocity, time, setWater }
}

export function wetPavement({ markings, apron, grain }: Maps, light?: RainLight) {
  const { film, pool, velocity, time, setWater } = pavementFilm()
  // Local plane coordinates in metres preserve precision at both ends of the route.
  const p = positionLocal.xy
  const stones = texture(grain, p.div(5.12))
  const mottling = texture(grain, p.mul(vec2(0.038, 0.022)))
  const runoff = runoffRelief(grain, positionWorld.xz, velocity, time)
  // Tangent Y on these rotated planes points towards world -Z.
  const streaks = runoff.mul(vec2(0.055, -0.055))
  const grit = stones.b.sub(0.5)
  const grainContrast = grit.mul(0.74).add(mottling.b.sub(0.5).mul(0.22))
  const brightness = grainContrast.mul(mix(1, 0.45, film)).add(1)

  function surface(map: T.Texture | null, matte: number) {
    // Bind the maps on the material as well, so world disposal owns them.
    const material = new T.MeshStandardNodeMaterial({ map, normalMap: grain })
    const base = map ? texture(map, uv()).rgb : vec3(0.103, 0.112, 0.117)
    const paint = smoothstep(0.15, 0.53, base.r)
    const chipped = smoothstep(0.73, 0.89, stones.b.add(mottling.b.mul(0.19))).mul(paint)
    const albedo = mix(base, vec3(0.06), chipped.mul(0.48))
    // A continuous film absorbs the diffuse return and fills the pores.
    // Painted markings retain more diffuse contrast under glancing light.
    const absorption = film.mul(mix(map === apron ? 0.24 : 0.58, 0.06, paint)).add(pool.mul(0.08))
    material.colorNode = albedo.mul(brightness).mul(absorption.oneMinus())
    if (light) {
      // The warm beam visible in heavy rain also lands on wet markings.
      const beam = light.beam(positionWorld.sub(cameraPosition))
      material.emissiveNode = albedo
        .mul(vec3(0.74, 0.64, 0.46))
        .mul(beam)
        .mul(grainContrast.add(1))
    }
    if (map === markings) material.aoNode = film.mul(0.28).mul(paint.oneMinus()).oneMinus()
    const rough = grit.mul(0.12).add(0.87)
    const wet = mix(0.46, 0.21, mottling.a).add(matte).add(paint.mul(0.19))
    // Water trapped below a lip keeps a smooth, stationary surface after
    // the moving sheet has drained. Paint remains visible under the film.
    material.roughnessNode = mix(mix(rough, wet, film), paint.mul(0.09).add(0.095), pool)
    const slopes = mix(stones.rg, mottling.rg, film.mul(0.14))
    const relief = slopes.sub(0.5).mul(mix(mix(0.32, 0.032, film), 0.009, pool))
    material.normalNode = normalMap(vec3(relief.add(streaks).add(0.5), 1))
    return material
  }

  return {
    runway: surface(markings, 0),
    apron: surface(apron, 0.32),
    shoulder: surface(null, 0.17),
    reflection: mix(film, film.sqrt(), pool),
    setWater,
  }
}
