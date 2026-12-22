import * as T from 'three/webgpu'
import { attribute, positionGeometry, smoothstep, uniform, uv, varying } from 'three/tsl'
import { clamp } from './flight.ts'
import type { QualityProfile } from './quality.ts'
import { rng } from './terrain.ts'

// A moving sampling window over a world-space rainfall pattern. A camera
// orbit changes which drops wrap, but doesn't rotate the rain with the eye.
const span = 54
export function createFlightRain(profile: QualityProfile) {
  const count = profile.flightDrops
  const seeds = Float32Array.from({ length: count * 4 }, rng(17))
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute('drop', new T.InstancedBufferAttribute(seeds, 4))
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3),
  )
  geometry.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
  geometry.setIndex([0, 1, 2, 0, 2, 3])
  geometry.instanceCount = 0
  const material = new T.MeshBasicNodeMaterial({
    color: 0xe1ebf5,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    fog: false,
  })
  const shift = uniform(new T.Vector3())
  const ahead = uniform(new T.Vector3())
  const velocity = uniform(new T.Vector3())
  const strength = uniform(0)
  const drop = attribute('drop', 'vec4')
  const offset = drop.xyz.add(shift).fract().sub(0.5)
  const center = offset.mul(span).add(ahead)
  const distance = center.length()
  const size = drop.w.mul(drop.w)
  // A short motion exposure projected perpendicular to the eye ray.
  // Keep subpixel drops visible without drawing hard one-pixel lines.
  const axis = center.cross(velocity)
  const width = distance.mul(0.00092).add(0.004).mul(size.mul(0.48).add(0.77))
  const across = axis.div(axis.length().max(0.0001)).mul(width)
  const along = velocity.mul(size.mul(0.006).add(0.003))
  material.positionNode = center.add(across.mul(positionGeometry.x)).add(along.mul(positionGeometry.y))
  const edge = offset.abs()
  const wrap = smoothstep(0.43, 0.5, edge.x.max(edge.y).max(edge.z)).oneMinus()
  const fade = smoothstep(1.5, 5, distance).mul(
    smoothstep(22, 53, distance).oneMinus().mul(0.7).add(0.3),
  )
  const light = varying(wrap.mul(fade).mul(size.mul(0.68).add(0.32)))
  const brush = uv().mul(2).sub(1).abs()
  material.opacityNode = light
    .mul(strength)
    .mul(smoothstep(0, 1, brush.x).oneMinus())
    .mul(smoothstep(0.42, 1, brush.y).oneMinus())
  const mesh = new T.Mesh(geometry, material)
  mesh.frustumCulled = mesh.visible = false
  mesh.renderOrder = 20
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
  ) {
    // Reserve the largest jump in density for the top end of the rain slider.
    const density = amount * (0.17 + 0.83 * amount * amount)
    geometry.instanceCount = Math.ceil(count * density * fraction)
    mesh.visible = geometry.instanceCount > 0
    if (!mesh.visible) return
    strength.value = 0.48 * Math.sqrt(12000 / (count * fraction))
    mesh.position.copy(camera.position)
    camera.getWorldDirection(ahead.value).multiplyScalar(span * 0.41)
    // Wrap in double precision before upload, even 20 km from the origin.
    const phase = shift.value.copy(displacement).sub(camera.position).sub(ahead.value).divideScalar(span)
    phase.set(phase.x % 1, phase.y % 1, phase.z % 1)
    velocity.value.copy(wind).sub(aircraft)
    velocity.value.y -= 13
  }
  return { mesh, fly, setDetail }
}
