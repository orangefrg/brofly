import * as T from 'three/webgpu'
import {
  attribute,
  mix,
  normalLocal,
  positionLocal,
  positionView,
  smoothstep,
  texture,
  transformNormalToView,
  uv,
  vec2,
  vec3,
} from 'three/tsl'
import type { CloudLayer } from './clouds.ts'
import type { QualityProfile } from './quality.ts'
import { laneGrid, rockBand, snowBand, uplandBand } from './ground-surface.ts'
import { rng, routeLength, routePitch, routeStart, routeVertex, SPAN, TILE, WATER } from './terrain.ts'
import { valleyShadow } from './valley-shadow.ts'
import type { SurfaceAir } from './verge.ts'
import { runoffRelief, wetness } from './wet-ground.ts'

export { onLane } from './ground-surface.ts'
const { columns, reach, laneRadius, shoulder, roadGrid } = laneGrid

// The render mesh and the collision queries share the same diagonal in each
// cell. Central differences sample across tile edges, so the two copies of a
// boundary vertex have identical normals as well as identical positions.
export function routePatch(x0: number, z0: number) {
  const n = TILE / routePitch
  const g = new T.PlaneGeometry(TILE, TILE, n, n)
  const lanes = new Int8Array(4 * (n + 1) ** 2)
  const grid = roadGrid()
  g.setAttribute('lanes', new T.BufferAttribute(lanes, 4, true))
  const normal = new T.Vector3()
  for (let j = 0, k = 0; j <= n; j++) {
    const z = z0 + routePitch * j
    const row = 4 * (((z - routeStart) * columns + x0 + SPAN / 2) / routePitch)
    lanes.set(grid.subarray(row, row + 4 * (n + 1)), 4 * k)
    for (let i = 0; i <= n; i++, k++) {
      const x = x0 + routePitch * i
      g.attributes.position.setXYZ(k, x, routeVertex(x, z), z)
      g.attributes.uv.setXY(k, (x + SPAN / 2) / SPAN, 1 - (z - routeStart) / routeLength)
      normal
        .set(
          routeVertex(x - routePitch, z) - routeVertex(x + routePitch, z),
          2 * routePitch,
          routeVertex(x, z - routePitch) - routeVertex(x, z + routePitch),
        )
        .normalize()
      g.attributes.normal.setXYZ(k, normal.x, normal.y, normal.z)
    }
  }
  return g
}

// A four-metre patch of cut stems or rounded pebbles. Wrap both the relief
// stamps and their finite differences so the normal field tiles seamlessly.
// RG is the normal slope in XZ, B diffuse variation, A roughness.
const metres = 4
export function groundTexture(kind: 'stubble' | 'gravel', profile: QualityProfile) {
  const side = { low: 128, balanced: 256, high: 256, ultra: 512 }[profile.id]
  const stems = kind === 'stubble'
  const rand = rng(stems ? 1919 : 761)
  const height = new Float32Array(side * side)
  const index = (x: number, z: number) => (x & (side - 1)) + side * (z & (side - 1))
  const scale = side / metres
  for (let i = 0; i < (stems ? 4700 : 2100); i++) {
    const x = rand() * side
    const z = rand() * side
    const width = scale * (stems ? 0.009 + 0.018 * rand() : 0.018 + 0.065 * rand() ** 2)
    const length = stems ? scale * (0.042 + 0.11 * rand()) : width * (0.72 + 0.65 * rand())
    const lean = (rand() - 0.5) * (stems ? 1.3 : 0.6)
    const rise = 0.36 + 0.64 * rand()
    for (let j = Math.ceil(z - length); j <= z + length; j++) {
      const center = x + lean * (j - z)
      const tip = ((j - z) / length) ** 2
      for (let k = Math.ceil(center - width); k <= center + width; k++) {
        const h = 1 - tip - ((k - center) / width) ** 2
        const p = index(k, j)
        if (h > 0) height[p] = Math.max(height[p], rise * Math.sqrt(h))
      }
    }
  }
  const data = new Uint8ClampedArray(side * side * 4)
  const slope = scale * (stems ? 2.3 : 3.3)
  for (let z = 0; z < side; z++) {
    for (let x = 0; x < side; x++) {
      const i = index(x, z)
      const grain = rand() - 0.5
      data[4 * i] = 127.5 + slope * (height[index(x - 1, z)] - height[index(x + 1, z)])
      data[4 * i + 1] = 127.5 + slope * (height[index(x, z - 1)] - height[index(x, z + 1)])
      data[4 * i + 2] = 88 + height[i] * 116 + grain * 108
      data[4 * i + 3] = 241 - height[i] * (stems ? 35 : 87) + grain * 29
    }
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), side, side)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.anisotropy = 4
  map.needsUpdate = true
  return map
}

