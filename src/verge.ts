import * as T from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  cos,
  float,
  mix,
  positionGeometry,
  sin,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { QualityProfile } from './quality.ts'
import type { FlightSim } from './simulation.ts'
import { angle, bridgeX, bridgeZ, fade, rng, terrainAt, WATER } from './terrain.ts'
import type { Wake } from './wake.ts'

// World-locked texels shared by the grass vertices and the river shader.
// RG is horizontal wind including wake, B the strength of the wake alone.
// A zero border on B prevents clamp-to-edge extending a trail downriver.
const side = 40
const pitch = 1.5
export function surfaceAir() {
  const data = new Uint8ClampedArray(side * side * 4)
  const map = new T.DataTexture(new Uint8Array(data.buffer), side, side)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const center = uniform(new T.Vector2())
  const wind = new T.Vector3()
  const flow = new T.Vector3()
  const time = uniform(0)
  const rain = uniform(0)
  let active = false
  function update(t: number, sim: FlightSim, wake: Wake, nearGrass: boolean) {
    time.value = t
    rain.value = sim.weather.rain
    if (!nearGrass && !wake.active) {
      if (active) {
        data.fill(0)
        map.needsUpdate = true
        active = false
      }
      return
    }
    active = true
    const x0 = pitch * Math.round(sim.position.x / pitch)
    const z0 = pitch * Math.round(sim.position.z / pitch)
    center.value.set(x0, z0)
    for (let j = 0, k = 0; j < side; j++) {
      const z = z0 + (j + 0.5 - side / 2) * pitch
      for (let i = 0; i < side; i++, k += 4) {
        const x = x0 + (i + 0.5 - side / 2) * pitch
        sim.weather.sample(x, terrainAt(x, z) + 0.25, z, t, sim.wind, wind)
        if (wake.active && i && j && i < side - 1 && j < side - 1) {
          wake.sample(x, z, flow)
          const edge = fade(0, 4, Math.min(i, j, side - 1 - i, side - 1 - j))
          flow.multiplyScalar(edge)
          wind.add(flow)
          data[k + 2] = flow.length() * 18
        } else data[k + 2] = 0
        data[k] = 128 + 6 * wind.x
        data[k + 1] = 128 + 6 * wind.z
      }
    }
    map.needsUpdate = true
  }
  function at(xz: T.Node<'vec2'>) {
    return texture(
      map,
      xz
        .sub(center)
        .div(side * pitch)
        .add(0.5),
    ).level(float(0))
  }
  return { map, time, rain, update, at }
}
export type SurfaceAir = ReturnType<typeof surfaceAir>

// Grass never grows through either runway, the shoulder, apron or bridge road.
// Enhance the margins and overrun without increasing density over whole fields.
function grassAt(x: number, z: number) {
  const dz = z > 10000 ? z - 20000 : z
  const lateral = Math.abs(x) - 19
  const along = Math.abs(dz + 550) - 550
  if (lateral < 0.18 && along < 0.18) return 0
  if (x > 18.8 && x < 79.2 && dz > -482 && dz < -208) return 0
  if (Math.abs(x - 42) < 4.5 && Math.abs(dz + 191) < 4.5) return 0
  if (
    Math.abs(x - bridgeX) < 950 &&
    Math.abs((z - bridgeZ) * Math.cos(angle) - (x - bridgeX) * Math.sin(angle)) < 8
  )
    return 0
  return Math.max(lateral, along) < 5 ? 3 : 1
}

const cell = 12
export function grassPatch(profile: QualityProfile) {
  const radius = { low: 4, balanced: 5, high: 6, ultra: 7 }[profile.id]
  const count = { low: 44, balanced: 64, high: 80, ultra: 96 }[profile.id]
  const roots = new T.InstancedBufferAttribute(
    new Float32Array((2 * radius + 1) ** 2 * count * 3 * 4),
    4,
  )
  roots.setUsage(T.DynamicDrawUsage)
  let cx = Infinity,
    cz = Infinity,
    total = 0
  function update(eye: T.Vector3) {
    const ix = Math.floor(eye.x / cell),
      iz = Math.floor(eye.z / cell)
    if (ix === cx && iz === cz) return total
    cx = ix
    cz = iz
    total = 0
    // Seed by cell so the overlapping clumps stay put when the patch moves.
    for (let i = cx - radius; i <= cx + radius; i++) {
      for (let j = cz - radius; j <= cz + radius; j++) {
        const random = rng(Math.imul(i, 73856093) ^ Math.imul(j, 19349663))
        const nearStrip = Math.abs(i + 0.5) * cell < 25 + cell / 2
        const samples = nearStrip ? 3 * count : count
        for (let n = 0; n < samples; n++) {
          const x = (i + random()) * cell,
            z = (j + random()) * cell
          const height = 0.2 + 0.18 * random()
          if (n >= grassAt(x, z) * count) continue
          const y = terrainAt(x, z)
          if (y <= WATER) continue
          const sedge = 1 - fade(0.55, 2, y - WATER)
          roots.setXYZW(total++, x, y - 0.035, z, height * (1 + sedge * 1.75))
        }
      }
    }
    roots.needsUpdate = true
    return total
  }
  return { roots, range: radius * cell, update }
}

