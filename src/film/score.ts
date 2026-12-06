import {
  CUTS,
  DECODE_TICKS,
  LAUNCH_DURATION,
  MESSAGE,
  TICKS,
  typedAt,
} from "@/film/timeline"

const SAMPLE_RATE = 48000
export const TARGET_LUFS = -16

export interface Voice {
  readonly name: string
  readonly detail: string
}

export const VOICES: ReadonlyArray<Voice> = [
  {
    name: "Tick",
    detail: "band-passed noise and a 1.3 kHz blip on every tick of the caret",
  },
  { name: "Keys", detail: "softer, lower clicks on each typed character" },
  {
    name: "Pad",
    detail:
      "A add9 on detuned saws, a low-pass opening with the pull back and settling as the beta lands",
  },
  { name: "Sub", detail: "55 Hz sine swelling under the pull back" },
  { name: "Cuts", detail: "a bit-crushed crackle under every scanline cut" },
  {
    name: "Decode",
    detail: "a soft data tick as each title character settles",
  },
  { name: "Done", detail: "a shimmer as the beta lands on staging" },
  {
    name: "Titles",
    detail:
      "a deep hit for the line, a bell for the address, a low tone to end",
  },
]

const seeded = (seed: number) => {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

const noiseBuffer = (
  context: BaseAudioContext,
  seconds: number,
  seed: number,
) => {
  const buffer = context.createBuffer(
    1,
    Math.ceil(seconds * context.sampleRate),
    context.sampleRate,
  )
  const random = seeded(seed)
  const data = buffer.getChannelData(0)
  for (let index = 0; index < data.length; index += 1) {
    data[index] = random() * 2 - 1
  }
  return buffer
}

const impulse = (context: BaseAudioContext, seconds: number, seed: number) => {
  const length = Math.ceil(seconds * context.sampleRate)
  const buffer = context.createBuffer(2, length, context.sampleRate)
  for (let channel = 0; channel < 2; channel += 1) {
    const random = seeded(seed + channel * 7919)
    const data = buffer.getChannelData(channel)
    for (let index = 0; index < length; index += 1) {
      const fade = Math.pow(1 - index / length, 3.2)
      data[index] = (random() * 2 - 1) * fade
    }
  }
  return buffer
}

interface Bus {
  readonly context: OfflineAudioContext
  readonly dry: AudioNode
  readonly wet: AudioNode
}

const send = (bus: Bus, node: AudioNode, wet: number) => {
  node.connect(bus.dry)
  const amount = bus.context.createGain()
  amount.gain.value = wet
  node.connect(amount)
  amount.connect(bus.wet)
}

const click = (
  bus: Bus,
  at: number,
  level: number,
  centre: number,
  seed: number,
) => {
  const context = bus.context
  const source = context.createBufferSource()
  source.buffer = noiseBuffer(context, 0.06, seed)
  const filter = context.createBiquadFilter()
  filter.type = "bandpass"
  filter.frequency.value = centre
  filter.Q.value = 1.4
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(level, at + 0.0015)
  envelope.gain.setTargetAtTime(0, at + 0.002, 0.012)
  source.connect(filter)
  filter.connect(envelope)
  send(bus, envelope, 0.25)
  source.start(at)
  source.stop(at + 0.06)
}

const crackle = (bus: Bus, at: number, strength: number, seed: number) => {
  const context = bus.context
  const length = Math.ceil(0.16 * context.sampleRate)
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const random = seeded(seed)
  const data = buffer.getChannelData(0)
  let held = 0
  for (let index = 0; index < length; index += 1) {
    if (index % 37 === 0) {
      held = random() < 0.55 ? random() * 2 - 1 : 0
    }
    data[index] = held
  }
  const source = context.createBufferSource()
  source.buffer = buffer
  const filter = context.createBiquadFilter()
  filter.type = "highpass"
  filter.frequency.value = 1800
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(0.28 * strength, at + 0.004)
  envelope.gain.setValueAtTime(0.28 * strength, at + 0.06)
  envelope.gain.setTargetAtTime(0, at + 0.07, 0.025)
  source.connect(filter)
  filter.connect(envelope)
  send(bus, envelope, 0.15)
  source.start(at)
  source.stop(at + 0.16)
  thump(bus, at, 140, 60, 0.18 * strength, 0.05)
}

const tone = (
  bus: Bus,
  at: number,
  frequency: number,
  level: number,
  decay: number,
  wet: number,
) => {
  const context = bus.context
  const oscillator = context.createOscillator()
  oscillator.type = "sine"
  oscillator.frequency.value = frequency
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(level, at + 0.004)
  envelope.gain.setTargetAtTime(0, at + 0.006, decay)
  oscillator.connect(envelope)
  send(bus, envelope, wet)
  oscillator.start(at)
  oscillator.stop(at + decay * 8 + 0.1)
}

const pad = (bus: Bus) => {
  const context = bus.context
  const notes = [110, 164.81, 220, 277.18, 329.63, 493.88]
  const filter = context.createBiquadFilter()
  filter.type = "lowpass"
  filter.Q.value = 0.7
  filter.frequency.setValueAtTime(260, 0)
  filter.frequency.setValueAtTime(260, 3)
  filter.frequency.exponentialRampToValueAtTime(2600, 9.5)
  filter.frequency.exponentialRampToValueAtTime(1700, 16)
  filter.frequency.exponentialRampToValueAtTime(2400, 20.5)
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0, 0)
  envelope.gain.setValueAtTime(0, 2.6)
  envelope.gain.linearRampToValueAtTime(0.05, 9)
  envelope.gain.setValueAtTime(0.05, 20)
  envelope.gain.linearRampToValueAtTime(0.04, 21)
  envelope.gain.linearRampToValueAtTime(0, 22.6)
  for (const note of notes) {
    for (const cents of [-7, 6]) {
      const oscillator = context.createOscillator()
      oscillator.type = "sawtooth"
      oscillator.frequency.value = note * Math.pow(2, cents / 1200)
      const level = context.createGain()
      level.gain.value = 1 / notes.length
      oscillator.connect(level)
      level.connect(filter)
      oscillator.start(2.5)
      oscillator.stop(22.8)
    }
  }
  filter.connect(envelope)
  send(bus, envelope, 0.7)

  const sub = context.createOscillator()
  sub.frequency.value = 55
  const subLevel = context.createGain()
  subLevel.gain.setValueAtTime(0, 5.8)
  subLevel.gain.linearRampToValueAtTime(0.16, 9.2)
  subLevel.gain.setValueAtTime(0.16, 20)
  subLevel.gain.linearRampToValueAtTime(0, 22)
  sub.connect(subLevel)
  send(bus, subLevel, 0.1)
  sub.start(5.8)
  sub.stop(22.1)
}