export function fieldMaterial(
  atlas: T.Texture,
  profile: QualityProfile,
  air: SurfaceAir,
  clouds?: CloudLayer,
) {
  const mat = new T.MeshStandardNodeMaterial()
  const gravel = groundTexture('gravel', profile)
  const stubble = groundTexture('stubble', profile)
  const p = positionLocal.xz
  const coverage = texture(atlas, uv())
  const mass = coverage.rgb.dot(vec3(1)).max(0.01)
  // Keep the atlas footprint where lanes stop for a river or airfield, and
  // transition to the mip-filtered version before a lane is subpixel.
  const lanes = attribute('lanes', 'vec4')
  const distance = lanes.xy.abs().add(lanes.zw).mul(reach)
  const lane = smoothstep(laneRadius - shoulder, laneRadius + shoulder, distance.x.min(distance.y))
    .oneMinus()
    .mul(smoothstep(0.006, 0.04, coverage.b))
    .mul(smoothstep(480, 1400, positionView.length()).oneMinus())
  const road = coverage.b.div(mass).max(lane)
  const upland = smoothstep(...uplandBand, positionLocal.y)
  const exposed = smoothstep(...rockBand, positionLocal.y)
  const snow = smoothstep(...snowBand, positionLocal.y)
  const crop = mix(coverage.r.div(mass), exposed.oneMinus(), upland).mul(lane.oneMinus())
  const farmland = vec3(0.22, 0.365, 0.112)
    .mul(coverage.r)
    .add(vec3(0.51, 0.34, 0.135).mul(coverage.g))
    .add(vec3(0.46, 0.439, 0.335).mul(coverage.b))

  // Different repeat lengths for grain, clumps and broad changes in growth.
  // Keep all samples in route metres, including at tile boundaries.
  const stones = texture(gravel, p.div(metres))
  const stems = texture(stubble, p.div(metres))
  const clumps = texture(gravel, p.mul(vec2(1 / 83, 1 / 67)))
  // The sky already owns a periodic noise texture. A fixed, smaller scale
  // gives broad patches of growth independent of the moving cloud shadows.
  const broad = clouds ? texture(clouds.map, p.div(417)).r : texture(gravel, p.div(1317)).b
  const variation = clumps.b.sub(0.5).mul(0.36).add(broad.sub(0.5).mul(0.52))
  const meadow = mix(vec3(0.042, 0.067, 0.036), vec3(0.112, 0.138, 0.063), broad)
  const slate = mix(vec3(0.089, 0.108, 0.14), vec3(0.82, 0.88, 0.95), snow)
  const hillside = mix(meadow, slate, exposed)
  const field = mix(mix(farmland, hillside, upland), vec3(0.39, 0.344, 0.24), lane).mul(variation.add(1))

  // Compute the shore mask on the actual triangles. Only the *upper* edge
  // wanders with the gravel bars. The waterline stays at the river elevation.
  const height = positionLocal.y.sub(WATER)
  const edge = variation.mul(5.4).clamp(-1.08, 1.08)
  const shore = smoothstep(1.1, 2.8, height.add(edge)).oneMinus()
  const rock = smoothstep(0.55, 0.8, broad.add(clumps.b.sub(0.5).mul(0.42)))
  const shelf = mix(vec3(0.46, 0.408, 0.303), vec3(0.184, 0.174, 0.151), rock)
  const grass = crop.mul(shore.oneMinus()).mul(road.oneMinus())
  const grade = normalLocal.xz.div(normalLocal.y.max(0.001))
  const slope = grade.length()
  const depths = air.depth(slope)
  const mm = mix(mix(depths.y, depths.x, grass), depths.z, shore.mul(rock).max(road).max(exposed))
  const retained = wetness(mm)
  const wetLine = smoothstep(
    0.07,
    0.39,
    height.sub(retained.mul(0.29)).add(clumps.b.sub(0.5).mul(0.34)),
  ).oneMinus()
  const wet = wetLine.max(retained.mul(mix(0.45, 1, clumps.b)))
  const detail = mix(stones, stems, crop.mul(shore.oneMinus()))
  // The horizontal normal points downhill. As in GroundFilm, runoff
  // saturates at 25% grade. Catch the highlights in narrow gravel runs.
  const runoff = grade.div(slope.max(0.25)).mul(mm.min(1).mul(0.35))
  const channels = smoothstep(0.58, 0.82, clumps.b).mul(grass.oneMinus())
  const relief = detail.rg
    .sub(0.5)
    .mul(mix(0.73, 0.31, road))
    .mul(wet.mul(-0.41).add(1))
    .add(runoffRelief(gravel, p, runoff, air.time).mul(channels).mul(0.28))
  mat.normalNode = transformNormalToView(normalLocal.add(vec3(relief.x, 0, relief.y)).normalize())
  mat.roughnessNode = mix(detail.a, mix(0.47, 0.21, shore.max(road)), wet)

  // Let the same wave of highlights continue beyond the last geometric
  // blades. Filter it away before the wavelength falls below a few pixels.
  const speed = air.wind.length()
  const screenRange = smoothstep(85, 340, positionView.length()).oneMinus()
  const sweep = air
    .sweep(p)
    .mul(speed.div(speed.add(2)))
    .mul(0.24)
  const lawn = sweep.sub(0.16).mul(grass).mul(screenRange).add(1)
  const shade = detail.b.sub(0.5).mul(0.88).add(1).mul(lawn)
  const absorption = wet.mul(mix(0.33, 0.74, shore)).oneMinus()
  let color = mix(field, shelf, shore).mul(shade).mul(absorption)
  mat.aoNode = coverage.a
  if (clouds) {
    const shadow = clouds.shadow(positionLocal)
    color = color.mul(mix(vec3(1.08, 1.06, 1), vec3(0.56, 0.65, 0.78), shadow))
  }
  const canopy = valleyShadow(profile)
  mat.colorNode = canopy ? color.mul(canopy.shade) : color
  function dispose() {
    canopy?.dispose()
    stubble.dispose()
    gravel.dispose()
  }
  return { mat, dispose, canopy }
}
