import * as T from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { random } from './alpine'

function texture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void, srgb = true) {
  const cvs = document.createElement('canvas')
  cvs.width = w
  cvs.height = h
  paint(cvs.getContext('2d')!)
  const tex = new T.CanvasTexture(cvs)
  if (srgb) tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

function pavement() {
  const rand = random(3128)
  const map = texture(512, 4096, (c) => {
    c.fillStyle = '#41464a'
    c.fillRect(0, 0, 512, 4096)
    c.fillStyle = '#f7f6f1'
    for (const x of [23, 481]) c.fillRect(x, 0, 8, 4096)
    for (let end = 0; end < 2; end++) {
      c.save()
      if (end === 1) {
        c.translate(512, 4096)
        c.rotate(Math.PI)
      }
      for (let j = 0; j < 10; j++) c.fillRect(46 + 43 * j, 3952, 29, 110)
      for (const x of [96, 356]) {
        c.fillRect(x, 3390, 60, 150)
        for (const z of [2880, 3750]) c.fillRect(x, z, 25, 80)
      }
      c.save()
      c.translate(256, 3920)
      c.scale(1, 0.79)
      c.font = '900 150px sans-serif'
      c.textAlign = 'center'
      c.fillText(end ? '18' : '36', 0, 0)
      c.restore()
      for (let i = 0; i < 300; i++) {
        const x = 256 + (rand() < 0.5 ? 1 : -1) * (12 + rand() * 37)
        const y = 3100 + rand() * 580
        c.fillStyle = 'rgba(14,16,21,.052)'
        c.fillRect(x, y, 1 + rand() * 4, 20 + rand() * 280)
      }
      c.restore()
    }
    c.fillStyle = '#f7f6f1'
    for (let i = 0; i < 25; i++) c.fillRect(249, 426 + 132 * i, 14, 75)
    const pixels = c.getImageData(0, 0, 512, 4096)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const delta = (rand() - 0.5) * 18
      for (let k = i; k < i + 3; k++) pixels.data[k] += delta
    }
    c.putImageData(pixels, 0, 0)
  })
  const wet = texture(
    512,
    512,
    (c) => {
      const pixels = c.createImageData(512, 512)
      for (let i = 0; i < pixels.data.length; i += 4) {
        const x = (i / 4) % 512,
          y = Math.floor(i / 2048)
        const noise =
          0.24 +
          0.08 * Math.sin(((x + y) * Math.PI) / 64) +
          0.05 * Math.sin(((x - y * 3) * Math.PI) / 32)
        pixels.data[i + 1] = 255 * (0.2 + 0.39 * rand() + noise)
        pixels.data[i + 3] = 255
      }
      c.putImageData(pixels, 0, 0)
    },
    false,
  )
  wet.wrapS = wet.wrapT = T.RepeatWrapping
  wet.repeat.set(1, 32)
  const runway = new T.Mesh(
    new T.PlaneGeometry(34, 1100),
    new T.MeshStandardMaterial({
      map,
      roughnessMap: wet,
      roughness: 0.84,
      metalness: 0.23,
      envMapIntensity: 0.28,
    }),
  )
  runway.rotation.x = -Math.PI / 2
  runway.position.set(0, 0.055, -550)
  runway.receiveShadow = true
  return runway
}

