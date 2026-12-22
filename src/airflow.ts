import * as T from 'three/webgpu'
import {
  attribute,
  cameraProjectionMatrix,
  cameraWorldMatrix,
  mix,
  modelViewMatrix,
  positionGeometry,
  smoothstep,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
  viewportSize,
} from 'three/tsl'
import type { WingSection } from './aerodynamics.ts'
import { exhaustPoints, wingtipPoints } from './airframe-points.ts'
import { panelAngle, rudderTravel } from './control-surfaces.ts'
import { daylightAt } from './daylight.ts'
import { clamp, ease } from './flight.ts'
import type { QualityProfile } from './quality.ts'
import type { FlightSim } from './simulation.ts'
import { rng } from './terrain.ts'
import { DT } from './timestep.ts'

// Visual proxy for the local pressure deficit. Each strip already includes
// its share of the moving panel's lift. Require both circulation and speed
// so a large angle at taxi speed never leaves a trail.
export function condensation(strip: WingSection, density: number, humidity: number) {
  const pressure = Math.abs(strip.lift) / strip.area
  const cl = pressure / Math.max(1, 0.5 * density * strip.speed ** 2)
  const bend = Math.abs(strip.panel?.deflection ?? 0)
  const load = ease((cl + bend * 0.55 - 0.27) / 1.02) * ease((pressure - 65) / 330)
  const separation = Math.max(strip.separation, strip.panel?.separation ?? 0)
  return ease((humidity - 0.78) / 0.21) * ease((strip.speed - 9) / 12) * load * (1 - 0.9 * separation)
}

