import type { LookKey } from "@/film/look"
import type { Vec3 } from "@/film/math"
import type { Rect } from "@/film/take"

export interface Beat {
  readonly at: number
  readonly name: string
}

export interface Cue {
  readonly at: number
  readonly key: string
}

export interface CaretTiming {
  readonly hold: number
  readonly afterglow: number
}

export interface CameraShot {
  readonly target: Vec3
  readonly position: Vec3
  readonly distance: number
  readonly elevation: number
  readonly azimuth: number
  readonly roll: number
  readonly focal: number
  readonly focus: number
  readonly aperture: number
  readonly exposure: number
}

export interface Reveal {
  readonly key: string
  readonly under: string
  readonly rect: Rect
  readonly x: number
}

export interface CaretShot {
  readonly rect: Rect
  readonly level: number
}

export interface PointerShot {
  readonly x: number
  readonly y: number
  readonly level: number
  readonly press: number
}

export interface ScreenShot {
  readonly from: string
  readonly to: string
  readonly mix: number
  readonly display: number
  readonly reveal: Reveal | undefined
  readonly caret: CaretShot | undefined
  readonly pointer: PointerShot | undefined
}

export interface Title {
  readonly text: string
  readonly span: number
  readonly opacity: number
}

export interface Shot {
  readonly time: number
  readonly beat: string
  readonly camera: CameraShot
  readonly screen: ScreenShot
  readonly fade: number
  readonly title: Title | undefined
  readonly glitch: number
  readonly glitchSeed: number
}

export interface Curve {
  readonly label: string
  readonly at: (time: number) => number
}

export interface Output {
  readonly width: number
  readonly height: number
}

export interface Film {
  readonly id: string
  readonly title: string
  readonly fps: number
  readonly duration: number
  readonly output: Output
  readonly width: number
  readonly height: number
  readonly beats: ReadonlyArray<Beat>
  readonly points: ReadonlyArray<number>
  readonly accents: ReadonlyArray<number>
  readonly segments: ReadonlyArray<Cue>
  readonly curve: Curve
  readonly caret: ((time: number, timing: CaretTiming) => number) | undefined
  readonly scored: boolean
  readonly surface: boolean
  readonly deepen: boolean
  readonly look: ReadonlyArray<readonly [LookKey, number]>
  readonly shotAt: (time: number, timing: CaretTiming) => Shot
  readonly cameraAt: (time: number) => CameraShot
  readonly keysAround: (time: number) => ReadonlyArray<string>
}