export function airport() {
  const root = new T.Group()
  root.add(pavement())
  const lots = new Map<number, T.BufferGeometry[]>()
  function box(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    tilt = 0,
  ) {
    if (!lots.has(color)) lots.set(color, [])
    lots.get(color)!.push(new T.BoxGeometry(w, h, l).rotateZ(tilt).translate(x, y, z))
  }
  box(0x5b6063, 0, 0.015, -550, 38, 0.025, 1100)
  box(0x606265, 49, 0.023, -345, 60, 0.032, 273)
  for (let i = 0; i < 5; i++) {
    const z = -252 - i * 48,
      roof = i % 2 ? 0x82524b : 0x596470
    box(0xb5b9b7, 62, 4.5, z, 31, 9, 32)
    box(0x383f46, 46.4, 3.7, z, 0.3, 7.4, 26)
    for (let j = -5; j <= 5; j++) box(0x838785, 46.2, 3.7, z + 2.38 * j, 0.08, 7.3, 2.28)
    for (const s of [-1, 1]) box(roof, 62 + 8 * s, 10, z, 16.7, 0.47, 33, -s * 0.138)
    box(0xeac38c, 46, 8.15, z, 0.2, 0.5, 24)
  }
  box(0x8d8a82, 42, 6, -191, 5, 12, 5)
  box(0x354659, 42, 13, -191, 8, 2.6, 8)
  box(0x939da2, 42, 14.5, -191, 9, 0.45, 9)
  box(0x8f9798, 42, 17, -191, 0.18, 5, 0.18)
  box(0x9c9b96, -34, 3, -61, 0.16, 6, 0.16)
  for (let i = 0; i < 5; i++)
    box(
      i % 2 ? 0xf5f5eb : 0xe34a16,
      -34 + i * 0.71,
      6.2 - i * 0.14,
      -61,
      0.74,
      0.8 - 0.09 * i,
      0.82 - 0.09 * i,
      -0.19,
    )
  for (const [color, geos] of lots) {
    const group = new T.Mesh(
      mergeGeometries(geos),
      new T.MeshStandardMaterial({ color, roughness: 0.78, envMapIntensity: 0.2 }),
    )
    root.add(group)
    geos.forEach((g) => g.dispose())
  }

  const bloom = texture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.09, 'rgba(255,255,255,.88)')
    g.addColorStop(0.2, 'rgba(255,255,255,.25)')
    g.addColorStop(0.48, 'rgba(255,255,255,.048)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = g
    c.fillRect(0, 0, 64, 64)
  })
  // Two instanced batches for all lamps and their wet reflections.
  const lights: { x: number; z: number; color: number; mirror: boolean }[] = []
  function lamp(x: number, z: number, color: number, mirror = true) {
    lights.push({ x, z, color, mirror })
  }
  for (let z = -20; z >= -1100; z -= 40) for (const x of [-17.4, 17.4]) lamp(x, z, 0xffd49b)
  for (let x = -16; x <= 16; x += 2) {
    lamp(x, -1, 0x38ff9e)
    lamp(x, -1099, 0xff310a)
  }
  for (let z = 32; z < 360; z += 32) {
    for (let j = -1; j <= 1; j++) lamp(j * 1.75, z, 0xffbe7c, false)
    if (z === 160)
      for (let i = 2; i < 7; i++) for (const s of [-1, 1]) lamp(i * s * 2, z, 0xffe5b8, false)
  }
  const glowM = new T.MeshBasicMaterial({
    map: bloom,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
  })
  const glows = new T.InstancedMesh(new T.PlaneGeometry(), glowM, lights.length)
  const mirrors = new T.InstancedMesh(new T.PlaneGeometry(), glowM, lights.length)
  const m = new T.Matrix4(),
    c = new T.Color()
  let k = 0
  lights.forEach(({ x, z, color, mirror }, i) => {
    glows.setColorAt(i, c.setHex(color).multiplyScalar(5))
    glows.setMatrixAt(i, m.makeScale(3, 2.35, 1).setPosition(x, 0.55, z))
    if (mirror) {
      mirrors.setMatrixAt(
        k,
        m
          .makeRotationX(-Math.PI / 2)
          .scale(new T.Vector3(1.7, 24, 1))
          .setPosition(x * 0.96, 0.085, z + 5),
      )
      mirrors.setColorAt(k++, c.multiplyScalar(0.22))
    }
  })
  mirrors.count = k
  root.add(glows, mirrors)
  return root
}

export function contactShadow() {
  const map = texture(256, 256, (c) => {
    c.filter = 'blur(6px)'
    c.fillStyle = '#000'
    c.fillRect(18, 109, 220, 30)
    c.beginPath()
    c.ellipse(128, 128, 17, 75, 0, 0, 2 * Math.PI)
    c.fill()
    c.fillRect(85, 197, 86, 13)
  })
  const shadow = new T.Mesh(
    new T.PlaneGeometry(13, 13),
    new T.MeshBasicMaterial({ transparent: true, map, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  return shadow
}
