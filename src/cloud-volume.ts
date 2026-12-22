import * as T from 'three/webgpu'
import {
  Break,
  Fn,
  If,
  Loop,
  float,
  fract,
  mix,
  screenCoordinate,
  screenUV,
  smoothstep,
  texture,
  uniform,
  vec2,
  vec4,
} from 'three/tsl'
import type { Quality } from './quality.ts'
import { cloudExtinction, cloudThickness } from './sky-field.ts'

// Low and Balanced use two/four projected layers. The finer presets jitter
// a volume integral and reproject its previous result in cloud-relative space.
const samples = { low: 2, balanced: 4, high: 20, ultra: 32 }
export const cloudRange = 16000
type Scalar = T.Node<'float'>
type Point = T.Node<'vec3'>
type Density = (p: Point, mip: Scalar) => { density: Scalar; light: Scalar }

export function validHistory(dt: number, rotation: number, distance: number) {
  return dt > 0 && dt < 0.18 && rotation < 0.105 && distance < 22
}

export function cloudVolume(quality: Quality, base: Scalar, immersion: Scalar, densityAt: Density) {
  const temporal = quality === 'high' || quality === 'ultra'
  const divisor = quality === 'ultra' ? 2 : quality === 'high' ? 3 : 4
  const targets = Array.from(
    { length: temporal ? 2 : 1 },
    () => new T.RenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false }),
  )
  const image = texture(targets[0].texture, screenUV)
  const history = texture(targets[targets.length - 1].texture)
  const origin = uniform(new T.Vector3())
  const rayMatrix = uniform(new T.Matrix4())
  const previousProjection = uniform(new T.Matrix4())
  const windDelta = uniform(new T.Vector3())
  const historyWeight = uniform(0)
  const jitter = uniform(0.5)
  let budget = samples[quality]
  const steps = uniform(budget)
  const material = new T.NodeMaterial()
  material.depthTest = material.depthWrite = material.toneMapped = false
  material.fragmentNode = Fn(() => {
    const ndc = screenUV.mul(vec2(2, -2)).add(vec2(-1, 1))
    const ray = rayMatrix
      .mul(vec4(ndc, 1, 1))
      .xyz.normalize()
      .toVar()
    const slope = ray.y.abs().max(0.00001).mul(ray.y.lessThan(0).select(-1, 1))
    const a = base.sub(origin.y).div(slope)
    const b = base.add(cloudThickness).sub(origin.y).div(slope)
    const near = a.min(b).clamp(0, cloudRange).toVar()
    // When immersed, a horizontal ray may span the entire valley. Stop
    // after three optical depths so Low and Balanced don't take their
    // first sample hundreds of metres behind the visible cloud face.
    const limit = float(3).div(immersion.max(3 / cloudRange))
    const length = a.max(b).clamp(0, cloudRange).sub(near).min(limit).toVar()
    const mass = float(0).toVar()
    const opacity = float(0).toVar()
    const brightness = float(0).toVar()
    const distance = float(0).toVar()
    const start = float(0).toVar()
    // Concentrate samples near the viewer when looking along the layer.
    const bias = smoothstep(400, 2200, length).mul(temporal ? 0.98 : 0.85)
    const at = (f: Scalar) => length.mul(mix(f, f.mul(f), bias))
    // A common offset for an entire image produces moving horizontal
    // bands on grazing rays. Stagger the phase across adjacent pixels.
    const noise = fract(fract(screenCoordinate.dot(vec2(0.06711056, 0.00583715))).mul(52.982))
    const phase = temporal
      ? fract(noise.add(jitter)).sub(0.5).mul(historyWeight).mul(0.45).add(0.5)
      : float(0.5)
    If(length.greaterThan(0), () => {
      Loop(steps.toInt(), ({ i }) => {
        const begin = at(float(i).div(steps)).toVar()
        const stride = at(float(i).add(1).div(steps)).sub(begin).toVar()
        const along = near.add(begin).add(stride.mul(phase)).toVar()
        const p = origin.add(ray.mul(along))
        // Filter in both the sample interval and the pixel footprint. The
        // projection of one pixel onto the deck grows quickly at the horizon.
        const footprint = along.div(slope.abs().max(0.02)).mul(0.00034)
        const mip = stride
          .mul(temporal ? 0.009 : 0.006)
          .add(footprint.mul(smoothstep(1400, 4500, along)))
          .add(1)
          .log2()
          .min(5.2)
        const { density, light } = densityAt(p, mip)
        const contribution = stride.mul(density).mul(cloudExtinction)
        mass.addAssign(contribution)
        const alpha = mass.mul(mass).negate().exp().oneMinus().toVar()
        const weight = alpha.sub(opacity).toVar()
        brightness.addAssign(weight.mul(light))
        distance.addAssign(weight.mul(along))
        start.addAssign(weight.mul(near.add(begin)))
        opacity.assign(alpha)
        if (temporal)
          If(alpha.greaterThan(0.999), () => {
            Break()
          })
      })
    })
    // Store premultiplied radiance and two square-root encoded distances.
    // No scene geometry enters this buffer, so its edges cannot ghost.
    const centre = distance.div(opacity.max(0.001)).toVar()
    const front = start.div(opacity.max(0.001)).sub(65).max(near)
    const frame = vec4(opacity, brightness, front.div(cloudRange).sqrt(), centre.div(cloudRange).sqrt())
    if (!temporal) return frame
    const point = origin.add(ray.mul(centre)).sub(windDelta)
    const clip = previousProjection.mul(vec4(point, 1)).toVar()
    const uv = clip.xy.div(clip.w.max(0.01)).mul(vec2(0.5, -0.5)).add(0.5)
    const old = history.sample(uv)
    const edge = uv.sub(0.5).abs()
    const overlap = smoothstep(0.48, 0.5, edge.x.max(edge.y)).oneMinus()
    const error = old.r.sub(frame.r).abs().add(old.a.sub(frame.a).abs().mul(3))
    const reuse = historyWeight.mul(overlap).mul(smoothstep(0.035, 0.28, error).oneMinus())
    return mix(frame, old, reuse)
  })()
  const quad = new T.QuadMesh(material)
  const previousRotation = new T.Quaternion()
  const previousDrift = new T.Vector2()
  const previousLens = new T.Matrix4()
  let previousBudget = 0
  let previousTime = -Infinity
  let previousSky: object | undefined
  let index = 0
  function draw(
    renderer: T.WebGPURenderer,
    camera: T.PerspectiveCamera,
    time: number,
    drift: T.Vector2,
    sky: object,
  ) {
    const width = Math.ceil(renderer.domElement.width / divisor)
    const height = Math.ceil(renderer.domElement.height / divisor)
    const previous = targets[temporal ? 1 - index : 0]
    const sameSize = previous.width === width && previous.height === height
    // At refresh rates above the physics rate, keep the resolved image
    // between ticks. A camera orbit or lens change still needs a new draw.
    if (
      time === previousTime &&
      previousSky === sky &&
      previousBudget === budget &&
      sameSize &&
      origin.value.equals(camera.position) &&
      previousRotation.equals(camera.quaternion) &&
      previousDrift.equals(drift) &&
      previousLens.equals(camera.projectionMatrix)
    )
      return
    const target = targets[index]
    target.setSize(width, height)
    const reuse =
      temporal &&
      sameSize &&
      previousSky === sky &&
      validHistory(
        time - previousTime,
        previousRotation.angleTo(camera.quaternion),
        origin.value.distanceTo(camera.position),
      )
    historyWeight.value = reuse ? 0.78 : 0
    // On a seek or camera cut there is no history to smooth out jitter.
    // Resolve a denser set of midpoints for this first frame instead.
    steps.value = temporal && !reuse ? 2 * budget : budget
    jitter.value = reuse ? (Math.floor(time * 120) * 0.618034) % 1 : 0.5
    origin.value.copy(camera.position)
    rayMatrix.value
      .makeRotationFromQuaternion(camera.quaternion)
      .multiply(camera.projectionMatrixInverse)
    windDelta.value.set(drift.x - previousDrift.x, 0, drift.y - previousDrift.y)
    const saved = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(target)
      quad.render(renderer)
    } finally {
      renderer.setRenderTarget(saved)
    }
    image.value = target.texture
    history.value = target.texture
    index = (index + 1) % targets.length
    camera.updateMatrixWorld()
    previousProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    previousRotation.copy(camera.quaternion)
    previousDrift.copy(drift)
    previousLens.copy(camera.projectionMatrix)
    previousBudget = budget
    previousTime = time
    previousSky = sky
  }
  return {
    image,
    draw,
    setDetail(detail: number) {
      if (temporal) budget = Math.round(samples[quality] * (0.6 + 0.4 * detail))
    },
    dispose() {
      for (const target of targets) target.dispose()
      material.dispose()
    },
  }
}
