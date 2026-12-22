import * as T from 'three/webgpu'
import { float, mix, positionView, shadow, smoothstep } from 'three/tsl'
import { terrainAt } from './terrain.ts'
import type { QualityProfile } from './quality.ts'

export const sceneryLayer = 1

// A second view of the same sun, for the ground and grass. Retain the
// small, high-resolution airframe map at wheel height. This camera sees
// moving crowns and buildings, but never renders the ground into itself.
export function valleyShadow(profile: QualityProfile) {
  if (profile.id === 'low') return
  const reach = { balanced: 475, high: 705, ultra: 960 }[profile.id]
  const light = new T.DirectionalLight()
  light.name = 'Valley shadows'
  light.castShadow = true
  const map = light.shadow
  map.camera.layers.set(sceneryLayer)
  map.mapSize.setScalar(profile.shadow)
  map.bias = -0.00018
  map.normalBias = 0.04
  Object.assign(map.camera, {
    left: -reach,
    right: reach,
    top: reach * 0.5,
    bottom: -reach * 0.5,
    near: 1,
    far: reach * 4,
  })
  map.camera.updateProjectionMatrix()
  const node = shadow(light)
  const fade = smoothstep(reach * 0.59, reach, positionView.length()).oneMinus()
  const shade = mix(1, float(node as typeof node & T.Node<'float'>), fade.mul(0.55))
  const across = new T.Vector3()
  const up = new T.Vector3()
  function update(eye: T.Vector3, forward: T.Vector3, strength: number) {
    across.crossVectors(map.camera.up, forward).normalize()
    up.crossVectors(forward, across)
    // Keep the light-space sampling lattice still while the plane moves.
    const center = light.target.position.set(eye.x, terrainAt(eye.x, eye.z), eye.z)
    const pitch = reach / profile.shadow
    function snap(axis: T.Vector3, grid: number) {
      const v = center.dot(axis)
      center.addScaledVector(axis, Math.round(v / grid) * grid - v)
    }
    snap(across, pitch * 2)
    snap(up, pitch)
    light.position.copy(center).addScaledVector(forward, reach * 2)
    light.target.updateMatrixWorld()
    light.updateMatrixWorld()
    map.intensity = strength
    map.autoUpdate = map.intensity > 0
  }
  return { shade, update, dispose: () => node.dispose() }
}
