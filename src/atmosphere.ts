// Dry standard atmosphere. Treat the game's MSL meters as geopotential
// height. Linear lapse through the troposphere, then isothermal to 20 km.
// https://ntrs.nasa.gov/api/citations/20060053240/downloads/20060053240.pdf#page=32
export const seaLevel = 1.225 // kg/m³
const lapse = 0.0065 // K/m
const tropopause = 11000
const gasConstant = 287.05 // J/(kg K)
const exponent = 9.80665 / (gasConstant * lapse) - 1
const scaleHeight = (gasConstant * 216.65) / 9.80665

export function temperatureAt(altitude: number) {
  return 15 - lapse * Math.min(altitude, tropopause)
}

export function densityAt(altitude: number) {
  const kelvin = temperatureAt(altitude) + 273.15
  const density = seaLevel * (kelvin / 288.15) ** exponent
  return altitude <= tropopause ? density : density * Math.exp((tropopause - altitude) / scaleHeight)
}
