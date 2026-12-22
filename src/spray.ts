import * as T from 'three/webgpu'
import { attribute, cameraPosition, positionWorld, smoothstep, texture, vec4 } from 'three/tsl'
import { clamp } from './flight.ts'
import { wheelPoints } from './gear.ts'
import { groundRoughnessAt, relief } from './ground-surface.ts'
import type { QualityProfile } from './quality.ts'
import type { RainLight } from './rain.ts'
import { DT, type FlightSim } from './simulation.ts'
import { bedAt, groundAt, rng, WATER } from './terrain.ts'
import { Wake } from './wake.ts'
import { waterSample } from './water.ts'

const lifetime = 1.2
type Source = 'wheel' | 'prop' | 'wing'

// Use the same runway/apron, lawn, rough field and bank masks that the
// tires ride. Unmown fields approximate exposed soil between crop rows.
function surface(x: number, z: number, bed: number) {
  const roughness = groundRoughnessAt(x, z, bed)
  if (roughness === relief.runway) return 'pavement'
  if (roughness >= relief.rough || roughness <= relief.road) return 'rock'
  if (roughness <= relief.grass) return 'grass'
  return 'soil'
}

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
export function createSpray(profile: QualityProfile, rain?: RainLight) {
  const layers = { low: 1, balanced: 2, high: 3, ultra: 4 }[profile.id]
  // Each layer has up to seven particles per tire plus one mist/drop
  // pair in the slipstream and one pair under each wing per tick.
  const capacity = Math.ceil(lifetime / DT) * layers * (3 * 7 + 3 * 2)
  const counts = { wheel: 0, prop: 0, wing: 0 }
  const particles = Array.from({ length: capacity }, () => ({
    source: 'wheel' as Source,
    birth: 0,
    base: 0,
    origin: new T.Vector3(),
    velocity: new T.Vector3(),
    wind: new T.Vector3(),
    dragTime: 0,
    radius: 0,
    growth: 0,
    opacity: 0,
  }))
  const positions = new T.BufferAttribute(new Float32Array(capacity * 12), 3)
  const bases = new T.BufferAttribute(new Float32Array(capacity * 4), 1)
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
  geometry.setAttribute('sprayBase', bases.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('color', colors.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('uv', uv)
  geometry.setDrawRange(0, 0)
  const map = plumeTexture()
  const material = new T.MeshBasicNodeMaterial({
    color: 0xd4dfea,
    map,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
  })
  if (rain) {
    const tint = rain.tint(positionWorld.sub(cameraPosition))
    material.colorNode = texture(map).mul(vec4(tint, 1))
  }
  // Feather the base of each sheet at its launch surface. The river sits
  // several metres below the runway, and the banks rise on either side.
  material.opacityNode = smoothstep(0, 0.085, positionWorld.y.sub(attribute('sprayBase', 'float')))
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Wheel and airflow spray'
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 10

  const preview = new Wake()
  let wake = preview
  const air = new T.Vector3()
  const current = new T.Vector3()
  const relative = new T.Vector3()
  const right = new T.Vector3()
  const up = new T.Vector3()
  const patch = new T.Vector3()
  const water = waterSample()
  let flight: FlightSim | undefined
  let last = 0
  let random = rng(4136)
  let scatter = rng(7019)
  let cursor = 0
  let count = 0
  let warmed = false
  let detail = 1

  function setDetail(value: number) {
    detail = 0.5 + 0.5 * clamp(value)
  }

  function launch(source: Source, sim: FlightSim, base: number) {
    const p = particles[cursor]
    cursor = (cursor + 1) % capacity
    count = Math.min(capacity, count + 1)
    p.source = source
    p.birth = sim.time
    p.base = base
    p.wind.copy(air)
    return p
  }

  function tires(sim: FlightSim) {
    const beadOpacity = Math.min(1, 0.8 / Math.sqrt(layers * detail))
    for (let w = 0; w < wheelPoints.length; w++) {
      const wheel = sim.gearState.wheels[w]
      const water = wheel.waterMm
      if (!wheel.contact || !wheel.load || !water) continue
      // Each strut has its own ground velocity in a turn or a wing drop.
      const [dx, dy, dz] = wheelPoints[w]
      patch.set(dx, dy + wheel.compression, dz)
      const { x: vx, z: vz } = current
        .crossVectors(sim.omega, patch)
        .applyQuaternion(sim.orientation)
        .add(sim.velocity)
      const speed = Math.hypot(vx, vz)
      if (speed < 1.5) continue
      const launchSpeed = Math.min(speed, 40)
      const film = clamp(water / 4)
      const spread = 0.63 + 0.37 * film
      const jets = 2 * Math.ceil(layers * detail * (0.42 + 0.58 * film))
      const beads = Math.ceil(5 * layers * detail * (0.18 + 0.82 * film) * clamp(speed / 24))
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
        const p = launch('wheel', sim, y)
        // Eject a pair of low fans off the tire shoulders. The finer mist
        // loses momentum quickly while larger droplets clear the outer edge.
        const mist = i < jets
        const sign = mist ? (i % 2 ? 1 : -1) : random() < 0.5 ? -1 : 1
        const side = sign * spread * (mist ? 0.035 + random() * 0.17 : 0.04 + random() * 0.32)
        const forward = random() * 0.42
        const lift = launchSpeed * spread * (mist ? 0.07 + random() * 0.19 : 0.025 + random() * 0.18)
        // The solver reports contact before integration. Distribute samples
        // along the tire's travel over this tick to avoid a chain of puffs.
        const travel = random() * DT
        const lateral = (sign * width * 0.44) / speed
        p.origin.set(x + vx * travel - vz * lateral, y + 0.05, z + vz * travel + vx * lateral)
        p.velocity.set(vx * forward - vz * side, lift, vz * forward + vx * side)
        p.dragTime = mist ? 0.16 + random() * 0.09 : 0.48 + random() * 0.38
        p.radius = mist ? 0.155 * spread : 0.008 + random() * 0.015
        p.growth = mist ? (1.1 + 0.85 * random()) * spread * clamp(speed / 24) : 0
        p.opacity = strength * (mist ? (0.37 + 0.21 * film) / jets : beadOpacity)
      }
    }
  }

  function sheets(sim: FlightSim) {
    const sin = Math.sin(sim.heading)
    const cos = Math.cos(sim.heading)
    const samples = Math.ceil(layers * detail)
    // Probe the actual ground wake, including its delay, wind drift,
    // ground clearance and signed lift. The propeller scours aft along
    // the centreline. Loaded wings squeeze water out towards each tip.
    for (let side = -1; side <= 1; side++) {
      for (let i = 0; i < samples; i++) {
        const span = side ? side * (2.7 + 1.65 * scatter()) : (scatter() - 0.5) * 1.35
        const aft = 2.25 + 1.5 * scatter()
        const x = sim.position.x + cos * span - sin * aft
        const z = sim.position.z + sin * span + cos * aft
        const wash = wake.sample(x, z, current)
        const speed = side ? side * (wash.x * cos + wash.z * sin) : wash.z * cos - wash.x * sin
        // Idle exhaust and small wing loads leave ripples, not a white plume.
        const energy = side ? clamp((speed - 1.8) / 5) : clamp((speed - 12) / 16)
        if (!energy) continue
        const bed = bedAt(x, z)
        const pool = bed < WATER ? sim.water.sample(x, z, sim.time, water) : null
        const type = pool ? undefined : surface(x, z, bed)
        const mm = pool ? 1000 * pool.depth : sim.film.depthAt(x, z, type)
        if (mm < 0.02) continue
        const y = pool ? pool.height : type === 'pavement' ? groundAt(0, 0) : bed
        const flow = pool ? pool.velocity : sim.film.runoffAt(x, z, type)
        const strength = energy * Math.sqrt(clamp(mm / 4))
        sim.weather.sample(x, y, z, sim.time, sim.wind, air).add(wash)
        for (let j = 0; j < 2; j++) {
          const mist = j === 0
          const p = launch(side ? 'wing' : 'prop', sim, y)
          const sweep = (mist ? 0.34 : 0.14) + 0.21 * scatter()
          const lift = (0.5 + energy) * (1.05 + 1.95 * scatter())
          p.origin.set(x, y + 0.045, z)
          p.velocity.set(flow.x + sweep * wash.x, lift, flow.z + sweep * wash.z)
          p.dragTime = mist ? 0.13 + 0.06 * scatter() : 0.42 + 0.31 * scatter()
          p.radius = mist ? 0.16 + 0.08 * scatter() : 0.008 + 0.012 * scatter()
          p.growth = mist ? 0.45 + 0.65 * energy : 0
          p.opacity = strength * (mist ? 0.34 / samples : 0.7 / Math.sqrt(samples))
        }
      }
    }
  }

  function step(sim: FlightSim, time = sim.time) {
    // Live downwash belongs to the solver and also drives the water surface.
    // Only the parked preview has a separate disposable trail.
    wake = sim.time ? sim.wake : preview
    if (!sim.time) preview.step(sim, time)
    if (sim !== flight || sim.time < last) {
      flight = sim
      count = cursor = 0
      random = rng(4136)
      scatter = rng(7019)
    } else if (sim.time === last) return
    last = sim.time
    if (!sim.time) return
    tires(sim)
    if (wake.active) sheets(sim)
  }

  function update(sim: FlightSim, camera: T.Camera, time = sim.time) {
    step(sim, time)
    right.set(1, 0, 0).applyQuaternion(camera.quaternion)
    up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    let drawn = 0
    counts.wheel = counts.prop = counts.wing = 0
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
      if (current.y + radius < p.base) continue
      // Expanding mist becomes optically thinner as it spreads. This keeps
      // the three overlapping fans translucent from directly behind.
      const dilution = 1 + 8 * (p.growth * age) ** 2
      const opacity = (p.opacity * (1 - age / lifetime) ** 2) / dilution
      if (opacity < 0.5 / 255) continue
      // Elongate sheets along the surface jet. Individual drops streak
      // along their apparent motion during a short camera exposure.
      const sheet = p.source !== 'wheel' && p.growth > 0
      if (sheet) relative.set(p.velocity.x, 0, p.velocity.z).normalize()
      else {
        relative
          .copy(p.velocity)
          .lerp(p.wind, dt / p.dragTime)
          .sub(sim.velocity)
        relative.y -= 9.81 * dt
      }
      const rx = relative.dot(right)
      const ry = relative.dot(up)
      const stretch = sheet
        ? 1.7 * radius
        : (p.growth ? 0.014 : 0.0032) / Math.max(1, Math.hypot(rx, ry))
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
        bases.setX(k, p.base)
      }
      drawn++
      counts[p.source]++
    }
    // A dry flight can still skim the river. Prewarm on either launch.
    mesh.visible = drawn > 0 || (!warmed && sim.time === 0)
    warmed ||= mesh.visible
    geometry.setDrawRange(0, drawn * 6)
    if (drawn) {
      for (const attribute of [positions, colors, bases]) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, drawn * 4 * attribute.itemSize)
        attribute.needsUpdate = true
      }
    }
  }
  return {
    mesh,
    counts,
    get wake() {
      return wake
    },
    step,
    update,
    setDetail,
  }
}
