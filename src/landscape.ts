import * as THREE from 'three/webgpu'
import {
  mix,
  normalMap,
  output,
  positionLocal,
  positionView,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'

import { atlasSize, type QualityProfile } from './quality.ts'
import type { CloudLayer } from './clouds.ts'
import type { FlightSim } from './simulation.ts'
import type { Wake } from './wake.ts'
import { surfaceAir, verge, type SurfaceAir } from './verge.ts'
import {
  angle,
  bank,
  bridgeX,
  bridgeZ,
  crossing,
  fade,
  ground,
  layout,
  lerp,
  river,
  rng,
  routeLength,
  routePitch,
  routeStart,
  routeVertex,
  SPAN,
  strips,
  terrainAt,
  TILE,
  WATER,
  type Barn,
  type Point,
  type Tree,
} from './terrain.ts'

const { sin, cos, abs, hypot } = Math
function canvas(width: number, height = width) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c.getContext('2d')!
}
function fromCanvas(ctx: CanvasRenderingContext2D) {
  const map = new THREE.CanvasTexture(ctx.canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 4
  return map
}

// Road verges, hedgerows, building footprints and tree shadows are baked into
// the field mosaic. The two tiling detail layers stay sharp at runway height.
function parcels(profile: QualityProfile, playable: boolean, limit: number) {
  const { trees, farms, fields, roads, shadows } = layout(playable)
  const length = playable ? routeLength : SPAN,
    start = playable ? routeStart : -5120
  const ctx = canvas(...atlasSize(profile, playable, limit))
  const s = ctx.canvas.width / SPAN
  ctx.setTransform(s, 0, 0, s, 6144 * s, -start * s)
  ctx.fillStyle = '#696f49'
  ctx.fillRect(-6144, start, SPAN, length)
  const colors = [
    '#636c3b',
    '#80864a',
    '#93864b',
    '#657745',
    '#738046',
    '#6e814b',
    '#a68d55',
    '#747745',
    '#647043',
    '#939756',
    '#5d733f',
    '#8a754d',
    '#736749',
    '#a9a064',
  ]
  function line(a: Point, b: Point, color: string, width: number) {
    ctx.beginPath()
    ctx.moveTo(a.x, a.z)
    ctx.lineTo(b.x, b.z)
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.stroke()
  }
  for (const { a, b, c, d, color, rows } of fields) {
    ctx.beginPath()
    ctx.moveTo(a.x, a.z)
    ctx.lineTo(b.x, b.z)
    ctx.lineTo(d.x, d.z)
    ctx.lineTo(c.x, c.z)
    ctx.closePath()
    ctx.fillStyle = colors[color]
    ctx.fill()
    ctx.strokeStyle = 'rgba(51,54,30,.38)'
    ctx.lineWidth = 4
    ctx.stroke()
    if (rows) {
      const count = Math.floor(hypot(a.x - b.x, a.z - b.z) / 12)
      for (let k = 1; k < count; k++) {
        line(lerp(a, b, k / count), lerp(c, d, k / count), 'rgba(35,38,14,.17)', 3)
      }
    }
  }
  ctx.fillStyle = '#a29c77'
  for (const { x, z } of farms) ctx.fillRect(x - 22, z - 22, 44, 47)
  ctx.lineCap = 'round'
  for (const [a, b] of roads) {
    line(a, b, '#475135', 10)
    line(a, b, '#a69a76', 5)
  }
  // Riparian belt and airfield grass cover the crop and road texture.
  for (const r of [-1, 1]) {
    for (let z = playable ? start : -5100; z < start + length; z += 8) {
      const width = Math.sqrt(1 + ((river(z + 2, playable) - river(z - 2, playable)) / 4) ** 2)
      const x = river(z, playable) + r * (110 + 17 * sin(z * 0.006)) * width
      ctx.fillStyle = '#57663f'
      ctx.beginPath()
      ctx.arc(x, z, 37 + 13 * sin(z * 0.017), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  for (const sign of [-1, 1]) {
    const a = crossing(sign * 160),
      b = crossing(sign * 1090)
    let end = b,
      distance = Infinity
    for (const [p] of roads) {
      const d = hypot(b.x - p.x, b.z - p.z)
      if (d < distance) {
        distance = d
        end = p
      }
    }
    for (const [from, to] of [
      [a, b],
      [b, end],
    ]) {
      line(from, to, '#a7a082', 16)
      line(from, to, '#5b5b54', 11)
      line(from, to, '#c9c298', 0.9)
    }
  }
  for (const z of playable ? strips : [0]) {
    ctx.fillStyle = '#697244'
    ctx.fillRect(-139, z - 1410, 278, 1669)
    ctx.fillStyle = '#778347'
    ctx.fillRect(-96, z - 1380, 192, 1610)
    for (let i = 0; i < 22; i++) {
      ctx.fillStyle = 'rgba(54,70,32,.12)'
      ctx.fillRect(-91 + i * 8.4, z - 1380, 4, 1610)
    }
  }
  // A single soft stamp for tree contact shade keeps the distant canopy
  // grounded without competing with the close aircraft shadow.
  const stamp = canvas(48)
  const penumbra = stamp.createRadialGradient(24, 24, 0, 24, 24, 24)
  penumbra.addColorStop(0, 'rgba(16,25,18,.72)')
  penumbra.addColorStop(0.42, 'rgba(20,33,20,.55)')
  penumbra.addColorStop(1, 'rgba(20,33,20,0)')
  stamp.fillStyle = penumbra
  stamp.fillRect(0, 0, 48, 48)
  for (const tree of trees) {
    const w = tree.size * 0.36
    if (playable) {
      ctx.drawImage(stamp.canvas, tree.x - 2 * w, tree.z - 1.4 * w, 3 * w, 5 * w)
      continue
    }
    ctx.fillStyle = 'rgba(21,37,19,.59)'
    ctx.beginPath()
    ctx.ellipse(tree.x - w * 0.33, tree.z + w * 0.58, w, w * 1.65, 0.35, 0, Math.PI * 2)
    ctx.fill()
  }
  // Only the original scripted comparison keeps baked clouds.
  if (playable) return { map: fromCanvas(ctx), trees, farms }
  for (let i = 0; i < shadows.length; i++) {
    const { x, z, radius } = shadows[i]
    const g = ctx.createRadialGradient(x, z, 0, x, z, radius)
    g.addColorStop(0, i % 4 ? 'rgba(16,34,32,.24)' : 'rgba(249,200,116,.22)')
    g.addColorStop(1, 'rgba(20,38,20,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - radius, z - radius, 2 * radius, 2 * radius)
  }
  return { map: fromCanvas(ctx), trees, farms }
}

function grain() {
  const rand = rng(66)
  const c = canvas(256)
  const data = c.createImageData(256, 256)
  for (let i = 0; i < data.data.length; i += 4) {
    const v = 105 + rand() * 142
    data.data[i] = v
    data.data[i + 1] = v + rand() * 8
    data.data[i + 2] = v
    data.data[i + 3] = 255
  }
  c.putImageData(data, 0, 0)
  for (let j = 0; j < 500; j++) {
    c.fillStyle = j % 2 ? 'rgba(0,0,0,.10)' : 'rgba(255,255,255,.2)'
    c.fillRect(rand() * 256, rand() * 256, rand() * 7, rand() * 8)
  }
  const t = new THREE.CanvasTexture(c.canvas)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

function groundTiles(
  root: THREE.Group,
  map: THREE.Texture,
  profile: QualityProfile,
  playable: boolean,
  clouds?: CloudLayer,
  air?: SurfaceAir,
) {
  const length = playable ? routeLength : SPAN,
    start = playable ? routeStart : -5120
  const detail = grain()
  const mat = new THREE.MeshLambertNodeMaterial()
  const grainUV = playable ? uv().mul(vec2(1, length / SPAN)) : uv()
  const noise = texture(detail, grainUV.mul(27)).rgb.mul(1.5)
  const farmland = texture(map, uv()).rgb
  // Above the foothills replace cultivated fields with rough, wooded slopes.
  const hillside = vec3(0.062, 0.089, 0.048).mul(texture(detail, grainUV.mul(3)).rgb.mul(1.65))
  let color = mix(farmland, hillside, smoothstep(26, 125, positionLocal.y))
    .mul(noise)
    .mul(texture(detail, grainUV.mul(371)).rgb.mul(1.45))
  if (air) {
    // Follow the exact intersection of the terrain triangles with the river.
    // The noisy upper edge keeps the gravel shelf from reading as a contour.
    const height = positionLocal.y.sub(WATER)
    const gravel = texture(detail, positionLocal.xz.mul(0.073)).r
    const bank = smoothstep(1.2, 2.85, height.add(noise.r.sub(1).mul(2))).oneMinus()
    const dry = smoothstep(0.05, 0.51, height.sub(air.rain.mul(0.2)))
    const shore = mix(vec3(0.12, 0.11, 0.085), vec3(0.51, 0.46, 0.35), dry)
      .mul(gravel.mul(1.44))
      .mul(noise.r)
    color = mix(color, shore, bank)
    if (clouds) {
      const cloudUV = positionLocal.xz.sub(uniform(clouds.offset)).div(1600)
      const shadow = smoothstep(0.43, 0.77, texture(clouds.map, cloudUV).r).mul(
        air.rain.mul(-0.72).add(1),
      )
      color = color.mul(mix(vec3(1.08, 1.06, 1), vec3(0.56, 0.65, 0.78), shadow))
    }
  }
  mat.colorNode = color

  const visibleTiles: { mesh: THREE.Mesh; x: number; z: number }[] = []
  const tiles: {
    mesh: THREE.Mesh
    x: number
    z: number
    standard: THREE.BufferGeometry
    dense: THREE.BufferGeometry
  }[] = []
  function patch(x0: number, z0: number, n: number) {
    const g = new THREE.PlaneGeometry(TILE, TILE, n, n)
    g.rotateX(-Math.PI / 2)
    g.translate(x0 + TILE / 2, 0, z0 + TILE / 2)
    const p = g.attributes.position
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k),
        z = p.getZ(k)
      let y = playable ? routeVertex(x, z) : ground(x, z)
      // All tile outlines share the coarsest height samples, including
      // when an adjacent tile is replaced during flight.
      if (!playable && x % TILE === 0 && z % 64) {
        const a = Math.floor(z / 64) * 64,
          t = (z - a) / 64
        y = ground(x, a) * (1 - t) + ground(x, a + 64) * t
      } else if (!playable && z % TILE === 0 && x % 64) {
        const a = Math.floor(x / 64) * 64,
          t = (x - a) / 64
        y = ground(a, z) * (1 - t) + ground(a + 64, z) * t
      }
      p.setY(k, y)
      g.attributes.uv.setXY(k, (x + 6144) / SPAN, 1 - (z - start) / length)
    }
    g.computeVertexNormals()
    return g
  }
  for (let i = -6; i < 6; i++)
    for (let j = start / TILE; j < (start + length) / TILE; j++) {
      const x = TILE * i,
        z = TILE * j
      const inner = i >= -2 && i < 2 && j >= -2 && j < 4
      const standard = patch(x, z, playable ? TILE / routePitch : inner ? 32 : 16)
      const mesh = new THREE.Mesh(standard, mat)
      mesh.receiveShadow = playable
      mesh.name = 'Valley ' + i + '/' + j
      root.add(mesh)
      if (playable) visibleTiles.push({ mesh, x: x + TILE / 2, z: z + TILE / 2 })
      else if (inner && profile.denseSegments > 32 && abs(x + TILE / 2) < profile.denseRadius) {
        const dense = patch(x, z, profile.denseSegments)
        // Dense tiles are uploaded only as the approach reaches them.
        tiles.push({ mesh, x: x + TILE / 2, z: z + TILE / 2, standard, dense })
      }
    }
  function refresh(eye: THREE.Vector3) {
    // The far mountain ring occludes ground outside the visible valley.
    for (const { mesh, x, z } of visibleTiles) {
      mesh.visible = (x - eye.x) ** 2 + (z - eye.z) ** 2 < 9700 ** 2
    }
    for (const { mesh, x, z, standard, dense } of tiles) {
      const near = hypot(x - eye.x, z - eye.z) < profile.denseRadius
      mesh.geometry = near ? dense : standard
    }
  }
  function dispose() {
    // World teardown visits active meshes. The parked LOD and the textures
    // owned by TSL graphs are not reachable from that traversal.
    for (const { mesh, standard, dense } of tiles) {
      ;(mesh.geometry === dense ? standard : dense).dispose()
    }
    map.dispose()
    detail.dispose()
  }
  return { refresh, dispose }
}

// A pair of crossed, perforated crowns costs four triangles per tree. Bark,
// shaded branches, sunlit foliage and gaps in the canopy survive close passes.
function foliage(pine: boolean) {
  const rand = rng(pine ? 903 : 175)
  const c = canvas(384, 512)
  c.fillStyle = '#43382a'
  c.beginPath()
  c.moveTo(183, 512)
  c.lineTo(192, 20)
  c.lineTo(201, 512)
  c.fill()
  const clusters: { x: number; y: number; r: number }[] = []
  if (pine) {
    for (let i = 0; i < 270; i++) {
      const y = 20 + rand() * 424
      const x = 192 + (rand() - 0.5) * (0.63 * y + 12)
      clusters.push({ x, y: y + abs(x - 192) * 0.21, r: 7 + rand() * 13 + y * 0.021 })
    }
  } else {
    for (let i = 0; i < 70; i++) {
      const angle = rand() * Math.PI * 2,
        radius = Math.sqrt(rand())
      const x = 192 + radius * 148 * cos(angle),
        y = 224 + radius * 172 * sin(angle)
      c.strokeStyle = '#3c3626'
      c.lineWidth = 3 + rand() * 5
      c.beginPath()
      c.moveTo(192, 432 - rand() * 67)
      c.lineTo(x, y)
      c.stroke()
      clusters.push({ x, y, r: 24 + rand() * 31 })
    }
  }
  clusters.sort((a, b) => b.y - a.y)
  for (const { x, y, r } of clusters) {
    const variation = rand() * 0.38
    const light = variation + (0.9 - y / 620) + x / 1350
    for (let i = 0; i < 34; i++) {
      const angle = rand() * Math.PI * 2
      const radius = rand() ** 0.43 * r
      const dx = cos(angle) * radius,
        dy = sin(angle) * radius
      const l = Math.max(0.26, light + rand() * 0.42 - (dy / r) * 0.29)
      c.fillStyle =
        'rgb(' +
        Math.floor((pine ? 46 : 69) * l) +
        ',' +
        Math.floor((pine ? 67 : 84) * l) +
        ',' +
        Math.floor((pine ? 47 : 42) * l) +
        ')'
      c.beginPath()
      c.arc(x + dx, y + dy, r * (0.13 + rand() * 0.18), 0, Math.PI * 2)
      c.fill()
    }
  }
  const map = fromCanvas(c)
  map.anisotropy = 1
  const geom = new THREE.BufferGeometry()
  geom.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        -0.375, 0, 0, 0.375, 0, 0, 0.375, 1, 0, -0.375, 1, 0, 0, 0, -0.375, 0, 0, 0.375, 0, 1, 0.375, 0,
        1, -0.375,
      ],
      3,
    ),
  )
  geom.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2),
  )
  geom.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  geom.computeVertexNormals()
  return { geom, mat: new THREE.MeshBasicMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide }) }
}

