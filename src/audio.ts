import type { Storm } from './storm.ts'

type FlightSound = {
  rpm: number
  throttle: number
  airspeed: number
  groundSpeed: number
  skid: number
  rumble: number
  grounded: boolean
  stall: boolean
  separation: number
  brake: number
}

// Two seconds at 2160 RPM contains 72 complete prop turns. Four cylinders
// fire twice per revolution, in time with the two blades passing the listener.
function pistonLoop(ctx: AudioContext) {
  const buffer = ctx.createBuffer(1, 48000, 24000)
  const samples = buffer.getChannelData(0)
  let wash = 0
  for (let i = 0; i < samples.length; i++) {
    const t = (2 * Math.PI * i) / samples.length
    const turn = 72 * t + 0.09 * Math.sin(5 * t) + 0.04 * Math.sin(13 * t)
    const pulse = 2 * turn + 0.13 * Math.sin(turn / 2)
    const exhaust =
      0.31 * Math.sin(pulse) +
      0.18 * Math.sin(2 * pulse + 0.5) +
      0.12 * Math.sin(3 * pulse + 0.9) +
      0.08 * Math.sin(5 * pulse + 1.4) +
      0.05 * Math.sin(8 * pulse + 0.8)
    wash += 0.26 * (Math.random() * 2 - 1 - wash)
    samples[i] = exhaust * (0.9 + 0.1 * Math.sin(turn)) + wash * (0.35 - 0.29 * Math.cos(2 * turn))
  }
  return buffer
}

function buildAudio(ctx: AudioContext) {
  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)

  function voice(source: AudioNode) {
    const level = ctx.createGain()
    level.gain.value = 0
    source.connect(level).connect(master)
    return level.gain
  }

  function loop(buffer: AudioBuffer, type: BiquadFilterType) {
    const player = ctx.createBufferSource()
    player.buffer = buffer
    player.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = type
    filter.Q.value = 0.6
    player.connect(filter)
    const volume = voice(filter)
    player.start()
    return { pitch: player.playbackRate, tone: filter.frequency, volume }
  }

  // Shared stereo noise, filtered independently for airflow and tire rumble.
  const noise = ctx.createBuffer(2, 96000, 24000)
  for (let channel = 0; channel < 2; channel++) {
    const data = noise.getChannelData(channel)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  const engine = loop(pistonLoop(ctx), 'lowpass')
  const wind = loop(noise, 'bandpass')
  const tires = loop(noise, 'bandpass')
  const scrub = loop(noise, 'bandpass')
  const buffet = loop(noise, 'lowpass')
  const thunder = loop(noise, 'lowpass')
  thunder.pitch.value = 0.75
  const horn = ctx.createOscillator()
  horn.type = 'triangle'
  horn.frequency.value = 820
  const warning = voice(horn)
  horn.start()

  function update({
    rpm,
    throttle,
    airspeed,
    groundSpeed,
    skid,
    rumble,
    grounded,
    stall,
    separation,
    brake,
  }: FlightSound) {
    const now = ctx.currentTime
    const speed = Math.min(1, Math.max(0, airspeed / 70))
    const spin = Math.min(1, rpm / 600)
    engine.pitch.setTargetAtTime(Math.max(0.12, rpm / 2160), now, 0.045)
    engine.tone.setTargetAtTime(380 + throttle * 1450, now, 0.07)
    engine.volume.setTargetAtTime(spin * (0.09 + throttle * 0.1), now, 0.05)
    wind.tone.setTargetAtTime(290 + speed * 540, now, 0.1)
    wind.volume.setTargetAtTime(0.17 * speed ** 1.5, now, 0.12)
    // Separated wing area drives a low rumble independently of the warning horn.
    buffet.tone.setTargetAtTime(80 + 155 * speed, now, 0.04)
    buffet.volume.setTargetAtTime(grounded ? 0 : 0.8 * speed * Math.sqrt(separation), now, 0.06)
    const roll = grounded ? Math.min(1, groundSpeed / 70) : 0
    tires.pitch.setTargetAtTime(0.48 + roll, now, 0.05)
    tires.tone.setTargetAtTime(125 + roll * 180 + brake * 110, now, 0.04)
    const rollingNoise = Math.max(0, roll - 0.05) * (0.18 + brake * 0.09)
    tires.volume.setTargetAtTime(rollingNoise + 0.2 * rumble, now, 0.03)
    scrub.tone.setTargetAtTime(620 + 1350 * roll, now, 0.035)
    scrub.volume.setTargetAtTime(0.22 * Math.sqrt(roll) * skid, now, 0.025)
    warning.setTargetAtTime(stall && !grounded ? 0.04 : 0, now, 0.02)
  }
  // A brief broadband crack narrows into a rolling low rumble. Schedule
  // only the current level so no delayed sounds can escape a pause or seek.
  let rolling = false
  function storm(volume: number, crack: number) {
    if (!rolling && !volume) return
    rolling = volume > 0
    thunder.tone.setTargetAtTime(125 + 1050 * crack, ctx.currentTime, 0.012)
    thunder.volume.setTargetAtTime(1.25 * volume, ctx.currentTime, 0.012)
  }
  return { ctx, level: master.gain, update, storm }
}

export class FlightAudio {
  private graph?: ReturnType<typeof buildAudio>
  private enabled = false
  private pauseTimer?: number

  async enable(): Promise<void> {
    clearTimeout(this.pauseTimer)
    if (!this.graph || this.graph.ctx.state === 'closed') {
      const Audio =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Audio) throw new Error('Web Audio is unavailable.')
      this.graph = buildAudio(new Audio())
    }
    const { ctx, level } = this.graph
    this.enabled = true
    // Invoke resume in the user gesture, including after an iOS interruption.
    if (ctx.state !== 'running') await ctx.resume()
    if (this.enabled) level.setTargetAtTime(0.72, ctx.currentTime, 0.045)
  }

  mute(): void {
    if (!this.graph || !this.enabled) return
    this.enabled = false
    this.graph.storm(0, 0)
    const { ctx, level } = this.graph
    level.setTargetAtTime(0, ctx.currentTime, 0.009)
    // Allow the fade to finish before removing the audio workload on pause.
    this.pauseTimer = window.setTimeout(() => {
      if (!this.enabled && ctx.state === 'running') void ctx.suspend().catch(() => {})
    }, 90)
  }

  update(state: FlightSound): void {
    if (this.enabled) this.graph?.update(state)
  }

  storm(state: Storm): void {
    if (this.enabled) this.graph?.storm(state.thunder, state.crack)
  }
}
