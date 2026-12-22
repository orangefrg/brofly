import * as T from 'three/webgpu'
import {
  Fn,
  If,
  attribute,
  cameraPosition,
  cameraWorldMatrix,
  float,
  mix,
  positionGeometry,
  renderGroup,
  smoothstep,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { clamp } from './flight.ts'
import { profiles, type QualityProfile } from './quality.ts'
import { nearSpan, rainImpacts } from './rain-impacts.ts'
import type { FlightSim } from './simulation.ts'
import { densityAt } from './cloud-density.ts'
import type { Environment } from './weather.ts'
import { fade, rng } from './terrain.ts'

// The near streaks and wheel spray see the same pair of lights as the
// airframe. Evaluate in body space to follow bank, pitch and yaw.
function rainLight() {
  const toBody = uniform(new T.Matrix3())
  const origin = uniform(new T.Vector3())
  const sun = uniform(new T.Vector3())
  const brightness = uniform(1)
  const lamps = uniform(0)
  function beam(center: T.Node<'vec3'>) {
    const body = toBody.mul(center.sub(origin))
    const ahead = body.z.negate().sub(0.993)
    const radial = vec2(body.x.abs().sub(2.05), body.y.add(0.14).add(ahead.mul(0.047))).length()
    const angle = radial.div(ahead.max(0).add(0.45))
    return smoothstep(0.045, 0.2, angle)
      .oneMinus()
      .mul(smoothstep(0, 1, ahead))
      .mul(smoothstep(8, 64, ahead).oneMinus())
      .mul(lamps)
  }
  function tint(center: T.Node<'vec3'>) {
    const forward = smoothstep(0.76, 1, center.normalize().dot(sun))
    const fill = vec3(0.73, 0.83, 1).mul(brightness).mul(forward.mul(1.7).add(1))
    return varying(fill.add(vec3(3.2, 2.85, 2.1).mul(beam(center))))
  }
  return { tint, beam, toBody, origin, sun, brightness, lamps }
}
export type RainLight = ReturnType<typeof rainLight>

// Separate the velocity of the moving eye from the changing direction of
// its view. The angular term is applied per drop about the optical centre.
export function rainShutter() {
  const velocity = uniform(new T.Vector3())
  const angular = uniform(new T.Vector3())
  const previous = new T.Vector3()
  const orientation = new T.Quaternion()
  const delta = new T.Quaternion()
  const orbit = new T.Vector3()
  const travel = new T.Vector3()
  let last = 0
  let flight: FlightSim | undefined
  function update(camera: T.Camera, sim: FlightSim, t: number, wind: T.Vector3, aircraft: T.Vector3) {
    const dt = t - last
    const offset = orbit.subVectors(camera.position, sim.position)
    const frozen =
      flight === sim && !dt && offset.equals(previous) && orientation.equals(camera.quaternion)
    if (flight === sim && dt > 0 && dt < 0.25) {
      delta.copy(orientation).invert().premultiply(camera.quaternion)
      angular.value
        .set(delta.x, delta.y, delta.z)
        .multiplyScalar((delta.w < 0 ? -2 : 2) / dt)
        .clampLength(0, 3)
      travel.subVectors(offset, previous).divideScalar(dt).clampLength(0, 70)
    } else if (!frozen) {
      angular.value.set(0, 0, 0)
      travel.set(0, 0, 0)
    }
    velocity.value.copy(wind).sub(aircraft).sub(travel)
    velocity.value.y -= 13
    previous.copy(offset)
    orientation.copy(camera.quaternion)
    flight = sim
    last = t
  }
  return { velocity, angular, update }
}

function batch(name: string, order: number) {
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  )
  geometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  geometry.instanceCount = 0
  const material = new T.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    fog: false,
  })
  const mesh = new T.Mesh(geometry, material)
  mesh.name = name
  mesh.frustumCulled = false
  mesh.renderOrder = order
  return mesh
}