function forest(root: THREE.Group, trees: Tree[], profile: QualityProfile, playable: boolean) {
  const bands: { mesh: THREE.Mesh; z: number }[] = []
  const bandLength = 1600
  const height = playable ? terrainAt : ground
  const rand = rng(252)
  const transform = new THREE.Object3D(),
    shade = new THREE.Color()
  for (const pine of [true, false]) {
    const { geom, mat } = foliage(pine)
    if (playable) {
      mat.alphaToCoverage = profile.id === 'high' || profile.id === 'ultra'
      if (mat.alphaToCoverage) mat.alphaTest = 0.2
    }
    // Visibility bands keep trees out of the draw list once hidden by haze.
    // Every playable tier keeps all physical obstacles at the same locations.
    const stands = new Map<number, Tree[]>()
    const start = playable ? routeStart : -4000
    for (let k = 0; k < trees.length; k++) {
      const tree = trees[k]
      if (tree.pine !== pine || (!playable && !profile.fullForest && k % 2 && abs(tree.x) >= 350))
        continue
      const z0 = start + Math.floor((tree.z - start) / bandLength) * bandLength
      let group = stands.get(z0)
      if (!group) stands.set(z0, (group = []))
      group.push(tree)
    }
    for (const [z0, stand] of [...stands].sort(([a], [b]) => a - b)) {
      if (!stand.length) continue
      const m = new THREE.InstancedMesh(geom, mat, stand.length)
      m.name = pine ? 'Conifers' : 'Alders'
      stand.forEach(({ x, z, size }, index) => {
        transform.position.set(x, height(x, z) - 0.8, z)
        transform.scale.setScalar(size)
        transform.rotation.y = rand() * Math.PI
        transform.updateMatrix()
        m.setMatrixAt(index, transform.matrix)
        const v = 0.42 + rand() * 0.43
        m.setColorAt(index, shade.setRGB(v * (0.88 + rand() * 0.31), v, v * (0.84 + rand() * 0.41)))
      })
      root.add(m)
      bands.push({ mesh: m, z: z0 + bandLength / 2 })
    }
  }
  // Even at minimum detail the closest culled tree is at least one band
  // away. The original scripted workload always submits all bands at 100%.
  const minRange = 1.5 * bandLength
  const fullRange = playable ? profile.treeDistance : SPAN / 2
  return (eye: THREE.Vector3, detail: number) => {
    const range = THREE.MathUtils.lerp(minRange, fullRange, detail)
    for (const { mesh, z } of bands) mesh.visible = (!playable && detail === 1) || abs(z - eye.z) < range
  }
}