// Keep coverage separate from pigment. Transparent black texels in the
// mip chain would otherwise darken narrow leaves as the view pulls back.
function blades() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const ctx = c.getContext('2d')!
  const random = rng(3771)
  ctx.fillStyle = '#fff'
  for (let i = 0; i < 90; i++) {
    const x = 47 + random() * 162
    const dx = (x - 128) * 0.27 + (random() - 0.5) * 51
    const tip = 98 - random() * 96 * (1 - Math.abs(x - 128) / 152)
    const width = 2 + 2 * random()
    ctx.beginPath()
    ctx.moveTo(x - width, 128)
    ctx.quadraticCurveTo(x - width + dx * 0.18, tip + 26, x + dx, tip)
    ctx.quadraticCurveTo(x + width + dx * 0.18, tip + 26, x + width, 128)
    ctx.fill()
  }
  return new T.CanvasTexture(c)
}

export function verge(profile: QualityProfile, air: SurfaceAir) {
  const patch = grassPatch(profile)
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('root', patch.roots)
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [
        // Stagger two smaller fans instead of intersecting them in an X.
        -0.45, 0, -0.32, 0.28, 0, -0.06, 0.37, 1, -0.06, -0.54, 0.83, -0.32, -0.22, 0, 0.37, 0.38, 0,
        0.02, 0.47, 0.88, 0.02, -0.31, 1, 0.37,
      ],
      3,
    ),
  )
  g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2))
  g.setAttribute('normal', new T.Float32BufferAttribute(Array(8).fill([0, 1, 0]).flat(), 3))
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  const map = blades()
  const m = new T.MeshLambertNodeMaterial({
    map,
    alphaTest: 0.27,
    alphaToCoverage: profile.id === 'high' || profile.id === 'ultra',
    side: T.DoubleSide,
  })
  const root = attribute('root', 'vec4')
  const phase = root.w.mul(112)
  const xz = positionGeometry.xz
    .mul(cos(phase))
    .add(positionGeometry.zx.mul(vec2(1, -1)).mul(sin(phase)))
  const flow = air.at(root.xz)
  const wind = flow.rg.mul(255).sub(128).div(6)
  const gust = sin(air.time.mul(5).add(root.x.mul(0.7)).add(root.z).add(phase.mul(0.08)))
  const flutter = sin(air.time.mul(12).sub(root.z.mul(2.7)).add(phase)).mul(flow.b)
  const lean = wind.mul(gust.mul(0.22).add(flutter.mul(0.26)).add(1)).div(wind.length().add(8))
  const extent = root.xyz.sub(cameraPosition).length()
  const fadeOut = smoothstep(patch.range * 0.7, patch.range, extent).oneMinus()
  const h = root.w.mul(positionGeometry.y).mul(fadeOut)
  const tip = xz.add(lean.add(vec2(flutter.mul(0.28), 0)).mul(h))
  const upright = lean.dot(lean).mul(0.7).add(air.rain.mul(0.13)).oneMinus().max(0.21)
  m.positionNode = root.xyz.add(vec3(tip.x, h.mul(upright), tip.y))
  // The cards represent a canopy lit from above, regardless of their yaw.
  m.normalNode = transformNormalToView(vec3(0, 1, 0))
  const light = varying(sin(phase).mul(0.14).add(1).sub(air.rain.mul(0.2)).add(flutter.mul(0.19)))
  const pigment = mix(vec3(0.12, 0.16, 0.045), vec3(0.51, 0.57, 0.17), uv().y)
  m.colorNode = vec4(pigment.mul(light), texture(map).a)
  const mesh = new T.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.receiveShadow = true
  mesh.visible = false
  mesh.name = 'Windblown grass'
  function update(eye: T.Vector3) {
    const nearby = eye.y - terrainAt(eye.x, eye.z) < patch.range
    g.instanceCount = nearby ? patch.update(eye) : 0
    mesh.visible = g.instanceCount > 0
    return mesh.visible
  }
  return { mesh, update }
}
