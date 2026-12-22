import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three/webgpu'
import { createForest, treeShape } from '../src/forest.ts'
import { profiles } from '../src/quality.ts'
import { surfaceAir } from '../src/verge.ts'

test('each cluster moves with its branch tip while the stem and inner joints stay on the trunk curve', () => {
  for (const pine of [false, true]) {
    const { position, pigment, bough } = treeShape(pine, true).attributes
    const tips = new Map<number, T.Vector3[]>()
    const leaves = new Map<number, T.Vector3[]>()
    const stem = new Set<number>()
    for (let i = 0; i < position.count; i++) {
      const p = new T.Vector3().fromBufferAttribute(position, i)
      const id = bough.getX(i)
      if (p.y === 0) assert.equal(id, 0)
      if (id === 0) {
        assert.equal(pigment.getW(i), 0)
        assert.ok(Math.hypot(p.x, p.z) < 0.023)
        if (Math.hypot(p.x, p.z) > 0.009) stem.add(p.y)
        continue
      }
      const groups = pigment.getW(i) ? leaves : tips
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id)!.push(p)
    }
    assert.ok(stem.size >= 3)
    assert.ok(tips.size > 10)
    assert.deepEqual([...tips.keys()], [...leaves.keys()])
    const center = (points: T.Vector3[]) =>
      points.reduce((v, p) => v.add(p), new T.Vector3()).divideScalar(points.length)
    for (const [id, fan] of leaves) {
      assert.ok(center(tips.get(id)!).distanceTo(center(fan)) < 1e-6)
    }
  }
})

test('Low tree cards keep wind-driven movement and highlights after the camera returns', () => {
  const root = new T.Group()
  const air = surfaceAir()
  const update = createForest(root, [{ x: 230, z: 0, size: 15, pine: true }], profiles.low, air, () => ({
    geom: new T.PlaneGeometry(),
    map: new T.Texture(),
  }))
  const eye = new T.Vector3()
  update(eye, 1)
  const card = root.children.find((o) => o.visible)
  assert.ok(card instanceof T.Mesh && card.castShadow)
  const material = card.material as T.MeshBasicNodeMaterial
  // Check the actual shader inputs, including the moving gust field.
  for (const graph of [material.positionNode, material.colorNode]) {
    const inputs = new Set<T.Node>()
    graph!.traverse((node) => inputs.add(node))
    for (const input of [air.wind, air.time, air.drift]) assert.ok(inputs.has(input))
  }
  update(new T.Vector3(0, 0, 12000), 1)
  assert.ok(!card.visible)
  update(eye, 0)
  assert.ok(card.visible)
  assert.equal(card.material, material)
})