function villages(root: THREE.Group, farms: Barn[], playable: boolean) {
  if (!farms.length) return
  const rand = rng(915)
  const t = new THREE.Object3D(),
    shade = new THREE.Color()
  const cube = new THREE.BoxGeometry()
  const buildings = new THREE.InstancedMesh(cube, new THREE.MeshLambertMaterial(), farms.length)
  const roofs = new THREE.InstancedMesh(cube, new THREE.MeshLambertMaterial(), farms.length * 2)
  const windows = new THREE.InstancedMesh(
    cube,
    new THREE.MeshBasicMaterial({ color: 0xffd596 }),
    farms.length * 3,
  )
  const chimneys = new THREE.InstancedMesh(
    cube,
    new THREE.MeshLambertMaterial({ color: 0x6e665e }),
    farms.length,
  )
  farms.forEach(({ x, z, yaw, width, height, depth }, i) => {
    const y = playable ? terrainAt(x, z) : ground(x, z)
    t.rotation.set(0, yaw, 0, 'YXZ')
    t.position.set(x, y + height * 0.5 - 2, z)
    t.scale.set(width, height + 4, depth)
    t.updateMatrix()
    buildings.setMatrixAt(i, t.matrix)
    buildings.setColorAt(i, shade.set(rand() > 0.35 ? 0xd7c7a5 : 0x896851))
    t.position.set(x + cos(yaw) * width * 0.29, y + height + 1, z - sin(yaw) * width * 0.29)
    t.scale.set(1.3, depth * 0.61, 1.3)
    t.updateMatrix()
    chimneys.setMatrixAt(i, t.matrix)
    const roof = shade.set(rand() > 0.44 ? 0x86442a : 0x43484b)
    for (let j = 0; j < 2; j++) {
      const dir = j * 2 - 1,
        offset = dir * (depth + 0.8) * 0.25
      t.position.set(x + sin(yaw) * offset, y + height + 0.13 * depth, z + cos(yaw) * offset)
      t.rotation.x = dir * 0.48
      t.scale.set(width + 1, 0.46, (depth + 1) * 0.57)
      t.updateMatrix()
      roofs.setMatrixAt(i * 2 + j, t.matrix)
      roofs.setColorAt(i * 2 + j, roof)
    }
    for (let j = 0; j < 3; j++) {
      const side = (j - 1) * width * 0.29
      t.rotation.x = 0
      t.position.set(x + side * cos(yaw), y + 0.57 * height, z - side * sin(yaw))
      t.scale.set(1.4, 1.75, depth + 0.08)
      t.updateMatrix()
      windows.setMatrixAt(i * 3 + j, t.matrix)
    }
  })
  root.add(buildings, roofs, chimneys, windows)
}

