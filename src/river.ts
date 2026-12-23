import * as T from 'three/webgpu'
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  float,
  mix,
  normalLocal,
  output,
  positionLocal,
  positionView,
  reflector,
  screenUV,
  sin,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { CloudLayer } from './clouds.ts'
import type { QualityProfile } from './quality.ts'
import type { FlightSim } from './simulation.ts'
import { angle, bridgeX, bridgeZ, WATER } from './terrain.ts'
import { sceneryLayer } from './valley-shadow.ts'
import type { SurfaceAir } from './verge.ts'
import { contactMesh, waterSections } from './water-mesh.ts'

// Along with the nearby trees and houses on the valley shadow layer,
// reflect the airframe, bridge and terrain. Exclude the other water tiles,
// spray, raindrops and the screen-space shadow directly under the plane.
export const reflectionLayer = 2

export function createRiver(
  root: T.Group,
  profile: QualityProfile,
  air: SurfaceAir,
  sky: CloudLayer,
  ripples: T.DataTexture,
) {
  const patch = contactMesh()
  const bounds = uniform(patch.bounds)
  const p = positionLocal.xz
  const stream = attribute('stream', 'vec4')
  const depth = stream.z.max(0)
  const velocity = stream.xy
  const speed = velocity.length()
  const distance = positionView.length()
  const close = smoothstep(36, 180, distance).oneMinus()
  const water = smoothstep(0, 0.8, depth)
  const contactFoam = attribute('contactFoam', 'float')
  const churn = contactFoam.max(0)
  const wake = air.at(p).b.max(churn)
  const wind = air.wind.length()
  const chop = smoothstep(0, 11, wind)
  const flow = smoothstep(0, 1.6, speed)
  const motion = flow.max(chop).max(air.rain).max(wake).mul(water)

  // Two overlapping flow-map phases like Water2Mesh, evaluated at absolute
  // flight time. The texture being rewound always has zero weight. Short
  // travel bounds distortion where flow diverges at a pier or shoal.
  const phase = air.time.div(4).fract()
  const drift = air.drift.mul(0.08)
  function advect(age: T.Node<'float'>) {
    const q = p.sub(velocity.mul(age.sub(0.5).mul(4)))
    const eddy = texture(ripples, q.mul(vec2(0.012, 0.009))).xy.sub(0.5)
    const small = texture(ripples, q.sub(drift).mul(vec2(0.053, 0.079)).add(eddy.mul(0.066))).xy.sub(0.5)
    // Bend the fine streaks with a second, much broader field. A single
    // stretched noise tile can turn into parallel stripes from above.
    const bend = texture(sky.map, q.div(vec2(131, 163))).r
    const across = q.x.mul(0.039).add(q.y.mul(0.018))
    const along = q.y.mul(0.017).sub(q.x.mul(0.009))
    const streak = texture(sky.map, vec2(across, along).add(eddy.mul(0.19)).add(bend.mul(0.82))).r
    const strand = mix(bend, streak, 0.66)
    return vec3(eddy.mul(0.5).add(small), strand)
  }
  const pattern = mix(advect(phase), advect(phase.add(0.5).fract()), phase.sub(0.5).abs().mul(2))
  const gravel = texture(sky.map, p.div(12)).r
  const bubbles = texture(ripples, p.sub(drift).mul(0.27)).rg.sub(0.5)
  let relief = pattern.xy
    .mul(flow.mul(0.13).add(chop.mul(0.24)).add(air.rain.mul(0.09)))
    .add(bubbles.mul(wake.mul(0.72).add(chop.mul(0.11))).mul(close))
  if (profile.id !== 'low') {
    // Seed each short-lived ring in a fixed world cell. This is only a
    // shading band; the lower-frequency impulses live in the solver.
    const grid = p.mul(profile.id === 'ultra' ? 3.1 : 2.2)
    const seed = texture(ripples, grid.floor().div(256)).level(float(0)).xy
    const delta = grid.fract().sub(0.5).add(seed.sub(0.5).mul(0.24))
    const age = air.time.mul(2.45).add(seed.x.mul(17)).fract()
    const along = delta.length().sub(age.mul(0.34))
    const ring = sin(along.mul(62))
      .mul(smoothstep(0.01, 0.095, along.abs()).oneMinus())
      .mul(age.oneMinus())
      .mul(air.rain)
      .mul(smoothstep(14, 64, distance).oneMinus())
    relief = relief.add(delta.mul(ring.mul(2)))
  }
  relief = relief.mul(water)
  const normal = normalLocal.add(vec3(relief.x, 0, relief.y)).normalize()
  const bank = smoothstep(0.12, 1.2, depth).oneMinus().mul(flow)
  const froth = stream.w
    .mul(stream.w)
    .mul(1.2)
    .add(bank.mul(0.42))
    .add(wake.mul(0.34))
    .add(flow.mul(0.085))
  // Freshly entrained air leaves a bright broken core even on a still
  // pond. The grid carries and dissipates it independently of downwash.
  const grain = pattern.z.add(bubbles.y.mul(0.24))
  const foam = smoothstep(0.56, 0.78, grain.add(froth.mul(0.13)))
    .mul(froth)
    .add(churn.sqrt().mul(smoothstep(0.38, 0.7, grain).mul(0.96).add(0.32)))
    .clamp(0, 0.88)
  // The bed shows through the thin water at the shoreline. Reds are
  // absorbed sooner than greens as the underwater path grows longer.
  const eye = cameraPosition.sub(positionLocal).normalize()
  const incidence = normal.dot(eye).clamp(0, 1)
  const path = depth.div(incidence.mul(0.34).add(0.66))
  const transmittance = vec3(-1.13, -0.61, -0.48).mul(path).exp()
  const bed = vec3(0.28, 0.245, 0.159).mul(gravel.mul(1.25).add(0.37))
  const silt = mix(vec3(0.014, 0.092, 0.089), bed, transmittance)
  const bridge = p.sub(vec2(bridgeX, bridgeZ))
  const shade = smoothstep(4, 13, bridge.dot(vec2(-Math.sin(angle), Math.cos(angle))).abs())
    .mul(0.66)
    .add(0.34)
  const surface = mix(silt, vec3(0.78, 0.85, 0.8), foam)
    .mul(shade)
    .mul(sky.shadow(positionLocal).mul(-0.52).add(1))
  const d = p.sub(bounds.xy).abs()
  const uncovered = d.x.max(d.y).greaterThanEqual(bounds.z).or(contactFoam.greaterThanEqual(0))

  const scale = { low: 0, balanced: 0, high: 0.33, ultra: 0.5 }[profile.id]
  const mirror = scale ? reflector({ resolutionScale: scale, bounces: false, depth: true }) : null
  if (mirror) {
    mirror.target.position.y = WATER
    mirror.target.rotation.x = -Math.PI / 2
    root.add(mirror.target)
  }
  function material(local: typeof mirror) {
    // Standard dielectric shading uses the same filtered cloud field, sun
    // and moon as the rest of the valley, including their Fresnel response.
    const m = new T.MeshStandardNodeMaterial()
    m.maskNode = uncovered.and(stream.z.greaterThan(0))
    m.colorNode = surface
    m.normalNode = transformNormalToView(normal)
    m.roughnessNode = motion.mul(0.128).add(0.072).add(foam.mul(0.62)).add(close.oneMinus().mul(0.075))
    if (local) {
      const slope = cameraViewMatrix.mul(vec4(normal.x, 0, normal.z, 0)).xy
      const uv = screenUV.flipX().add(slope.mul(vec2(-0.085, 0.085)).div(distance.mul(0.015).add(1)))
      const hit = local.getDepthNode()
      local.uvNode = hit.uvNode = uv
      // Keep analytic sky where the mirrored view misses geometry, and
      // feather reflections out before the edge of the active reach.
      const mask = smoothstep(0.999, 1, hit.r)
        .oneMinus()
        .mul(smoothstep(105, 235, distance).oneMinus())
      const fresnel = incidence.oneMinus().pow(5).mul(0.95).add(0.05)
      const weight = mask.mul(fresnel).mul(foam.oneMinus()).mul(sky.transmittance)
      m.outputNode = vec4(mix(output.rgb, local.rgb, weight), 1)
    }
    return m
  }
  const plain = material(null)
  const reflecting = mirror ? material(mirror) : plain
  const sections = waterSections().map((g, i) => {
    const mesh = new T.Mesh(g, plain)
    mesh.name = i ? 'River reach ' + i : 'Meadow pond'
    mesh.receiveShadow = true
    g.computeBoundingBox()
    root.add(mesh)
    return mesh
  })
  const inset = new T.Mesh(patch.geometry, reflecting)
  inset.name = 'Contact waves'
  inset.frustumCulled = false
  inset.receiveShadow = true
  root.add(inset)
  const frustum = new T.Frustum()
  const clip = new T.Matrix4()
  function update(camera: T.Camera, sim: FlightSim, time: number, detail: number) {
    camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      camera.coordinateSystem,
    )
    const local = mirror && detail > 0.3 && camera.position.y < WATER + 235
    if (local) {
      const virtual = mirror.reflector.getVirtualCamera(camera)
      virtual.layers.set(reflectionLayer)
      virtual.layers.enable(sceneryLayer)
    }
    for (const mesh of sections) {
      const box = mesh.geometry.boundingBox!
      const range = box.distanceToPoint(camera.position)
      mesh.visible = range < 9100 && frustum.intersectsBox(box)
      mesh.material = local && range < 235 ? reflecting : plain
    }
    inset.visible = patch.update(sim.water, time, sim.position)
    if (inset.visible) {
      inset.material = local ? reflecting : plain
      inset.geometry.computeBoundingBox()
      inset.visible = frustum.intersectsBox(inset.geometry.boundingBox!)
    }
  }
  function dispose() {
    mirror?.dispose()
    ripples.dispose()
    // One of the variants may be detached during world teardown.
    plain.dispose()
    if (mirror) reflecting.dispose()
  }
  return { update, dispose }
}
