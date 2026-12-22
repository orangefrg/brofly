import * as T from 'three/webgpu'
import { mix, normalMap, positionLocal, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl'
import { random } from './alpine.ts'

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

export function wetPavement({ markings, apron, grain }: Maps) {
  const film = uniform(0)
  // Local plane coordinates in metres preserve precision at both ends of the route.
  const p = positionLocal.xy
  const stones = texture(grain, p.div(5.12))
  const mottling = texture(grain, p.mul(vec2(0.038, 0.022)))
  const undulations = texture(grain, p.mul(vec2(0.004, 0.001)))
  const pools = mix(undulations.a, mottling.a, 0.13)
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
    const absorption = film.mul(mix(map === apron ? 0.24 : 0.58, 0.06, paint))
    material.colorNode = albedo.mul(brightness).mul(absorption.oneMinus())
    if (map === markings) material.aoNode = film.mul(0.28).mul(paint.oneMinus()).oneMinus()
    const rough = grit.mul(0.12).add(0.87)
    const wet = mix(0.46, 0.21, pools).add(matte).add(paint.mul(0.19))
    material.roughnessNode = mix(rough, wet, film)
    const slopes = mix(stones.rg, mottling.rg, film.mul(0.14))
    material.normalNode = normalMap(vec3(slopes, 1), vec2(mix(0.32, 0.032, film)))
    return material
  }

  return {
    runway: surface(markings, 0),
    apron: surface(apron, 0.32),
    shoulder: surface(null, 0.17),
    setWater(waterMm: number) {
      const depth = T.MathUtils.clamp(waterMm, 0, 4)
      film.value = (1.25 * depth) / (1 + depth)
      return film.value
    },
  }
}