function waveNormals() {
  const n = 256,
    rand = rng(319)
  const field = new Float32Array(n * n)
  for (let m = 4; m <= 128; m *= 2) {
    const grid = Float32Array.from({ length: m * m }, rand)
    for (let j = 0; j < n; j++) {
      const v = (j * m) / n,
        y = Math.floor(v),
        ty = fade(y, y + 1, v)
      const row = y * m,
        next = ((y + 1) % m) * m
      for (let i = 0; i < n; i++) {
        const u = (i * m) / n,
          x = Math.floor(u),
          tx = fade(x, x + 1, u)
        const left = grid[row + x] * (1 - ty) + grid[next + x] * ty
        const right = grid[row + ((x + 1) % m)] * (1 - ty) + grid[next + ((x + 1) % m)] * ty
        field[j * n + i] += (left * (1 - tx) + right * tx) * Math.pow(4 / m, 0.77)
      }
    }
  }
  const pixels = new Uint8Array(n * n * 4)
  for (let i = 0; i < n * n; i++) {
    const dx = field[i % n === n - 1 ? i + 1 - n : i + 1] - field[i]
    const dz = field[(i + n) % field.length] - field[i]
    pixels[4 * i] = Math.max(0, Math.min(255, 128 + dx * 1310))
    pixels[4 * i + 1] = Math.max(0, Math.min(255, 128 + dz * 1310))
    pixels[4 * i + 2] = 255
    pixels[4 * i + 3] = 255
  }
  const ripples = new THREE.DataTexture(pixels, n, n)
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping
  ripples.generateMipmaps = true
  ripples.minFilter = THREE.LinearMipmapLinearFilter
  ripples.magFilter = THREE.LinearFilter
  ripples.anisotropy = 4
  ripples.needsUpdate = true
  return ripples
}

