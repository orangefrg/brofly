import * as T from 'three/webgpu'
import {
  attribute,
  lightTargetDirection,
  mix,
  normalLocal,
  normalView,
  output,
  positionLocal,
  positionView,
  positionViewDirection,
  reference,
  renderGroup,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { createSky } from './clouds.ts'
import { clamp, ease } from './flight.ts'
import type { QualityProfile } from './quality.ts'
import { fogDensity } from './weather.ts'

export function random(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}

// Local, periodic value noise. Four independent scales form the rock faces.
const rand = random(3238)
const values = Float32Array.from({ length: 256 * 256 }, rand)
function n(x: number, z: number) {
  return values[(x & 255) | ((z & 255) << 8)]
}
function noise(x: number, z: number) {
  const i = Math.floor(x),
    j = Math.floor(z),
    u = ease(x - i),
    v = ease(z - j)
  return (
    (n(i, j) * (1 - u) + n(i + 1, j) * u) * (1 - v) + (n(i, j + 1) * (1 - u) + n(i + 1, j + 1) * u) * v
  )
}

function ridgeline(profile: QualityProfile) {
  const cols = profile.peakCols,
    rows = profile.peakRows
  const geometry = new T.PlaneGeometry(1, 1, cols, rows)
  const positions = geometry.getAttribute('position')
  for (let j = 0; j <= rows; j++) {
    const distance = 6040 + (j / rows) * 10300
    for (let i = 0; i <= cols; i++) {
      const heading = (i / cols - 0.5) * 2 * Math.PI
      const x = Math.sin(heading) * distance,
        z = -Math.cos(heading) * distance
      const a = x * 0.00045,
        b = z * 0.00045
      let folds = 0,
        weight = 1
      let u = a + noise(a * 1.9, b * 1.9) * 0.35,
        v = b + noise(b * 2, a * 2) * 0.33
      for (let k = 0; k < 5; k++) {
        const r = 1 - Math.abs(noise(u, v) * 2 - 1)
        folds += weight * (r * r - 0.37)
        weight *= 0.53
        const f = u
        u = (0.79 * u - 0.61 * v) * 2.13
        v = (0.61 * f + 0.79 * v) * 2.13
      }
      const flank = noise(a * 0.58 + 9, b * 0.58)
      const range = ease((distance - 6040) / 1750)
      const outer = ease((distance - 6800) / 3700)
      // A saddle toward the setting sun lets the valley open to the west.
      const saddle = 1 - 0.6 * Math.exp(-(((heading - 0.41) / 0.19) ** 2))
      const height = range * (0.36 + 0.47 * outer) * (600 + 1280 * flank + 840 * folds) * saddle
      positions.setXYZ(j * (cols + 1) + i, x, Math.max(-15, height) - 80, z + 1000)
    }
  }
  geometry.computeBoundingSphere()
  return geometry
}

function snowCover(height: number, up: number, rock: number) {
  return ease((height - 960 + 700 * (rock - 0.5)) / 390) * ease((up - 0.22) * 2.4)
}

// The scripted replay keeps its baked colors and original, unlit material.
export function mountains(profile: QualityProfile) {
  const geometry = ridgeline(profile)
  geometry.computeVertexNormals()
  const positions = geometry.getAttribute('position')
  const rgb = new Float32Array(positions.count * 3)
  const color = new T.Color(),
    snow = new T.Color(0xffeee0)
  const mist = new T.Color(0xa9b0c1),
    shadow = new T.Color(0x213043)
  const sun = new T.Vector3(0.42, 0.11, -1).normalize()
  const normal = new T.Vector3()
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i),
      z = positions.getZ(i)
    normal.fromBufferAttribute(geometry.attributes.normal, i)
    if (normal.y < 0) normal.negate()
    const d = Math.hypot(x, z - 1000)
    const rock = noise(x * 0.008, z * 0.008)
    const light = clamp(normal.dot(sun) * 1.5 + 0.23)
    const cap = snowCover(y, normal.y, rock)
    const gold = Math.pow(Math.max(0, (x * 0.42 - (z - 1000)) / (d * 1.085)), 10)
    color.copy(shadow).multiplyScalar(0.5 + 0.9 * light + 0.3 * rock)
    color.lerp(snow, cap * (0.34 + 0.66 * light))
    color.r *= 0.72 + 0.75 * light
    color.b *= 1.12 - 0.36 * light
    const haze = clamp(0.42 + 0.18 * ease((d - 6700) / 8000) + 0.32 * (1 - ease(y / 1700)) + 0.06 * gold)
    color.lerp(mist, haze * 0.82)
    color.r += gold * 0.21
    color.g += gold * 0.065
    color.b += gold * 0.005
    color.toArray(rgb, i * 3)
  }
  geometry.setAttribute('color', new T.BufferAttribute(rgb, 3))
  return new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false }),
  )
}