// A diagram in body coordinates, kept separate from the transient mist.
// Trace all twelve wing strips, six tailplane strips and three fin strips.
function streamlines() {
  const segments = 48
  const stride = (segments + 1) * 2
  const vertices = stride * 21
  const positions = new T.BufferAttribute(new Float32Array(vertices * 3), 3)
  const tangents = new T.BufferAttribute(new Float32Array(vertices * 3), 3)
  const edges = new T.BufferAttribute(new Float32Array(vertices * 2), 2)
  const colors = new T.BufferAttribute(new Float32Array(vertices * 4), 4)
  const geometry = new T.BufferGeometry()
  const indices = []
  for (let i = 0; i < vertices; i += 2) {
    if (i % stride) indices.push(i - 2, i - 1, i, i, i - 1, i + 1)
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', positions.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('flowTangent', tangents.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('uv', edges.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('color', colors.setUsage(T.DynamicDrawUsage))
  const material = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
    fog: false,
  })
  // Expand each pair perpendicular to the projected tangent in pixels.
  // A dark keyline separates the bright core from paint, clouds and snow.
  const projection = cameraProjectionMatrix.mul(modelViewMatrix)
  const clip = projection.mul(vec4(positionGeometry, 1))
  const delta = projection.mul(vec4(attribute('flowTangent', 'vec3'), 0))
  const dir = delta.xy.mul(clip.w).sub(clip.xy.mul(delta.w)).mul(viewportSize)
  const across = vec2(dir.y.negate(), dir.x).div(dir.length().max(0.0001))
  const width = uv().y.mul(1.3).add(4.6).mul(viewportSize.y.div(900).clamp(0.8, 1.2))
  const offset = across.mul(uv().x).mul(width).mul(clip.w).div(viewportSize)
  material.vertexNode = clip.add(vec4(offset, 0, 0))
  const ink = varying(attribute('color', 'vec4'))
  const core = mix(ink.rgb, vec3(1), uv().y.mul(0.56))
  material.colorNode = mix(core, vec3(0.004, 0.012, 0.025), smoothstep(0.34, 0.68, uv().x.abs()))
  material.opacityNode = ink.a.mul(smoothstep(0.72, 1, uv().x.abs()).oneMinus())
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Training streamlines'
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 23

  function update(sim: FlightSim, time: number) {
    mesh.position.copy(sim.position)
    mesh.quaternion.copy(sim.orientation)
    let k = 0
    for (const surface of [sim.sections, sim.aero.tailSections, sim.aero.finSections]) {
      for (const s of surface) {
        const fin = 'swirl' in s
        const wing = surface === sim.sections
        const { panel, chord, offset } = s
        // Parked control checks can move the actuators before the solver
        // has made its first aerodynamic evaluation.
        let angle = panel?.deflection ?? 0
        if (!sim.time && panel) {
          const degrees =
            panel.kind === 'rudder'
              ? sim.surfaces.rudder * rudderTravel
              : panelAngle(panel.kind, panel.side, sim.surfaces)
          angle = T.MathUtils.degToRad(degrees)
        }
        const trailing = fin ? s.panel.hinge.z + 0.25 * chord : s.trailingEdge
        const spoiler = 'spoiler' in s ? sim.surfaces.spoilers * s.spoiler : 0
        const separated = ease(Math.max(s.separation, panel?.separation ?? 0) / 0.32)
        const phase = 1.05 * k + time * 12
        const first = k
        for (let i = 0; i <= segments; i++) {
          const u = i / segments
          const t = u * 3 - 0.5 // local chord fraction
          const aft = Math.max(0, t - 0.75)
          const attached = aft * (1 - separated)
          const liftOff = ease((t - 0.13) / 0.96)
          const flutter = Math.sin(23 * t - phase) + 0.52 * Math.sin(41 * t - phase * 1.6)
          const height =
            chord *
            (0.058 +
              0.059 * Math.sin(Math.PI * clamp(t)) +
              Math.sin(clamp(s.alpha, -0.5, 0.5)) * Math.min(0, t) -
              attached * Math.sin(angle) +
              0.16 * spoiler * ease((t - 0.25) / 0.35) +
              separated * liftOff * (0.28 + 0.125 * flutter))
          const z = trailing + chord * (t - 1 - attached * (1 - Math.cos(angle)))
          const tip = wing ? 0.09 * ease((Math.abs(offset.x) - 5.1) / 0.27) : 0
          const pulse = ease(s.speed / 9) * (0.5 + 0.5 * Math.cos(10 * t - time * 19)) ** 4
          const opacity = ease(u * 9) * ease((1 - u) * 4) * (0.87 + 0.13 * pulse)
          for (let side = -1; side <= 1; side += 2) {
            positions.setXYZ(k, fin ? -height : offset.x, fin ? offset.y : offset.y + tip + height, z)
            edges.setXY(k, side, pulse)
            colors.setXYZW(k++, separated + 0.025, 0.95 - 0.68 * separated, 1 - separated, opacity)
          }
        }
        // Use a shared tangent on both adjacent triangles at each bend.
        for (let i = first; i < k; i += 2) {
          const a = Math.max(first, i - 2)
          const b = Math.min(k - 2, i + 2)
          const dx = positions.getX(b) - positions.getX(a)
          const dy = positions.getY(b) - positions.getY(a)
          const dz = positions.getZ(b) - positions.getZ(a)
          tangents.setXYZ(i, dx, dy, dz)
          tangents.setXYZ(i + 1, dx, dy, dz)
        }
      }
    }
    positions.needsUpdate = colors.needsUpdate = tangents.needsUpdate = edges.needsUpdate = true
  }
  return { mesh, update }
}

const lifetime = 0.46