// Small gravel bars at the Pine Bend crossing. Find the real waterline on
// each side, which can differ by metres from the analytic bank function.
function gravelBars() {
  const random = rng(871)
  const stones = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(),
    new THREE.MeshLambertMaterial(),
    1800,
  )
  const t = new THREE.Object3D()
  const color = new THREE.Color()
  let count = 0
  for (const side of [-1, 1]) {
    for (let z = 700; z < 1320; z += 3 + 8 * random()) {
      const mid = river(z, true)
      let lo = 0,
        hi = 300
      for (let i = 0; i < 11; i++) {
        const d = (lo + hi) / 2
        if (terrainAt(mid + side * d, z) > WATER) hi = d
        else lo = d
      }
      const size = 4 + random() * 15
      for (let i = 0; i < size && count < stones.instanceMatrix.count; i++) {
        const x = mid + side * (hi + random() * 5)
        const p = z + random() * 4 - 2
        const y = terrainAt(x, p)
        if (y <= WATER || y > WATER + 1.7) continue
        const r = 0.1 + random() ** 2 * 0.5
        t.position.set(x, y - r * 0.07, p)
        t.scale.set(r, r * 0.38, r * 0.74)
        t.rotation.set(0.25 * random(), random() * Math.PI, 0.15)
        t.updateMatrix()
        stones.setMatrixAt(count, t.matrix)
        const shade = 0.11 + 0.56 * random()
        stones.setColorAt(count++, color.setRGB(shade, shade * 0.93, shade * 0.81))
      }
    }
  }
  stones.name = 'Pine Bend gravel bars'
  stones.count = count
  return stones
}

