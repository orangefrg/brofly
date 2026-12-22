import * as T from 'three/webgpu'
import { positionWorld, smoothstep } from 'three/tsl'
import { clamp } from './flight.ts'
import type { QualityProfile } from './quality.ts'
import { DT, type FlightSim } from './simulation.ts'
import { groundAt, rng } from './terrain.ts'
import { Wake } from './wake.ts'

const lifetime = 1.2

function plumeTexture() {
  const size = 64
  const rand = rng(2891)
  const pixels = new Uint8Array(size * size * 4).fill(255)
  for (let i = 0; i < size * size; i++) {
    const x = (2 * (i % size) + 1) / size - 1
    const y = (2 * Math.floor(i / size) + 1) / size - 1
    const edge = Math.max(0, 1 - x * x - y * y)
    pixels[4 * i + 3] = 255 * edge ** 1.5 * (0.54 + 0.46 * rand())
  }
  const map = new T.DataTexture(pixels, size, size)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.needsUpdate = true
  return map
}

// One batch of soft camera-facing quads. Emission happens on physics ticks,
// even when a replay seek advances through touchdown without drawing a frame.
export function createSpray(profile: QualityProfile) {
  const layers = { low: 1, balanced: 2, high: 3, ultra: 4 }[profile.id]
  // Two mist jets and up to five ballistic droplets per layer, per tire.
  const capacity = Math.ceil(lifetime / DT) * 3 * layers * 7
  const particles = Array.from({ length: capacity }, () => ({
    birth: 0,
    origin: new T.Vector3(),
    velocity: new T.Vector3(),
    wind: new T.Vector3(),
    dragTime: 0,
    radius: 0,
    growth: 0,
    opacity: 0,
  }))
  const positions = new T.BufferAttribute(new Float32Array(capacity * 12), 3)
  const colors = new T.BufferAttribute(new Uint8Array(capacity * 16).fill(255), 4, true)
  const uv = new T.BufferAttribute(new Float32Array(capacity * 8), 2)
  const indices = []
  for (let i = 0; i < capacity; i++) {
    const j = 4 * i
    indices.push(j, j + 1, j + 2, j, j + 2, j + 3)
    uv.set([0, 0, 1, 0, 1, 1, 0, 1], 8 * i)
  }
  const geometry = new T.BufferGeometry()
  geometry.setIndex(indices)
  geometry.setAttribute('position', positions.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('color', colors.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('uv', uv)
  geometry.setDrawRange(0, 0)
  const material = new T.MeshBasicNodeMaterial({
    color: 0xd4dfea,
    map: plumeTexture(),
    transparent: true,
    depthWrite: false,
    vertexColors: true,
  })
  // Both strips use the same flat surface. Feather the intersection where
  // the lower half of a freshly emitted billboard meets the pavement.
  const runway = groundAt(0, 0)
  material.opacityNode = smoothstep(runway, runway + 0.085, positionWorld.y)
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 10

  const wake = new Wake()
  const air = new T.Vector3()
  const current = new T.Vector3()
  const relative = new T.Vector3()
  const right = new T.Vector3()
  const up = new T.Vector3()
  let flight: FlightSim | undefined
  let last = 0
  let random = rng(4136)
  let cursor = 0
  let count = 0
  let warmed = false
  let detail = 1

  function setDetail(value: number) {
    detail = 0.5 + 0.5 * clamp(value)
  }

  function step(sim: FlightSim, time = sim.time) {
    wake.step(sim, time)
    if (sim !== flight || sim.time < last) {
      flight = sim
      count = cursor = 0
      random = rng(4136)
    } else if (sim.time === last) return
    last = sim.time
    const water = sim.weather.waterMm
    if (!water || !sim.time) return
    const { x: vx, z: vz } = sim.velocity
    const speed = Math.hypot(vx, vz)
    if (speed < 1.5) return
    const film = clamp(water / 4)
    const spread = 0.63 + 0.37 * film
    const jets = 2 * Math.ceil(layers * detail * (0.42 + 0.58 * film))
    const beads = Math.ceil(5 * layers * detail * (0.18 + 0.82 * film) * clamp(speed / 24))
    const beadOpacity = Math.min(1, 0.8 / Math.sqrt(layers * detail))
    const launch = Math.min(speed, 40)
    for (const wheel of sim.gearState.wheels) {
      if (!wheel.contact || !wheel.paved || !wheel.load) continue
      const { x, y, z } = wheel.point
      // Displaced litres per second, including on free-rolling tires.
      const width = wheel.nose ? 0.114 : 0.146
      const flow = speed * water * width
      const strength =
        Math.sqrt(clamp(flow / 18) * clamp(wheel.load / (wheel.nose ? 600 : 1400))) *
        clamp((speed - 1.5) / 12)
      sim.weather.sample(x, y, z, sim.time, sim.wind, air)
      air.add(wake.sample(x, z, current))
      for (let i = 0; i < jets + beads; i++) {
        const p = particles[cursor]
        cursor = (cursor + 1) % capacity
        count = Math.min(capacity, count + 1)
        // Eject a pair of low fans off the tire shoulders. The finer mist
        // loses momentum quickly while larger droplets clear the outer edge.
        const mist = i < jets
        const sign = mist ? (i % 2 ? 1 : -1) : random() < 0.5 ? -1 : 1
        const side = sign * spread * (mist ? 0.035 + random() * 0.17 : 0.04 + random() * 0.32)
        const forward = random() * 0.42
        const lift = launch * spread * (mist ? 0.07 + random() * 0.19 : 0.025 + random() * 0.18)
        // The solver reports contact before integration. Distribute samples
        // along the tire's travel over this tick to avoid a chain of puffs.
        const travel = random() * DT
        const lateral = (sign * width * 0.44) / speed
        p.birth = sim.time
        p.origin.set(x + vx * travel - vz * lateral, y + 0.05, z + vz * travel + vx * lateral)
        p.velocity.set(vx * forward - vz * side, lift, vz * forward + vx * side)
        p.wind.copy(air)
        p.dragTime = mist ? 0.16 + random() * 0.09 : 0.48 + random() * 0.38
        p.radius = mist ? 0.155 * spread : 0.008 + random() * 0.015
        p.growth = mist ? (1.1 + 0.85 * random()) * spread * clamp(speed / 24) : 0
        p.opacity = strength * (mist ? (0.37 + 0.21 * film) / jets : beadOpacity)
      }
    }
  }

  function update(sim: FlightSim, camera: T.Camera, time = sim.time) {
    step(sim, time)
    right.set(1, 0, 0).applyQuaternion(camera.quaternion)
    up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    let drawn = 0
    for (let i = 0; i < count; i++) {
      const p = particles[(cursor + capacity - 1 - i) % capacity]
      const age = sim.time - p.birth
      if (age >= lifetime) {
        count = i
        break
      }
      // Analytic linear drag relative to the air at emission. Fine mist
      // follows the wind quickly while larger drops take a ballistic arc.
      const dt = -p.dragTime * Math.expm1(-age / p.dragTime)
      current
        .copy(p.origin)
        .addScaledVector(p.velocity, dt)
        .addScaledVector(p.wind, age - dt)
      current.y -= 9.81 * p.dragTime * (age - dt)
      const radius = p.radius + p.growth * age
      if (current.y + radius < runway) continue
      // Expanding mist becomes optically thinner as it spreads. This keeps
      // the three overlapping fans translucent from directly behind.
      const dilution = 1 + 8 * (p.growth * age) ** 2
      const opacity = (p.opacity * (1 - age / lifetime) ** 2) / dilution
      if (opacity < 0.5 / 255) continue
      // Stretch each droplet along its apparent motion during a short
      // exposure. Keep the streak centred on the ballistic trajectory.
      relative
        .copy(p.velocity)
        .lerp(p.wind, dt / p.dragTime)
        .sub(sim.velocity)
      relative.y -= 9.81 * dt
      const rx = relative.dot(right)
      const ry = relative.dot(up)
      const stretch = (p.growth ? 0.014 : 0.0032) / Math.max(1, Math.hypot(rx, ry))
      for (let j = 0; j < 4; j++) {
        const k = drawn * 4 + j
        const u = j === 1 || j === 2 ? 1 : -1
        const v = j < 2 ? -1 : 1
        const along = stretch * (rx * u + ry * v)
        const a = u * radius + along * rx
        const b = v * radius + along * ry
        positions.setXYZ(
          k,
          current.x + a * right.x + b * up.x,
          current.y + a * right.y + b * up.y,
          current.z + a * right.z + b * up.z,
        )
        colors.setW(k, opacity)
      }
      drawn++
    }
    // Submit an empty draw once during wet preflight so the first contact
    // does not have to compile the particle material.
    mesh.visible = drawn > 0 || (!warmed && sim.time === 0 && sim.weather.waterMm > 0)
    warmed ||= mesh.visible
    geometry.setDrawRange(0, drawn * 6)
    if (drawn) {
      for (const attribute of [positions, colors]) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, drawn * 4 * attribute.itemSize)
        attribute.needsUpdate = true
      }
    }
  }
  return { mesh, wake, step, update, setDetail }
}