// Two moving sampling windows over world-space rainfall. Widen the sparser
// mid-distance drops to preserve subpixel coverage on the lower presets.
function streaks(
  profile: QualityProfile,
  near: boolean,
  light: RainLight,
  shutter: ReturnType<typeof rainShutter>,
) {
  const count = Math.round(profile.flightDrops * (near ? 1 : 0.52))
  const span = near ? nearSpan : 178
  const mesh = batch(near ? 'Rain' : 'Middle rain', near ? 20 : 16)
  const { geometry, material } = mesh
  const seeds = Float32Array.from({ length: count * 4 }, rng(near ? 17 : 271))
  geometry.setAttribute('drop', new T.InstancedBufferAttribute(seeds, 4))
  const shift = uniform(new T.Vector3())
  const ahead = uniform(new T.Vector3())
  const coverageScale = uniform(1)
  const drop = attribute('drop', 'vec4')
  const offset = drop.xyz.add(shift).fract().sub(0.5)
  const center = offset.mul(span).add(ahead)
  const distance = center.length()
  const size = drop.w.mul(drop.w)
  const velocity = shutter.velocity.add(center.cross(shutter.angular))
  const axis = center.cross(velocity)
  const width = distance
    .mul(near ? 0.00092 : 0.00135)
    .add(0.004)
    .mul(size.mul(0.48).add(0.77))
    .mul(coverageScale.min(1.6))
  const across = axis.div(axis.length().max(0.0001)).mul(width)
  const along = velocity.mul(size.mul(0.006).add(0.003)).mul(near ? 1 : 2)
  material.positionNode = center.add(across.mul(positionGeometry.x)).add(along.mul(positionGeometry.y))
  material.colorNode = light.tint(center)
  material.fog = !near
  const edge = offset.abs()
  const wrap = smoothstep(0.43, 0.5, edge.x.max(edge.y).max(edge.z)).oneMinus()
  const fade = near
    ? smoothstep(1.5, 5, distance).mul(smoothstep(22, 53, distance).oneMinus().mul(0.7).add(0.3))
    : smoothstep(23, 55, distance).mul(smoothstep(100, 170, distance).oneMinus())
  const coverage = varying(wrap.mul(fade).mul(size.mul(0.68).add(0.32)))
  const brush = uv().mul(2).sub(1).abs()
  material.opacityNode = coverage
    .mul(near ? 0.48 : 0.25)
    .mul(coverageScale)
    .mul(smoothstep(0, 1, brush.x).oneMinus())
    .mul(smoothstep(0.42, 1, brush.y).oneMinus())
  function update(camera: T.Camera, density: number, fraction: number, displacement: T.Vector3) {
    geometry.instanceCount = Math.ceil(count * density * fraction)
    // Split density compensation between opacity and footprint so the
    // lower presets retain a downpour without drawing opaque streaks.
    coverageScale.value = Math.sqrt(profiles.balanced.flightDrops / (profile.flightDrops * fraction))
    camera.getWorldDirection(ahead.value).multiplyScalar(span * 0.41)
    // Wrap in double precision before upload, even 20 km from the origin.
    const phase = shift.value.copy(displacement).sub(camera.position).sub(ahead.value).divideScalar(span)
    phase.set(phase.x % 1, phase.y % 1, phase.z % 1)
  }
  return { mesh, update, ahead, shift, seeds, coverageScale }
}

function splashes(near: ReturnType<typeof streaks>, light: RainLight) {
  const mesh = batch('Rain impacts', 18)
  const { geometry, material } = mesh
  const impacts = rainImpacts(near.seeds)
  geometry.setAttribute('impact', impacts.hits)
  const hit = attribute('impact', 'vec4')
  const radius = hit.xyz.length().mul(0.0014).add(0.012).mul(near.coverageScale)
  const billboard = cameraWorldMatrix.mul(vec4(positionGeometry.mul(radius), 0)).xyz
  material.positionNode = hit.xyz.add(billboard)
  material.colorNode = light.tint(hit.xyz)
  material.opacityNode = varying(hit.w).mul(smoothstep(0, 1, uv().mul(2).sub(1).length()).oneMinus())
  function update(camera: T.Camera, wind: T.Vector3, sim: FlightSim) {
    geometry.instanceCount = impacts.update(
      near.mesh.geometry.instanceCount,
      camera.position,
      near.ahead.value,
      near.shift.value,
      wind,
      sim.position,
      light.toBody.value,
      sim.water,
      sim.time,
    )
  }
  return { mesh, update }
}