function waterway(root: THREE.Group, playable: boolean, air?: SurfaceAir) {
  const length = playable ? routeLength : SPAN
  const g = new THREE.PlaneGeometry(600, length, 1, Math.ceil(length / 12))
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i) + (playable ? routeStart + length / 2 : 1024),
      dx = pos.getX(i),
      x = river(z, playable) + dx
    pos.setXYZ(i, x, WATER, z)
    const width = -bank(river(z, playable), z, playable)
    // Across-channel coordinate for shading the wooded banks.
    g.attributes.uv.setXY(i, Math.sign(dx) * (1 + bank(x, z, playable) / width), z / 128)
  }
  // Two independently advected, differently oriented scales of ripples.
  // The broad current bends the smaller wavelets and breaks up highlights.
  const ripples = waveNormals()
  const clock = uniform(0)
  const p = positionLocal.xz
  const current = texture(ripples, p.mul(vec2(0.0043, 0.0034)).add(vec2(0.002, -0.003).mul(clock))).rgb
  const waves = texture(
    ripples,
    p.yx.mul(vec2(0.0173, 0.0098)).add(current.xy.mul(0.21)).add(vec2(-0.011, 0.009).mul(clock)),
  ).rgb
  const m = new THREE.MeshStandardNodeMaterial({
    color: 0x245562,
    roughness: 0.27,
    metalness: 0.035,
    normalMap: ripples,
  })
  const blended = mix(current, waves, 0.44)
  if (air) {
    // Ripple coordinates are in world metres. Use the same basis on both
    // sides of each segment instead of differentiating the winding bank UV.
    const tangent = new THREE.BufferAttribute(new Float32Array(pos.count * 4), 4)
    for (let i = 0; i < pos.count; i++) tangent.setXYZW(i, 1, 0, 0, 1)
    g.setAttribute('tangent', tangent)
    const wash = air.at(p).b
    const fine = texture(ripples, p.mul(0.17).add(vec2(-0.038, 0.11).mul(clock))).rgb
    m.normalNode = normalMap(mix(blended, fine, wash), vec2(0.32, 0.27).add(wash.mul(0.84)))
    m.roughnessNode = wash.mul(0.25).add(0.27)
  } else m.normalNode = normalMap(blended, vec2(0.32, 0.27))
  const bankMask = smoothstep(0.48, 1, uv().x.abs().add(current.r.sub(0.5).mul(0.54)))
  const bridgeDist = p.x
    .sub(bridgeX)
    .mul(-sin(angle))
    .add(p.y.sub(bridgeZ).mul(cos(angle)))
  const shade = smoothstep(3, 13, bridgeDist.abs()).mul(0.65).add(0.35)
  const tint = mix(vec3(0.28, 0.43, 0.51), vec3(0.061, 0.126, 0.115), bankMask).mul(shade)
  const blue = output.rgb.mul(tint).add(vec3(0.002, 0.009, 0.013))
  // The tint is applied after fog. Fade it at the same optical distance
  // in rain so it cannot draw a blue line through fully obscured terrain.
  const haze = uniform(1)
  const distance = playable ? positionView.length().mul(haze) : positionView.length()
  m.outputNode = vec4(mix(blue, output.rgb, smoothstep(1050, 3800, distance)), 1)
  const water = new THREE.Mesh(g, m)
  water.receiveShadow = playable
  water.name = 'River'
  root.add(water)
  return (t: number, densityRatio: number) => {
    clock.value = t
    haze.value = densityRatio
  }
}

