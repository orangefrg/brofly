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
import { fieldMaterial, routePatch } from './fields.ts'
import { createRiver, reflectionLayer } from './river.ts'
import { createBanks } from './banks.ts'
import { createVillages } from './villages.ts'
import { createForest } from './forest.ts'
import type { FlightSim } from './simulation.ts'
import type { Wake } from './wake.ts'
import { surfaceAir, verge, type SurfaceAir } from './verge.ts'
import {
  angle,
  bank,
  bridgeX,
  bridgeZ,
  fade,
  ground,
  layout,
  lerp,
  river,
  rng,
  routeLength,
  routeStart,
  SPAN,
  strips,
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

// The scripted comparison still uses its original sRGB painting. Flight uses
// linear crop, soil and road weights in RGB and ambient occlusion in alpha.
// This keeps the atlas within the previous allocation on every preset.
function parcels(profile: QualityProfile, playable: boolean, limit: number) {
  const { trees, farms, fields, roads, approaches, shadows, houses } = layout(playable)
  const paint = (legacy: string, crop: number, soil: number, road = 0, opacity = 1) =>
    playable ? `rgba(${crop},${soil},${road},${opacity})` : legacy
  const length = playable ? routeLength : SPAN,
    start = playable ? routeStart : -5120
  const ctx = canvas(...atlasSize(profile, playable, limit))
  const s = ctx.canvas.width / SPAN
  ctx.setTransform(s, 0, 0, s, 6144 * s, -start * s)
  ctx.fillStyle = paint('#696f49', 76, 38)
  ctx.fillRect(-6144, start, SPAN, length)
  const colors = [
    paint('#636c3b', 78, 29),
    paint('#80864a', 110, 60),
    paint('#93864b', 51, 124),
    paint('#657745', 114, 16),
    paint('#738046', 119, 35),
    paint('#6e814b', 135, 20),
    paint('#a68d55', 14, 185),
    paint('#747745', 79, 53),
    paint('#647043', 90, 25),
    paint('#939756', 134, 88),
    paint('#5d733f', 115, 5),
    paint('#8a754d', 10, 123),
    paint('#736749', 25, 75),
    paint('#a9a064', 102, 155),
  ]
  const hedge = paint('rgba(51,54,30,.38)', 21, 9, 0, 0.5)
  const row = paint('rgba(35,38,14,.17)', 8, 6, 0, 0.24)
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
    ctx.strokeStyle = hedge
    ctx.lineWidth = 4
    ctx.stroke()
    if (rows) {
      const count = Math.floor(hypot(a.x - b.x, a.z - b.z) / 12)
      for (let k = 1; k < count; k++) {
        line(lerp(a, b, k / count), lerp(c, d, k / count), row, 3)
      }
    }
  }
  ctx.fillStyle = paint('#a29c77', 25, 131, 41)
  for (const { x, z } of farms) ctx.fillRect(x - 22, z - 22, 44, 47)
  for (const { x, z, yaw, width, depth, setback } of houses) {
    ctx.save()
    ctx.translate(x, z)
    ctx.rotate(-yaw)
    ctx.fillRect(-width / 2 - 2, -depth / 2 - 2, width + 4, depth + 4)
    ctx.fillRect(-2.5, depth / 2, 5, setback - depth / 2)
    ctx.restore()
  }
  ctx.lineCap = 'round'
  const verge = paint('#475135', 47, 11)
  const lane = paint('#a69a76', 0, 69, 132)
  for (const [a, b] of roads) {
    line(a, b, verge, 10)
    line(a, b, lane, 5)
  }
  // Riparian belt and airfield grass cover the crop and road texture.
  ctx.fillStyle = paint('#57663f', 81, 13)
  for (const r of [-1, 1]) {
    for (let z = playable ? start : -5100; z < start + length; z += 8) {
      const width = Math.sqrt(1 + ((river(z + 2, playable) - river(z - 2, playable)) / 4) ** 2)
      const x = river(z, playable) + r * (110 + 17 * sin(z * 0.006)) * width
      ctx.beginPath()
      ctx.arc(x, z, 37 + 13 * sin(z * 0.017), 0, Math.PI * 2)
      ctx.fill()
    }
  }
  for (const [from, to] of approaches) {
    line(from, to, paint('#a7a082', 0, 96, 108), 16)
    line(from, to, paint('#5b5b54', 0, 0, 62), 11)
    line(from, to, paint('#c9c298', 0, 55, 225), 0.9)
  }
  for (const z of playable ? strips : [0]) {
    ctx.fillStyle = paint('#697244', 87, 33)
    ctx.fillRect(-139, z - 1410, 278, 1669)
    ctx.fillStyle = paint('#778347', 121, 40)
    ctx.fillRect(-96, z - 1380, 192, 1610)
    for (let i = 0; i < 22; i++) {
      ctx.fillStyle = paint('rgba(54,70,32,.12)', 42, 8, 0, 0.22)
      ctx.fillRect(-91 + i * 8.4, z - 1380, 4, 1610)
    }
  }
  // Occlusion is centred at each root and affects only the alpha channel.
  // The live shadow map supplies the direction and motion of nearby crowns.
  const stamp = canvas(48)
  const penumbra = stamp.createRadialGradient(24, 24, 0, 24, 24, 24)
  penumbra.addColorStop(0, 'rgba(16,25,18,.72)')
  penumbra.addColorStop(0.42, 'rgba(20,33,20,.55)')
  penumbra.addColorStop(1, 'rgba(20,33,20,0)')
  stamp.fillStyle = penumbra
  stamp.fillRect(0, 0, 48, 48)
  if (playable) ctx.globalCompositeOperation = 'destination-out'
  for (const tree of trees) {
    const w = tree.size * 0.36
    if (playable) {
      ctx.drawImage(stamp.canvas, tree.x - 1.5 * w, tree.z - 1.5 * w, 3 * w, 3 * w)
      continue
    }
    ctx.fillStyle = 'rgba(21,37,19,.59)'
    ctx.beginPath()
    ctx.ellipse(tree.x - w * 0.33, tree.z + w * 0.58, w, w * 1.65, 0.35, 0, Math.PI * 2)
    ctx.fill()
  }
  if (playable) {
    for (const lot of [...farms, ...houses]) {
      const w = lot.width * 1.42,
        d = lot.depth * 1.58
      ctx.save()
      ctx.translate(lot.x, lot.z)
      ctx.rotate(-lot.yaw)
      ctx.drawImage(stamp.canvas, -w, -d, 2 * w, 2 * d)
      ctx.restore()
    }
    const map = fromCanvas(ctx)
    map.colorSpace = THREE.NoColorSpace
    return { map, trees, farms }
  }
  // Only the original scripted comparison keeps baked clouds.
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

function replayGround(map: THREE.Texture) {
  const detail = grain()
  const mat = new THREE.MeshLambertNodeMaterial()
  const noise = texture(detail, uv().mul(27)).rgb.mul(1.5)
  const farmland = texture(map, uv()).rgb
  const hillside = vec3(0.062, 0.089, 0.048).mul(texture(detail, uv().mul(3)).rgb.mul(1.65))
  mat.colorNode = mix(farmland, hillside, smoothstep(26, 125, positionLocal.y))
    .mul(noise)
    .mul(texture(detail, uv().mul(371)).rgb.mul(1.45))
  return { mat, dispose: () => detail.dispose(), canopy: undefined }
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
  const surface = air ? fieldMaterial(map, profile, air, clouds) : replayGround(map)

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
      let y = ground(x, z)
      // All tile outlines share the coarsest height samples, including
      // when an adjacent tile is replaced during flight.
      if (x % TILE === 0 && z % 64) {
        const a = Math.floor(z / 64) * 64,
          t = (z - a) / 64
        y = ground(x, a) * (1 - t) + ground(x, a + 64) * t
      } else if (z % TILE === 0 && x % 64) {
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
      const standard = playable ? routePatch(x, z) : patch(x, z, inner ? 32 : 16)
      const mesh = new THREE.Mesh(standard, surface.mat)
      mesh.receiveShadow = playable
      if (playable) mesh.layers.enable(reflectionLayer)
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
    if (clouds) surface.canopy?.update(eye, clouds.direction, clouds.shadowStrength.value)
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
    surface.dispose()
  }
  return { refresh, dispose, shade: surface.canopy?.shade }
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
  return { geom, map }
}

function replayForest(root: THREE.Group, trees: Tree[], profile: QualityProfile) {
  const bands: { mesh: THREE.Mesh; z: number }[] = []
  const bandLength = 1600
  const rand = rng(252)
  const transform = new THREE.Object3D(),
    shade = new THREE.Color()
  for (const pine of [true, false]) {
    const { geom, map } = foliage(pine)
    const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.35, side: THREE.DoubleSide })
    // Visibility bands keep trees out of the draw list once hidden by haze.
    const stands = new Map<number, Tree[]>()
    const start = -4000
    for (let k = 0; k < trees.length; k++) {
      const tree = trees[k]
      if (tree.pine !== pine || (!profile.fullForest && k % 2 && abs(tree.x) >= 350)) continue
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
        transform.position.set(x, ground(x, z) - 0.8, z)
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
  const fullRange = SPAN / 2
  return (eye: THREE.Vector3, detail: number) => {
    const range = THREE.MathUtils.lerp(minRange, fullRange, detail)
    for (const { mesh, z } of bands) mesh.visible = detail === 1 || abs(z - eye.z) < range
  }
}

function replayVillages(root: THREE.Group, farms: Barn[]) {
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
    const y = ground(x, z)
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

function replayWater(root: THREE.Group) {
  const length = SPAN
  const g = new THREE.PlaneGeometry(600, length, 1, Math.ceil(length / 12))
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i) + 1024,
      dx = pos.getX(i),
      x = river(z) + dx
    pos.setXYZ(i, x, WATER, z)
    const width = -bank(river(z), z)
    // Across-channel coordinate for shading the wooded banks.
    g.attributes.uv.setXY(i, Math.sign(dx) * (1 + bank(x, z) / width), z / 128)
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
  m.normalNode = normalMap(blended, vec2(0.32, 0.27))
  const bankMask = smoothstep(0.48, 1, uv().x.abs().add(current.r.sub(0.5).mul(0.54)))
  const bridgeDist = p.x
    .sub(bridgeX)
    .mul(-sin(angle))
    .add(p.y.sub(bridgeZ).mul(cos(angle)))
  const shade = smoothstep(3, 13, bridgeDist.abs()).mul(0.65).add(0.35)
  const tint = mix(vec3(0.28, 0.43, 0.51), vec3(0.061, 0.126, 0.115), bankMask).mul(shade)
  const blue = output.rgb.mul(tint).add(vec3(0.002, 0.009, 0.013))
  const surface = mix(blue, output.rgb, smoothstep(1050, 3800, positionView.length()))
  m.outputNode = vec4(surface, 1)
  const water = new THREE.Mesh(g, m)
  water.name = 'River'
  root.add(water)
  return (t: number) => {
    clock.value = t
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
  const air = playable ? surfaceAir(clouds?.mistOffset, clouds?.fill, clouds?.transmittance) : undefined
  const ground = groundTiles(root, map, profile, playable, clouds, air)
  const grass = air && verge(profile, air, map, ground.shade)
  if (grass) root.add(grass.mesh)
  const banks = air && createBanks(root, profile, air)
  const updateTrees = air
    ? createForest(root, trees, profile, air, foliage)
    : replayForest(root, trees, profile)
  const villages = playable ? createVillages(root, profile) : undefined
  if (!playable) replayVillages(root, farms)
  const arch = bridge()
  if (playable) arch.layers.enable(reflectionLayer)
  root.add(arch)
  const water = air && clouds ? createRiver(root, profile, air, clouds, waveNormals()) : undefined
  const flow = playable ? undefined : replayWater(root)
  let detail = 1
  function setDetail(value: number) {
    detail = THREE.MathUtils.clamp(value, 0, 1)
  }
  function update(time: number, camera: THREE.Camera, sim?: FlightSim, wake?: Wake) {
    if (sim && wake && grass) air?.update(time, sim, wake, grass.update(camera, detail))
    ground.refresh(camera.position)
    updateTrees(camera.position, detail)
    banks?.(camera.position)
    villages?.update(camera.position, detail)
    flow?.(time)
    if (sim) water?.update(camera, sim, time, detail)
  }
  function dispose() {
    water?.dispose()
    air?.map.dispose()
    ground.dispose()
  }
  return { root, update, dispose, setDetail }
}