// Spread the distant rain over a horizontal interval. The visible share
// and its representative sample both move smoothly when a ray hits a
// surface partway through the rain. Keep the sample in front of that hit.
const shaftStart = 80
const shaftEnd = 248
const shaftRadius = (shaftStart + shaftEnd) / 2
type Blend<S> = (a: number, b: number, t: S) => S
export function rainSegment<S>(range: S, smooth: Blend<S>, lerp: Blend<S>) {
  const coverage = smooth(shaftStart, shaftEnd, range)
  return { coverage, radius: lerp(shaftStart, shaftRadius, coverage) }
}

// Evaluate the shafts in the same fog integral as terrain, roofs, the
// aircraft and the sky. A camera-centred mesh would cut a hard arc across
// every surface intersecting it.
export function createRainCurtains(map: T.Texture, drift: T.Vector2) {
  const origin = uniform(drift).setGroup(renderGroup)
  const fall = uniform(new T.Vector3()).setGroup(renderGroup)
  const strength = uniform(0).setGroup(renderGroup)
  const threshold = uniform(0).setGroup(renderGroup)
  const base = uniform(0).setGroup(renderGroup)
  function opacity(ray: T.Node<'vec3'>, distance: T.Node<'float'>) {
    return Fn(() => {
      const alpha = float(0).toVar()
      const horizontal = ray.xz.length()
      const { coverage, radius } = rainSegment<T.Node<'float'>>(
        distance.mul(horizontal),
        smoothstep,
        mix,
      )
      If(strength.greaterThan(0).and(coverage.greaterThan(0)), () => {
        const column = cameraPosition.add(ray.mul(radius.div(horizontal.max(0.5))))
        const { body, precipitation } = densityAt(map, origin, base, threshold, column, float(1))
        const mass = smoothstep(-0.14, 0.16, body.sub(threshold)).mul(0.7).add(0.3)
        const p = column.sub(fall)
        const grain = texture(map, p.xz.add(p.y.mul(vec2(0.025, -0.018))).div(115)).level(float(0)).r
        const bands = smoothstep(0.32, 0.75, mix(body, grain, 0.52))
        const slope = smoothstep(0.39, 0.69, ray.y.abs()).oneMinus()
        alpha.assign(strength.mul(coverage).mul(slope).mul(precipitation).mul(mass).mul(bands))
      })
      return alpha
    })()
  }
  function update(env: Environment, displacement: T.Vector3) {
    fall.value.copy(displacement)
    base.value = env.cloudBase
    threshold.value = env.threshold
    strength.value = 0.26 * env.rain * env.rain * Math.exp(-((shaftRadius * env.fogDensity) ** 2))
  }
  return { opacity, update }
}

export function createFlightRain(profile: QualityProfile) {
  const light = rainLight()
  const shutter = rainShutter()
  const near = streaks(profile, true, light, shutter)
  const mid = streaks(profile, false, light, shutter)
  const impacts = splashes(near, light)
  const mesh = near.mesh
  mesh.visible = false
  mesh.add(mid.mesh, impacts.mesh)
  const rotation = new T.Matrix4()
  let fraction = 1
  function setDetail(detail: number) {
    fraction = 0.5 + 0.5 * clamp(detail)
  }
  function fly(
    camera: T.Camera,
    amount: number,
    wind: T.Vector3,
    aircraft: T.Vector3,
    displacement: T.Vector3,
    sim: FlightSim,
    time: number,
    lightDirection: T.Vector3,
    daylight: number,
    flash: number,
  ) {
    light.brightness.value = 0.18 + 0.68 * daylight + 1.65 * flash
    light.lamps.value = fade(0.55, 1, sim.weather.rain)
    light.origin.value.subVectors(sim.position, camera.position)
    light.toBody.value.setFromMatrix4(rotation.makeRotationFromQuaternion(sim.orientation)).transpose()
    light.sun.value.copy(lightDirection).normalize()
    const density = amount * (0.17 + 0.83 * amount * amount)
    mesh.visible = density > 0
    if (!mesh.visible) {
      mesh.geometry.instanceCount = 0
      mid.mesh.geometry.instanceCount = 0
      impacts.mesh.geometry.instanceCount = 0
      return
    }
    mesh.position.copy(camera.position)
    shutter.update(camera, sim, time, wind, aircraft)
    near.update(camera, density, fraction, displacement)
    mid.update(camera, density, fraction, displacement)
    impacts.update(camera, wind, sim)
  }
  return { mesh, fly, setDetail, light }
}