// PlaneGeometry's winding points down after wrapping it around the valley.
// Turn the faces up for lighting and smooth the two ends of the circle together.
function alpineGeometry(profile: QualityProfile) {
  const geometry = ridgeline(profile)
  const indices = geometry.index!.array
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]
    indices[i] = indices[i + 1]
    indices[i + 1] = a
  }
  geometry.computeVertexNormals()
  const p = geometry.getAttribute('position')
  const n = geometry.getAttribute('normal')
  const seam = new T.Vector3()
  const end = new T.Vector3()
  for (let i = 0; i < p.count; i += profile.peakCols + 1) {
    const j = i + profile.peakCols
    p.setXYZ(j, p.getX(i), p.getY(i), p.getZ(i))
    seam.fromBufferAttribute(n, i).add(end.fromBufferAttribute(n, j)).normalize()
    n.setXYZ(i, seam.x, seam.y, seam.z)
    n.setXYZ(j, seam.x, seam.y, seam.z)
  }
  const snow = new Float32Array(p.count)
  for (let i = 0; i < snow.length; i++) {
    const rock = noise(p.getX(i) * 0.008, p.getZ(i) * 0.008)
    snow[i] = snowCover(p.getY(i), n.getY(i), rock)
  }
  geometry.setAttribute('snowCover', new T.BufferAttribute(snow, 1))
  return geometry
}

// RG stores the slope of the rock relief, B the height and A the fraction
// of bright ice facets. Average all four channels over the pixel footprint.
function reliefTexture() {
  const pixels = new Uint8Array(256 * 256 * 4)
  const rand = random(3491)
  for (let z = 0; z < 256; z++) {
    for (let x = 0; x < 256; x++) {
      const i = (x + z * 256) * 4
      pixels[i] = 127.5 * (1 + n(x - 1, z) - n(x + 1, z))
      pixels[i + 1] = 127.5 * (1 + n(x, z - 1) - n(x, z + 1))
      pixels[i + 2] = 255 * n(x, z)
      pixels[i + 3] = rand() > 0.935 ? 255 : 0
    }
  }
  const relief = new T.DataTexture(pixels, 256, 256)
  relief.wrapS = relief.wrapT = T.RepeatWrapping
  relief.magFilter = T.LinearFilter
  relief.minFilter = T.LinearMipmapLinearFilter
  relief.generateMipmaps = true
  relief.anisotropy = 4
  relief.needsUpdate = true
  return relief
}

