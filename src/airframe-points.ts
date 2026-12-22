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
