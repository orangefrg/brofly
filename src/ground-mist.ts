import * as T from 'three/webgpu'
import { Fn, If, float, mix, renderGroup, smoothstep, texture, uniform, vec2 } from 'three/tsl'
import { mistAt, mistExtinction, mistPool } from './sky-field.ts'
import { routeLength, routePitch, routeStart, SPAN, terrainAt } from './terrain.ts'
import type { Environment } from './weather.ts'
import type { Quality } from './quality.ts'

// Store elevation and shelter at the terrain vertices. The two height
// bytes decode linearly so hardware filtering works across byte boundaries.
function reliefMap() {
  const width = SPAN / routePitch + 1
  const height = routeLength / routePitch + 1
  const bytes = new Uint8Array(width * height * 4)
  for (let j = 0; j < height; j++) {
    const z = routeStart + j * routePitch
    for (let i = 0; i < width; i++) {
      const x = i * routePitch - SPAN / 2
      const y = terrainAt(x, z)
      const k = 4 * (i + width * j)
      const code = Math.round((y + 16) * 32)
      bytes[k] = code >> 8
      bytes[k + 1] = code & 255
      bytes[k + 2] = Math.round(mistPool(x, z, y) * 255)
    }
  }
  const map = new T.DataTexture(bytes, width, height)
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  return map
}

export function groundMist(noise: T.Texture, offset: T.Vector2, quality: Quality) {
  const map = reliefMap()
  const drift = uniform(offset).setGroup(renderGroup)
  const density = uniform(0).setGroup(renderGroup)
  const depth = uniform(1).setGroup(renderGroup)
  const local = uniform(0).setGroup(renderGroup)
  function sample(p: T.Node<'vec3'>) {
    const uv = p.xz
      .add(vec2(SPAN / 2, -routeStart))
      .div(routePitch)
      .add(0.5)
      .div(vec2(map.image.width, map.image.height))
    const land = texture(map, uv).level(float(0))
    const height = land.rg
      .dot(vec2(256, 1))
      .mul(255 / 32)
      .sub(16)
    const wisp = texture(noise, p.xz.sub(drift).div(vec2(338, 175))).level(float(0)).r
    const falloff = smoothstep(0, depth, p.y.sub(height)).oneMinus()
    return land.b.mul(wisp.mul(0.95).add(0.45)).mul(falloff)
  }
  // Approximate a line integral. Cap the distance represented by either
  // endpoint so a thin foreground wisp cannot hide the entire sky.
  function opticalDepth(eye: T.Node<'vec3'>, p: T.Node<'vec3'>) {
    return Fn(() => {
      const path = float(0).toVar()
      If(density.greaterThan(0), () => {
        const distance = p.sub(eye).length()
        const count = { low: 1, balanced: 2, high: 3, ultra: 5 }[quality]
        const edge = distance.div(2 * (count + 1)).min(92)
        const span = distance.sub(edge.mul(2)).div(count)
        const end = sample(p)
        path.assign(local.add(end).mul(edge))
        for (let i = 1; i <= count; i++) {
          path.addAssign(sample(mix(eye, p, i / (count + 1))).mul(span))
        }
      })
      return path.mul(density)
    })()
  }
  function update(env: Environment, eye: T.Vector3) {
    density.value = env.mist * mistExtinction
    depth.value = env.mistDepth
    local.value = env.mist ? mistAt(eye.x, eye.y, eye.z, env.mistDepth, offset) : 0
  }
  return { opticalDepth, update, dispose: () => map.dispose() }
}
