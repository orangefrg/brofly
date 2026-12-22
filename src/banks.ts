import * as T from 'three/webgpu'
import {
  attribute,
  cos,
  float,
  mix,
  positionGeometry,
  positionLocal,
  sin,
  smoothstep,
  transformNormalToView,
  uniform,
  varying,
  vec2,
  vec3,
} from 'three/tsl'
import type { QualityProfile } from './quality.ts'
import { instanceStream, instanceTiles } from './scenery.ts'
import { shoreline, layout, pond, rng, routeLength, routeStart, terrainAt, WATER } from './terrain.ts'
import type { SurfaceAir } from './verge.ts'
import { wetness } from './wet-ground.ts'

// Clumps follow the triangulated waterline on both reaches. One independent
// seed per layer keeps density settings from moving any solid outcrop.
export function bankCover(reeds: boolean) {
  return instanceTiles((add) => {
    const random = rng(reeds ? 323 : 1454)
    function plant(x: number, z: number) {
      const y = terrainAt(x, z)
      if (y <= WATER || y > WATER + (reeds ? 1.15 : 1.95)) return
      const size = reeds ? 0.72 + random() * 0.86 : 0.08 + random() ** 2 * 0.32
      add(x, y - (reeds ? 0.04 : size * 0.21), z, size)
    }
    for (const side of [-1, 1]) {
      for (let z = routeStart + 6; z < routeStart + routeLength - 6; z += 5 + random() * 18) {
        const x0 = shoreline(z, side)
        const count = 4 + random() * 12
        const strip = random() * (reeds ? 2 : 4.5)
        for (let k = 0; k < count; k++) {
          const p = z + random() * 8 - 4
          const x = x0 + side * (strip + random() * 3.2)
          plant(x, p)
        }
      }
    }
    // Plant the low shelves of the enclosed basin in irregular clumps.
    // Sample the actual flooded triangles, including the ends of the pond.
    for (let i = 0; i < 1200; i++) {
      const a = random() * 2 * Math.PI
      const r = 72 + random() * 64
      const x = pond.x + r * Math.cos(a),
        z = pond.z + r * Math.sin(a)
      const y = terrainAt(x, z)
      if (y <= WATER || y > WATER + 1.6) continue
      for (let j = 0; j < 16; j++) plant(x + random() * 6 - 3, z + random() * 6 - 3)
    }
  })
}

function reedTuft() {
  const positions: number[] = []
  const random = rng(62)
  for (let i = 0; i < 11; i++) {
    const a = 2.4 * i
    const h = 0.48 + random() * 0.52
    const dx = Math.cos(a),
      dz = Math.sin(a)
    const x = dx * (1.1 - h) * 0.34,
      z = dz * (1.1 - h) * 0.34
    const blade = 0.018 + random() * 0.013
    positions.push(
      x - dz * blade,
      0,
      z + dx * blade,
      x + dz * blade,
      0,
      z - dx * blade,
      x * 2.1,
      h,
      z * 2.1,
    )
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.computeVertexNormals()
  return g
}

export function createBanks(root: T.Group, profile: QualityProfile, air: SurfaceAir) {
  const viewer = uniform(new T.Vector3())
  const stoneTiles = instanceTiles((add) => {
    for (const b of layout(true).boulders) add(b.x, b.y, b.z, b.radius)
  })
  const range = { low: 110, balanced: 170, high: 245, ultra: 320 }[profile.id]
  const batches = (['outcrops', 'gravel', 'reeds'] as const).map((kind) => {
    const tall = kind === 'reeds'
    const solid = kind === 'outcrops'
    const tiles = solid ? stoneTiles : bankCover(tall)
    const extent = solid ? 1150 : range
    const stream = instanceStream(tiles, 0, extent, solid ? 100 : 48)
    const shape = tall ? reedTuft() : new T.IcosahedronGeometry(1, solid ? 1 : 0)
    const g = new T.InstancedBufferGeometry()
    for (const [name, attr] of Object.entries(shape.attributes)) g.setAttribute(name, attr)
    g.setAttribute('anchor', stream.roots)
    const anchor = attribute('anchor', 'vec4')
    const phase = anchor.w.mul(75)
    const p = positionGeometry
    const scale = anchor.w.mul(
      smoothstep(extent * 0.65, extent, anchor.xyz.sub(viewer).length()).oneMinus(),
    )
    const m = tall
      ? new T.MeshLambertNodeMaterial({ side: T.DoubleSide })
      : new T.MeshStandardNodeMaterial()
    if (tall) {
      const wet = wetness(air.depth(float(0)).x)
      const xz = p.xz.mul(cos(phase)).add(p.zx.mul(vec2(1, -1)).mul(sin(phase)))
      const gust = sin(air.time.mul(4.6).add(phase).add(p.x.mul(9)))
      const wind = air.windAt(anchor.xz)
      const lean = wind.mul(gust.mul(0.19).add(0.74)).div(wind.length().add(10))
      const horizontal = xz.add(lean.mul(p.y.mul(p.y)))
      const height = p.y.mul(lean.dot(lean).mul(0.45).add(wet.mul(0.09)).oneMinus())
      m.positionNode = anchor.xyz.add(vec3(horizontal.x, height, horizontal.y).mul(scale))
      m.normalNode = transformNormalToView(vec3(0, 1, 0))
      m.colorNode = varying(
        mix(vec3(0.053, 0.078, 0.023), vec3(0.58, 0.51, 0.15), p.y)
          .mul(sin(phase).mul(0.25).add(1))
          .mul(wet.mul(-0.25).add(1)),
      )
    } else {
      const v = solid ? 0.63 : 0.42
      const xz = p.xz.mul(cos(phase)).add(p.zx.mul(vec2(1, -1)).mul(sin(phase)))
      m.positionNode = anchor.xyz.add(vec3(xz.x, p.y.mul(v), xz.y).mul(scale))
      const n = attribute('normal', 'vec3')
      const dir = n.xz.mul(cos(phase)).add(n.zx.mul(vec2(1, -1)).mul(sin(phase)))
      const normal = varying(vec3(dir.x, n.y.div(v), dir.y)).normalize()
      m.normalNode = transformNormalToView(normal)
      const slope = normal.xz.length().div(normal.y.max(0.001))
      const wet = smoothstep(WATER + 0.04, WATER + 0.5, positionLocal.y)
        .oneMinus()
        .max(wetness(air.depth(slope).z))
      const albedo = varying(
        mix(vec3(0.107, 0.104, 0.093), vec3(0.39, 0.36, 0.31), cos(phase).mul(0.5).add(0.5)),
      )
      m.colorNode = albedo.mul(wet.mul(-0.5).add(1))
      if (m instanceof T.MeshStandardNodeMaterial) m.roughnessNode = mix(0.87, 0.24, wet)
    }
    const mesh = new T.Mesh(g, m)
    mesh.name = 'River ' + kind
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    root.add(mesh)
    return (eye: T.Vector3) => {
      g.instanceCount = stream.update(eye)
      mesh.visible = g.instanceCount > 0
    }
  })
  return (eye: T.Vector3) => {
    viewer.value.copy(eye)
    for (const update of batches) update(eye)
  }
}