// The approach passes east of a steel tied arch. All beams, piers, road
// markings and cars share one draw. Local X runs along the road.
function bridge() {
  const pieces: { matrix: THREE.Matrix4; color: number }[] = []
  const t = new THREE.Object3D()
  function beam(
    color: number,
    x: number,
    y: number,
    z: number,
    length: number,
    height: number,
    width: number,
    slope = 0,
  ) {
    t.position.set(x, y, z)
    t.rotation.z = slope
    t.scale.set(length, height, width)
    t.updateMatrix()
    pieces.push({ matrix: t.matrix.clone(), color })
  }
  const steel = 0x9c4225,
    pier = 0x999385,
    road = 0x52555a,
    paint = 0xe6d6a9
  const deck = 11.4
  beam(road, 0, deck - 0.83, 0, 390, 1.66, 13)
  for (const side of [-1, 1]) {
    beam(pier, side * 191, 3, 0, 11, 16.4, 13)
    for (const span of [84, 143]) {
      beam(pier, side * span, 0.4, 0, 4, 20, 11)
      beam(pier, side * span, 9, 0, 6, 2, 13)
    }
    const z = side * 6.25
    beam(pier, 0, deck + 0.45, z, 390, 0.9, 0.55)
    beam(paint, 0, deck + 0.04, z * 0.81, 389, 0.08, 0.29)
    beam(steel, 0, deck - 0.55, z, 169, 1.55, 0.65)
    const rise = (x: number) => 24 * (1 - (x / 84) ** 2)
    for (let x = -84; x < 84; x += 7) {
      const a = rise(x),
        b = rise(x + 7)
      beam(
        steel,
        x + 3.5,
        deck + (a + b) / 2,
        z,
        hypot(7, b - a) + 0.21,
        1.15,
        0.92,
        Math.atan2(b - a, 7),
      )
      if (a > 0) beam(steel, x, deck + a / 2, z, 0.28, a, 0.28)
    }
  }
  for (let x = -56; x <= 56; x += 14) beam(steel, x, deck + 24 * (1 - (x / 84) ** 2), 0, 0.65, 0.65, 13)
  for (let x = -189; x < 190; x += 9) beam(paint, x, deck + 0.05, 0, 4, 0.1, 0.31)
  for (const x of [-117, -36, 58, 130]) {
    const side = x < 0 ? -1 : 1
    beam(x === 58 ? 0xaa4527 : 0xe6e2d8, x, deck + 0.76, side * 2.5, 4.6, 1.12, 1.94)
    beam(0x27353e, x, deck + 1.6, side * 2.5, 2.86, 0.59, 1.8)
  }
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshLambertMaterial(),
    pieces.length,
  )
  const c = new THREE.Color()
  pieces.forEach(({ matrix, color }, i) => {
    mesh.setMatrixAt(i, matrix)
    mesh.setColorAt(i, c.setHex(color))
  })
  mesh.position.set(bridgeX, 0, bridgeZ)
  mesh.rotation.y = -angle
  mesh.name = 'Riverside arch'
  return mesh
}

export function createLandscape(
  profile: QualityProfile,
  playable = false,
  limit = Infinity,
  clouds?: CloudLayer,
) {
  const root = new THREE.Group()
  root.name = 'Pine Bend valley'
  const { map, trees, farms } = parcels(profile, playable, limit)
  const air = playable ? surfaceAir() : undefined
  const grass = air && verge(profile, air)
  if (grass) root.add(grass.mesh, gravelBars())
  const ground = groundTiles(root, map, profile, playable, clouds, air)
  const updateTrees = forest(root, trees, profile, playable)
  villages(root, farms, playable)
  root.add(bridge())
  const flow = waterway(root, playable, air)
  let detail = 1
  function setDetail(value: number) {
    detail = THREE.MathUtils.clamp(value, 0, 1)
  }
  function update(time: number, camera: THREE.Camera, densityRatio = 1, sim?: FlightSim, wake?: Wake) {
    if (sim && wake && grass) air?.update(time, sim, wake, grass.update(camera.position))
    ground.refresh(camera.position)
    updateTrees(camera.position, detail)
    flow(time, densityRatio)
  }
  function dispose() {
    air?.map.dispose()
    ground.dispose()
  }
  return { root, update, dispose, setDetail }
}
