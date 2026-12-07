import {
  LAUNCH_DURATION,
  CUTS,
  DECODE_TICKS,
  MESSAGE,
  TICKS,
  typedAt,
} from "@projects/outer/film/launch"
import {
  bell,
  click,
  compose,
  crackle,
  send,
  thump,
  tone,
  type Bus,
  type Voice,
} from "@/film/score"

export const LAUNCH_VOICES: ReadonlyArray<Voice> = [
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

export const launchScore = () =>
  compose(LAUNCH_DURATION, (bus) => {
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
  })