export function createAirflow(profile: QualityProfile) {
  const root = new T.Group()
  const training = streamlines()
  const counts = { exhaust: 0, condensation: 0 }
  const layers = { low: 1, balanced: 2, high: 3, ultra: 4 }[profile.id]
  const capacity = Math.ceil(lifetime / DT) * (12 + exhaustPoints.length) * layers
  const pool = Array.from({ length: capacity }, () => ({
    birth: 0,
    life: 0,
    radius: 0,
    expansion: 0,
    opacity: 0,
    smoke: false,
    origin: new T.Vector3(),
    jet: new T.Vector3(),
    wind: new T.Vector3(),
  }))
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  )
  geometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  function buffer(name: string) {
    const attr = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4)
    geometry.setAttribute(name, attr.setUsage(T.DynamicDrawUsage))
    return attr
  }
  const puffs = buffer('puff')
  const shapes = buffer('shape')
  const tints = buffer('tint')
  const material = new T.MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  const center = attribute('puff', 'vec4')
  const shape = attribute('shape', 'vec4')
  const tint = attribute('tint', 'vec4')
  // Extend the footprint along the projected path to fill the space
  // between successive releases, especially in a fast side-on pass.
  const along = positionGeometry.dot(shape.xyz).div(shape.xyz.length().max(0.001))
  const offset = positionGeometry.mul(center.w).add(shape.xyz.mul(along))
  material.positionNode = center.xyz.add(cameraWorldMatrix.mul(vec4(offset, 0)).xyz)
  material.colorNode = varying(tint.xyz)
  material.opacityNode = varying(tint.w).mul(smoothstep(0, 1, uv().mul(2).sub(1).length()).oneMinus())
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'Condensation and exhaust'
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 11
  root.add(mesh, training.mesh)

  let detail = layers
  let count = 0,
    cursor = 0
  let flight: FlightSim | undefined
  let preview = false
  let last = -1
  function setDetail(value: number) {
    detail = Math.max(1, Math.round(layers * (0.5 + 0.5 * clamp(value))))
  }
  function release(time: number, smoke: boolean) {
    const p = pool[cursor]
    cursor = (cursor + 1) % capacity
    count = Math.min(count + 1, capacity)
    p.smoke = smoke
    p.birth = time
    return p
  }
  function emit(sim: FlightSim, tick: number) {
    const time = tick * DT
    const random = rng(Math.imul(tick + 678, 2654435761))
    if (sim.running && sim.powerKW > 0) {
      const power = clamp(sim.powerKW / 115)
      const wash = sim.propwash
      for (const outlet of exhaustPoints) {
        for (let i = 0; i < detail; i++) {
          const p = release(time, true)
          const { x, y, z } = p.origin
            .fromArray(outlet)
            .applyQuaternion(sim.orientation)
            .add(sim.position)
          sim.weather.sample(x, y, z, time, sim.wind, p.wind)
          p.wind.y += 0.45
          p.jet
            .set(random() * 1.2 - 0.6, -1.5 - random(), 3 + 0.82 * wash + 3 * power)
            .applyQuaternion(sim.orientation)
          p.life = lifetime / (1 + sim.airspeed / 35)
          p.radius = 0.058 + random() * 0.028
          p.expansion = 0.65 + random() * 0.65 + 0.025 * wash
          p.opacity = (0.09 + power * 0.18) / detail
        }
      }
    }
    const { humidity } = sim.weather.environment
    if (humidity <= 0.78) return
    const density = sim.density
    for (const s of sim.sections) {
      const strength = condensation(s, density, humidity)
      if (strength < 0.004) continue
      const tip = Math.abs(s.offset.x) > 5.1
      const bend = s.panel?.deflection ?? 0
      const flap = s.panel?.kind === 'flap' && Math.abs(bend) > 0.04
      const sep = Math.max(s.separation, s.panel?.separation ?? 0)
      const sign = Math.sign(s.lift)
      for (let i = 0; i < detail; i++) {
        if (random() < 0.85 * sep) continue
        const p = release(time, false)
        if (tip) p.origin.fromArray(wingtipPoints[s.side < 0 ? 0 : 1])
        else {
          const fromHinge = flap ? 0.25 : random() * 0.42 - 0.34
          const height = sign * (flap ? 0.025 : 0.1)
          p.origin.set(
            s.offset.x + ((random() - 0.5) * s.area) / s.chord,
            s.offset.y + height - Math.max(0, fromHinge) * s.chord * Math.sin(bend),
            s.trailingEdge + s.chord * (fromHinge * Math.cos(bend) - 0.25),
          )
        }
        p.origin.applyQuaternion(sim.orientation).add(sim.position)
        p.wind.copy(s.wind)
        const scatter = (tip ? 0.32 : 0.75) + 3.2 * sep
        const sink = (-s.lift / (density * s.area * s.speed)) * 0.21
        p.jet
          .set(
            (random() - 0.5) * scatter,
            sink - 2 * Math.sin(bend) + (random() - 0.5) * scatter,
            s.propwash,
          )
          .applyQuaternion(sim.orientation)
        p.life = (tip ? 0.4 : flap ? 0.24 : 0.11) * (1 - 0.65 * sep)
        p.radius = (tip ? 0.084 : flap ? 0.17 : 0.28) * (0.8 + 0.4 * random())
        p.expansion = (tip ? 0.45 : 1.15) + 2 * sep
        p.opacity = (strength * (tip ? 0.52 : 0.31)) / detail
      }
    }
  }
  function step(sim: FlightSim, time = sim.time) {
    const parked = sim.time === 0
    const tick = parked ? Math.floor(time / DT + 1e-8) : Math.round(time / DT)
    if (sim !== flight || tick < last || preview !== parked) {
      flight = sim
      preview = parked
      count = cursor = 0
      last = parked ? -1 : tick - 1
    }
    if (tick === last) return
    // The parked preview has no solver ticks. Fill just its live window.
    if (parked) {
      for (let i = Math.max(last + 1, tick - Math.ceil(lifetime / DT)); i <= tick; i++) emit(sim, i)
    } else emit(sim, tick)
    last = tick
  }
  const point = new T.Vector3(),
    velocity = new T.Vector3()
  const inverse = new T.Quaternion()
  function update(sim: FlightSim, camera: T.Camera, time = sim.time, showTraining = false) {
    step(sim, time)
    training.mesh.visible = showTraining
    if (showTraining) training.update(sim, time)
    counts.exhaust = counts.condensation = 0
    inverse.copy(camera.quaternion).invert()
    const light = 0.13 + 0.87 * daylightAt(sim.weather.environment.hour, time).daylight
    let drawn = 0
    for (let i = 0; i < count; i++) {
      const p = pool[(cursor + capacity - 1 - i) % capacity]
      const age = Math.max(0, time - p.birth)
      if (age >= lifetime) {
        count = i
        break
      }
      if (age >= p.life) continue
      const radius = p.radius + age * p.expansion
      const opacity = p.opacity * (1 - age / p.life) ** 1.5 * Math.sqrt(p.radius / radius)
      if (opacity < 0.001) continue
      // Keep the wind at release. Integrate an exponentially decaying
      // jet relative to it, so old smoke cannot steer with the aircraft.
      const drag = Math.exp(-age / 0.18)
      point
        .copy(p.origin)
        .addScaledVector(p.wind, age)
        .addScaledVector(p.jet, 0.18 * (1 - drag))
      velocity.copy(p.wind).addScaledVector(p.jet, drag).sub(sim.velocity).applyQuaternion(inverse)
      puffs.setXYZW(drawn, point.x, point.y, point.z, radius)
      shapes.setXYZW(drawn, velocity.x * DT, velocity.y * DT, 0, 0)
      const value = (p.smoke ? 0.135 : 1) * light
      tints.setXYZW(drawn, 0.81 * value, 0.92 * value, value, opacity)
      if (p.smoke) counts.exhaust++
      else counts.condensation++
      drawn++
    }
    mesh.visible = drawn > 0
    geometry.instanceCount = drawn
    if (drawn)
      for (const attr of [puffs, shapes, tints]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, drawn * attr.itemSize)
        attr.needsUpdate = true
      }
  }
  return { root, mesh, training: training.mesh, counts, step, update, setDetail }
}