export function playableMountains(
  profile: QualityProfile,
  sky: ReturnType<typeof createSky>,
  sun: T.DirectionalLight,
) {
  const scale = 1.62
  const relief = reliefTexture()
  const material = new T.MeshStandardNodeMaterial({ map: relief, fog: false })
  // Use the ring's own frame, so moving its center cannot slide texture
  // detail or the mist over the slopes. The two scales break up the snow line.
  const p = positionLocal
  const strata = texture(relief, p.xz.add(p.y.mul(vec2(0.45, 1.7))).div(16900))
  const facets = texture(relief, p.xz.add(p.y.mul(vec2(-0.22, 0.3))).div(2950))
  const grain = mix(strata.b, facets.b, 0.31)
  const cap = attribute('snowCover', 'float')
  const snow = cap.add(cap.mul(cap.oneMinus()).mul(grain.mul(2).sub(1)))
  // Drizzle wets the ledges well before rain obscures the range.
  const wet = smoothstep(0.34, 0.68, grain).mul(smoothstep(0, 0.08, sky.rain))
  const slate = vec3(0.089, 0.108, 0.14).mul(grain.add(0.5)).mul(wet.mul(-0.48).add(1))
  material.colorNode = mix(slate, vec3(0.82, 0.88, 0.95), snow)
  material.roughnessNode = mix(mix(0.9, 0.22, wet), 0.47, snow)
  const slope = mix(strata.rg, facets.rg, 0.22)
    .sub(0.5)
    .mul(mix(0.91, 0.23, snow))
  material.normalNode = transformNormalToView(normalLocal.add(vec3(slope.x, 0, slope.y)))

  // Add fine reflections to the broad standard-material specular lobe.
  // Subpixel flecks converge to their mean via mipmaps and fade on the far range.
  const distance = positionView.length()
  const light = lightTargetDirection(sun)
  const half = light.add(positionViewDirection).normalize()
  const lit = smoothstep(0, 0.3, normalView.dot(light))
  const sparkle = normalView.dot(half).clamp(0, 1).pow(32).mul(lit).mul(snow).mul(facets.a)
  const strength = smoothstep(14600, profile.id === 'ultra' ? 25900 : 22500, distance).oneMinus()
  const sunlight = uniform(sun.color)
    .setGroup(renderGroup)
    .mul(reference('intensity', 'float', sun).setGroup(renderGroup))
  material.emissiveNode = sunlight.mul(sparkle).mul(strength)

  // A moving veil following the middle contours, densest in damp air.
  // Use the same integrated wind displacement as the deck and cloud shadows.
  const windUV = p.xz.mul(scale).sub(sky.drift)
  const wisps = texture(sky.map, windUV.div(2150)).r
  const level = p.y.add(wisps.sub(0.5).mul(420)).add(strata.b.sub(0.5).mul(95))
  const band = smoothstep(80, 345, level.sub(730).abs()).oneMinus()
  const mist = band.mul(smoothstep(0.38, 0.74, wisps)).mul(mix(0.51, 0.88, sky.cover))

  // The high ridges sit above the dense valley haze. Reduce only the
  // dry component of extinction with height, leaving rain at full strength.
  const thinAir = mix(0.17, 0.74, smoothstep(0, 1250, p.y))
  const transmission = sky
    .transmission(thinAir.mul(sky.extinction.min(fogDensity(0))))
    .mul(mist.oneMinus())
  // Forward scattering follows the actual light and vanishes in dense fog.
  const towardSun = light.dot(positionViewDirection).negate().clamp(0, 1).pow(14)
  const haze = sky.fogLight.add(sunlight.mul(towardSun).mul(transmission).mul(0.22))
  material.outputNode = vec4(mix(haze, output.rgb, transmission), 1)

  const mesh = new T.Mesh(alpineGeometry(profile), material)
  mesh.name = 'Alpine ridges'
  mesh.scale.setScalar(scale)
  return mesh
}

// Keep the pine-bend-v1 scripted workload and its original line counts.
export function shower(profile: QualityProfile) {
  const count = profile.rainDrops
  const opacity = 0.255
  let fraction = 1
  const random01 = random(17)
  const starts = Float32Array.from({ length: count * 4 }, random01)
  const geo = new T.BufferGeometry()
  const vertices = new T.BufferAttribute(new Float32Array(count * 6), 3).setUsage(T.DynamicDrawUsage)
  geo.setAttribute('position', vertices)
  const material = new T.LineBasicMaterial({
    color: 0xd2e0e4,
    transparent: true,
    opacity,
    depthWrite: false,
  })
  const mesh = new T.LineSegments(geo, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 20
  const drift = new T.Vector3()
  const streak = new T.Vector3()
  function setDetail(detail: number) {
    fraction = 0.5 + 0.5 * clamp(detail)
  }
  function draw(camera: T.Camera, requested: number) {
    // Keep a stable subset of the seeded drops and compensate their opacity
    // so a change in rendering cost doesn't look like a change in weather.
    const drops = Math.ceil(requested * fraction)
    material.opacity = drops ? opacity * (requested / drops) : opacity
    const p = camera.position
    const size = 54
    geo.setDrawRange(0, drops * 2)
    for (let i = 0; i < drops; i++) {
      const j = i * 4
      const x = ((((starts[j] * size + drift.x - p.x) % size) + size) % size) - size / 2
      const y = ((((starts[j + 1] * size + drift.y - p.y) % size) + size) % size) - size / 2
      const z = ((((starts[j + 2] * size + drift.z - p.z) % size) + size) % size) - size / 2
      const scale = (0.003 + 0.007 * starts[j + 3]) * clamp((x * x + y * y + z * z) / 32)
      vertices.setXYZ(i * 2, x, y, z)
      vertices.setXYZ(i * 2 + 1, x + streak.x * scale, y + streak.y * scale, z + streak.z * scale)
    }
    vertices.clearUpdateRanges()
    if (drops < count) vertices.addUpdateRange(0, drops * 6)
    vertices.needsUpdate = true
    mesh.position.copy(p)
  }
  // Absolute time keeps benchmark seeks repeatable.
  function update(t: number, camera: T.Camera, speed: number) {
    mesh.visible = true
    drift.set(4 * t, -13 * t, 0)
    streak.set(4, -13, speed)
    draw(camera, count)
  }
  return { mesh, update, setDetail }
}