const thump = (
  bus: Bus,
  at: number,
  from: number,
  to: number,
  level: number,
  decay: number,
) => {
  const context = bus.context
  const oscillator = context.createOscillator()
  oscillator.frequency.setValueAtTime(from, at)
  oscillator.frequency.exponentialRampToValueAtTime(to, at + decay)
  const envelope = context.createGain()
  envelope.gain.setValueAtTime(0, at)
  envelope.gain.linearRampToValueAtTime(level, at + 0.01)
  envelope.gain.setTargetAtTime(0, at + 0.02, decay)
  oscillator.connect(envelope)
  send(bus, envelope, 0.5)
  oscillator.start(at)
  oscillator.stop(at + decay * 8)
}

const bell = (bus: Bus, at: number, root: number, level: number) => {
  for (const [ratio, share, decay] of [
    [1, 1, 1.6],
    [2.76, 0.4, 0.9],
    [5.4, 0.18, 0.5],
    [8.93, 0.08, 0.3],
  ] as const) {
    tone(bus, at, root * ratio, level * share, decay, 0.6)
  }
}

const K_WEIGHTING = [
  {
    b: [1.53512485958697, -2.69169618940638, 1.19839281085285],
    a: [-1.69065929318241, 0.73248077421585],
  },
  { b: [1, -2, 1], a: [-1.99004745483398, 0.99007225036621] },
] as const

const kWeighted = (samples: Float32Array) => {
  const output = Float32Array.from(samples)
  for (const stage of K_WEIGHTING) {
    let x1 = 0
    let x2 = 0
    let y1 = 0
    let y2 = 0
    for (let index = 0; index < output.length; index += 1) {
      const x = output[index] ?? 0
      const y =
        stage.b[0] * x +
        stage.b[1] * x1 +
        stage.b[2] * x2 -
        stage.a[0] * y1 -
        stage.a[1] * y2
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      output[index] = y
    }
  }
  return output
}

const integratedLoudness = (
  channels: ReadonlyArray<Float32Array>,
  sampleRate: number,
) => {
  const weighted = channels.map(kWeighted)
  const block = Math.round(sampleRate * 0.4)
  const step = Math.round(sampleRate * 0.1)
  const length = weighted[0]?.length ?? 0
  const powers: Array<number> = []
  for (let start = 0; start + block <= length; start += step) {
    let sum = 0
    for (const channel of weighted) {
      let squares = 0
      for (let index = start; index < start + block; index += 1) {
        const value = channel[index] ?? 0
        squares += value * value
      }
      sum += squares / block
    }
    powers.push(sum)
  }
  const loudness = (power: number) =>
    -0.691 + 10 * Math.log10(Math.max(power, 1e-12))
  const absolute = powers.filter((power) => loudness(power) > -70)
  const mean = (values: ReadonlyArray<number>) =>
    values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1)
  const relativeGate = loudness(mean(absolute)) - 10
  return loudness(
    mean(absolute.filter((power) => loudness(power) > relativeGate)),
  )
}

