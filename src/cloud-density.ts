import type * as T from 'three/webgpu'
import { smoothstep, texture, vec2 } from 'three/tsl'
import { cloudScale, cloudThickness, rainFadeStart } from './sky-field.ts'

// The view, reflections, shadows and rain shafts sample the same wind-shifted
// column. Keep this in sync with the local probes in sky-field.ts.
export function densityAt(
  map: T.Texture,
  drift: T.Node<'vec2'>,
  base: T.Node<'float'>,
  threshold: T.Node<'float'>,
  p: T.Node<'vec3'>,
  mip: T.Node<'float'>,
) {
  const h = p.y.sub(base).div(cloudThickness)
  const uv = p.xz.sub(drift).div(cloudScale)
  const grain = texture(map, uv.mul(4.3).add(vec2(0.19, -0.11).mul(h))).level(mip).r
  const body = texture(map, uv).level(mip).r
  const shape = body.add(grain.sub(0.5).mul(0.14)).sub(threshold)
  const top = smoothstep(-0.06, 0.34, shape).mul(0.42).add(0.58)
  const profile = smoothstep(0, 0.14, h).mul(smoothstep(0.48, top, h).oneMinus())
  const density = smoothstep(-0.04, 0.09, shape.sub(profile.oneMinus().mul(0.09))).mul(profile)
  const precipitation = smoothstep(top.mul(rainFadeStart), top, h).oneMinus()
  return { density, h, body, grain, top, precipitation }
}
