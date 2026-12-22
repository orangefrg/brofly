import * as T from 'three/webgpu'
import { clamp, ease } from './flight.ts'
import type { QualityProfile } from './quality.ts'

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

export function mountains(profile: QualityProfile) {
  const cols = profile.peakCols,
    rows = profile.peakRows
  const geometry = new T.PlaneGeometry(1, 1, cols, rows)
  const positions = geometry.getAttribute('position')
  const rgb = new Float32Array(positions.count * 3)
  const color = new T.Color(),
    snow = new T.Color(0xffeee0)
  const mist = new T.Color(0xa9b0c1),
    shadow = new T.Color(0x213043)
  const sun = new T.Vector3(0.42, 0.11, -1).normalize()
  const normal = new T.Vector3()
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
  geometry.computeVertexNormals()
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i),
      z = positions.getZ(i)
    normal.fromBufferAttribute(geometry.attributes.normal, i)
    if (normal.y < 0) normal.negate()
    const d = Math.hypot(x, z - 1000)
    const rock = noise(x * 0.008, z * 0.008)
    const light = clamp(normal.dot(sun) * 1.5 + 0.23)
    const cap = ease((y - 960 + 700 * (rock - 0.5)) / 390) * ease((normal.y - 0.22) * 2.4)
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
  geometry.computeBoundingSphere()
  return new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide, fog: false }),
  )
}

// Rain falls in world space and wraps in a small box around the camera.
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
  function fly(
    dt: number,
    camera: T.Camera,
    amount: number,
    wind: T.Vector3,
    velocity: T.Vector3,
    absoluteTime?: number,
  ) {
    mesh.visible = amount > 0
    if (!mesh.visible) return
    streak.copy(wind)
    streak.y -= 13
    // Live rain drifts even before takeoff. A capture at a chosen time
    // uses its wind sample alone and is independent of earlier frames.
    if (absoluteTime === undefined) drift.addScaledVector(streak, dt)
    else drift.copy(streak).multiplyScalar(absoluteTime)
    streak.sub(velocity)
    draw(camera, Math.ceil(count * amount))
  }
  return { mesh, update, fly, setDetail }
}