export interface Score {
  readonly buffer: AudioBuffer
  readonly loudness: number
  readonly peak: number
}

export const renderScore = async (): Promise<Score> => {
  const context = new OfflineAudioContext(
    2,
    SAMPLE_RATE * LAUNCH_DURATION,
    SAMPLE_RATE,
  )
  const master = context.createGain()
  master.connect(context.destination)
  const reverb = context.createConvolver()
  reverb.buffer = impulse(context, 3.4, 41)
  const wetLevel = context.createGain()
  wetLevel.gain.value = 0.35
  reverb.connect(wetLevel)
  wetLevel.connect(master)
  const bus: Bus = { context, dry: master, wet: reverb }

  for (const tick of TICKS) {
    click(bus, tick, 0.55, 2900, tick)
    tone(bus, tick, 1318.5, 0.05, 0.02, 0.4)
  }
  Array.from(MESSAGE).forEach((_, index) => {
    click(bus, typedAt(index), 0.16, 1700 + (index % 5) * 90, 500 + index)
  })
  pad(bus)
  DECODE_TICKS.forEach((at, index) => {
    click(bus, at, 0.07, 5200 + (index % 4) * 400, 8000 + index)
  })
  CUTS.forEach((cut, index) => {
    crackle(bus, cut.at - 1 / 24, cut.strength, 7000 + index)
  })
  tone(bus, 20, 1760, 0.05, 0.9, 0.8)
  tone(bus, 20.08, 2637, 0.03, 0.7, 0.8)
  thump(bus, 22.4, 96, 44, 0.7, 0.6)
  click(bus, 22.4, 0.3, 600, 9001)
  bell(bus, 25.4, 880, 0.12)
  thump(bus, 28.2, 70, 55, 0.35, 0.9)

  const rendered = await context.startRendering()
  const channels = [rendered.getChannelData(0), rendered.getChannelData(1)]
  const measured = integratedLoudness(channels, SAMPLE_RATE)
  const gain = Math.pow(10, (TARGET_LUFS - measured) / 20)
  const ceiling = Math.pow(10, -1 / 20)
  const output = new AudioBuffer({
    length: rendered.length,
    numberOfChannels: 2,
    sampleRate: SAMPLE_RATE,
  })
  let peak = 0
  channels.forEach((channel, index) => {
    const scaled = channel.map((value) => {
      const level = value * gain
      const limited =
        Math.abs(level) > ceiling
          ? Math.sign(level) *
            (ceiling +
              (1 - ceiling) *
                Math.tanh((Math.abs(level) - ceiling) / (1 - ceiling)))
          : level
      peak = Math.max(peak, Math.abs(limited))
      return limited
    })
    output.copyToChannel(scaled, index)
  })
  return {
    buffer: output,
    loudness: integratedLoudness(
      [output.getChannelData(0), output.getChannelData(1)],
      SAMPLE_RATE,
    ),
    peak: 20 * Math.log10(Math.max(peak, 1e-9)),
  }
}

export const encodeWav = (buffer: AudioBuffer) => {
  const channels = buffer.numberOfChannels
  const frames = buffer.length
  const bytes = new ArrayBuffer(44 + frames * channels * 2)
  const view = new DataView(bytes)
  const text = (offset: number, value: string) =>
    Array.from(value).forEach((letter, index) =>
      view.setUint8(offset + index, letter.charCodeAt(0)),
    )
  text(0, "RIFF")
  view.setUint32(4, 36 + frames * channels * 2, true)
  text(8, "WAVE")
  text(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, buffer.sampleRate, true)
  view.setUint32(28, buffer.sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  text(36, "data")
  view.setUint32(40, frames * channels * 2, true)
  const data = Array.from({ length: channels }, (_, channel) =>
    buffer.getChannelData(channel),
  )
  for (let frame = 0; frame < frames; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const value = Math.max(-1, Math.min(1, data[channel]?.[frame] ?? 0))
      view.setInt16(
        44 + (frame * channels + channel) * 2,
        Math.round(value * 32767),
        true,
      )
    }
  }
  return bytes
}

export const waveformPeaks = (buffer: AudioBuffer, columns: number) => {
  const data = buffer.getChannelData(0)
  const span = Math.max(1, Math.floor(data.length / columns))
  return Array.from({ length: columns }, (_, column) => {
    let peak = 0
    for (let index = column * span; index < (column + 1) * span; index += 4) {
      peak = Math.max(peak, Math.abs(data[index] ?? 0))
    }
    return peak
  })
}
