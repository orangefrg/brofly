// Body axes in metres from the CG. The aircraft rig and the particle
// emitters share these attachment points. Drips start at neutral deflection.
type Point = [number, number, number]
export const exhaustPoints: readonly Point[] = [
  [-0.423, -0.621, -1.814],
  [0.423, -0.621, -1.814],
]
export const wingtipPoints: readonly Point[] = [
  [-5.5, 0.278, 0.31],
  [5.5, 0.278, 0.31],
]
export const dripPoints: readonly Point[] = [-4.7, -3.8, -2.6, -1.4, 1.4, 2.6, 3.8, 4.7].map((x) => {
  const u = (Math.abs(x) - 0.41) / 5.09
  const chord = 2.06 - 0.99 * u
  return [x, -0.316 + 0.48 * u - 0.0155 * chord, 0.89 - 0.5 * u]
})

// Longitudinal stations [z, half beam, crown, keel]. Interpolate tangent slopes
// for a continuous highlight from the cowling over the cabin and down the spine.
export const stations = [
  [-2.8, 0.33, 0.33, -0.32],
  [-2.69, 0.457, 0.407, -0.415],
  [-2.41, 0.51, 0.43, -0.506],
  [-1.6, 0.601, 0.49, -0.57],
  [-1.39, 0.625, 0.547, -0.586],
  [-0.76, 0.666, 0.932, -0.602],
  [-0.48, 0.679, 1.013, -0.606],
  [0.29, 0.675, 1.002, -0.592],
  [0.79, 0.635, 0.93, -0.543],
  [1.61, 0.497, 0.637, -0.404],
  [2.39, 0.354, 0.441, -0.24],
  [3.58, 0.2, 0.333, 0.002],
  [4.37, 0.121, 0.292, 0.093],
  [4.61, 0.048, 0.256, 0.158],
  [4.67, 0.008, 0.215, 0.2],
]
