import { verticalFov } from "@/film/clock"
import type { LookKey } from "@/film/look"
import {
  clamp,
  mix,
  mix3,
  orbit,
  radians,
  smootherstep,
  smoothstep,
  type Vec3,
} from "@/film/math"
import type { CameraShot, Film, Output, Shot } from "@/film/shot"
import { clipFrameId, type LoadedTake, type Rect } from "@/film/take"

export interface LandingShot {
  readonly id: string
  readonly file: string
  readonly title: string
  readonly output: Output
  readonly target: readonly [number, number]
  readonly distance: number
  readonly elevation: number
  readonly azimuth: number
  readonly roll: number
  readonly focal: number
  readonly aperture: number
  readonly crossfade: number
  readonly flat: boolean
}

const TILTED_LOOK: ReadonlyArray<readonly [LookKey, number]> = [
  ["film.exposure", 1],
  ["film.bloom", 0.2],
  ["film.vignette", 0],
  ["film.grain", 0],
  ["film.shoulder", 0.92],
  ["pool.low", 0.92],
  ["pool.high", 1.04],
  ["glass.sheen", 0.006],
  ["glass.rim", 0.008],
  ["lens.samples", 160],
]

const FLAT_LOOK: ReadonlyArray<readonly [LookKey, number]> = [
  ["glass.corner", 0],
  ["glass.rim", 0],
  ["glass.sheen", 0],
  ["pool.low", 1],
  ["pool.high", 1],
  ["film.bloom", 0],
  ...TILTED_LOOK,
]

const tilted = (
  id: string,
  title: string,
  output: Output,
  target: readonly [number, number],
  angles: readonly [number, number, number, number],
): LandingShot => ({
  id,
  file: id,
  title,
  output,
  target,
  distance: angles[0],
  elevation: angles[1],
  azimuth: angles[2],
  roll: angles[3],
  focal: 50,
  aperture: 0.8,
  crossfade: 0.6,
  flat: false,
})

const PORTRAIT: Output = { width: 1440, height: 1600 }
const LANDSCAPE: Output = { width: 1600, height: 1200 }

export const LANDING_SHOTS: ReadonlyArray<LandingShot> = [
  {
    id: "hero",
    file: "hero-dev",
    title: "Landing · hero",
    output: { width: 2560, height: 1606 },
    target: [720, 450],
    distance: 1,
    elevation: 89.9,
    azimuth: 0,
    roll: 0,
    focal: 50,
    aperture: 0,
    crossfade: 0,
    flat: true,
  },
  tilted(
    "activity",
    "Landing · activity",
    { width: 2560, height: 1488 },
    [1190, 400],
    [1.55, 42, -20, -5],
  ),
  tilted("tasks", "Landing · tasks", PORTRAIT, [1220, 640], [1.5, 38, -24, -6]),
  {
    ...tilted(
      "spaces",
      "Landing · spaces",
      PORTRAIT,
      [430, 400],
      [2.3, 44, -28, -6],
    ),
    crossfade: 0,
  },
  tilted(
    "places",
    "Landing · places",
    LANDSCAPE,
    [1205, 540],
    [1.35, 42, -20, -5],
  ),
  tilted(
    "vc",
    "Landing · version control",
    PORTRAIT,
    [860, 500],
    [3.4, 44, -16, -4],
  ),
  tilted(
    "plugins",
    "Landing · plugins",
    LANDSCAPE,
    [720, 450],
    [2.05, 48, -16, -4],
  ),
  {
    ...tilted(
      "agents",
      "Landing · agents",
      LANDSCAPE,
      [915, 470],
      [1.46, 47, -16, -4],
    ),
    crossfade: 0,
  },
]

export const loopFilm =
  (shot: LandingShot) =>
  (source: LoadedTake, lift: number): Film => {
    const clip = source.clip
    const width = source.take.window.width
    const height = source.take.window.height
    const fps = clip?.fps ?? 30
    const frames = Math.max(1, clip?.frames ?? 1)
    const from = Math.max(clip?.loop?.from ?? 0, shot.crossfade)
    const to = clip?.loop?.to ?? frames / fps
    const duration = Math.max(1 / fps, to - from)
    const fade = Math.max(0, Math.min(shot.crossfade, from, duration / 4))
    const events = clip?.events ?? []
    const aspect = shot.output.width / shot.output.height
    const world = (x: number, y: number): Vec3 => [
      x - width / 2,
      height / 2 - y,
      lift,
    ]
    const centreOf = (rect: Rect) =>
      world(rect.x + rect.width / 2, rect.y + rect.height / 2)
    const target = world(shot.target[0], shot.target[1])
    const fitted =
      width / (2 * aspect * Math.tan(radians(verticalFov(shot.focal)) / 2))
    const distance = shot.flat ? fitted : shot.distance * height
    const position = orbit(target, distance, shot.elevation, shot.azimuth)
    const frameAt = (seconds: number) =>
      clipFrameId(clamp(Math.round(seconds * fps), 0, frames - 1))
    const blendAt = (time: number) =>
      fade > 0 ? smoothstep(duration - fade, duration, time) : 0

    const lookAt = (content: number) =>
      events.reduce(
        (point, event) =>
          mix3(
            point,
            centreOf(event.rect),
            smootherstep(event.at - 0.15, event.at + 0.45, content),
          ),
        target,
      )

    const focusAt = (content: number) => {
      const point = lookAt(content)
      return Math.hypot(
        point[0] - position[0],
        point[1] - position[1],
        point[2] - position[2],
      )
    }

    const cameraAt = (time: number): CameraShot => ({
      target,
      position,
      distance,
      elevation: shot.elevation,
      azimuth: shot.azimuth,
      roll: shot.roll,
      focal: shot.focal,
      focus: mix(
        focusAt(from + time),
        focusAt(from + time - duration),
        blendAt(time),
      ),
      aperture: shot.aperture,
      exposure: 1,
    })

    const eventName = (time: number) =>
      events.filter((event) => event.at <= from + time).at(-1)?.name ??
      shot.title

    const shotAt = (time: number): Shot => {
      const blend = blendAt(time)
      return {
        time,
        beat: eventName(time),
        camera: cameraAt(time),
        screen: {
          from: frameAt(from + time),
          to:
            blend > 0 ? frameAt(from + time - duration) : frameAt(from + time),
          mix: blend,
          display: 1,
          reveal: undefined,
          caret: undefined,
          pointer: undefined,
        },
        fade: 0,
        title: undefined,
        glitch: 0,
        glitchSeed: 0,
      }
    }

    const relative = events
      .map((event) => ({ at: event.at - from, name: event.name }))
      .filter((event) => event.at >= 0 && event.at < duration)

    return {
      id: `landing-${shot.id}`,
      title: shot.title,
      fps,
      duration,
      output: shot.output,
      width,
      height,
      beats: relative,
      points: relative.map((event) => event.at),
      accents: fade > 0 ? [duration - fade] : [],
      segments: relative.map((event) => ({ at: event.at, key: event.name })),
      curve: { label: "FOCUS", at: (time) => cameraAt(time).focus },
      caret: undefined,
      scored: false,
      surface: false,
      deepen: true,
      look: shot.flat ? FLAT_LOOK : TILTED_LOOK,
      shotAt,
      cameraAt,
      keysAround: (time) =>
        [0, 1, 2, 3, 4, 5, 6, 7, 8]
          .map((ahead) => frameAt(from + time + ahead / fps))
          .concat(blendAt(time) > 0 ? [frameAt(from + time - duration)] : []),
    }
  }
