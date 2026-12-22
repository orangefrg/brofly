import * as T from 'three/webgpu'
import { mix, renderGroup, texture, uniform } from 'three/tsl'
import type { GroundFilm } from './film.ts'

// The land model blends storage on flat and fast-draining slopes. Two
// uniform vectors cover the whole route, including newly streamed patches.
// Components are depths in millimetres on grass, soil and stone.
export function landFilm() {
  const flat = uniform(new T.Vector3()).setGroup(renderGroup)
  const steep = uniform(new T.Vector3()).setGroup(renderGroup)
  function update(film: GroundFilm) {
    const sample = (slope: number, out: T.Vector3) =>
      out.set(
        film.landDepth('grass', slope),
        film.landDepth('soil', slope),
        film.landDepth('rock', slope),
      )
    sample(0, flat.value)
    sample(1, steep.value)
  }
  function depth(slope: T.Node<'float'>) {
    return mix(flat, steep, slope.mul(4).min(1))
  }
  return { update, depth }
}

// A thin film already darkens the material, before the pores fill.
export function wetness(mm: T.Node<'float'>) {
  return mm.mul(1.25).div(mm.add(0.45)).min(1)
}

// Advect only the fine normal texture. Two overlapping two-second windows
// conceal the phase reset and bound distortion where the drainage turns.
// A pool or level patch has zero speed and contributes no moving detail.
export function runoffRelief(
  map: T.Texture,
  p: T.Node<'vec2'>,
  velocity: T.Node<'vec2'>,
  time: T.Node<'float'>,
) {
  const phase = time.mul(0.5).fract()
  const ripple = (t: T.Node<'float'>) =>
    texture(map, p.sub(velocity.mul(t.mul(2).sub(1))).div(11)).rg.sub(0.5)
  return mix(ripple(phase), ripple(phase.add(0.5).fract()), phase.mul(2).sub(1).abs()).mul(
    velocity.length().mul(3).min(1),
  )
}
