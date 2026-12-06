import {
  PerspectiveCamera,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { frameOfTime } from "@/film/clock"
import type { FilmEntry } from "@/film/films"
import { initialLook, read, saveLook, type Look } from "@/film/look"
import { renderScore, type Score } from "@/film/score"
import type { LoadedTake } from "@/film/take"
import type { Film, Shot } from "@/film/shot"
import { Gizmos } from "@/stage/gizmos"
import { keyLightPosition, Stage } from "@/stage/stage"

export type ViewMode = "scene" | "lens" | "output"

export interface Projected {
  readonly x: number
  readonly y: number
  readonly visible: boolean
}

export class Engine {
  readonly canvas = document.createElement("canvas")
  readonly renderer = new WebGLRenderer({
    canvas: this.canvas,
    antialias: false,
    powerPreference: "high-performance",
    premultipliedAlpha: false,
  })
  readonly stage: Stage
  readonly gizmos = new Gizmos()
  readonly viewCamera = new PerspectiveCamera(30, 1, 5, 400000)
  readonly controls: OrbitControls
  time = 0
  playing = false
  look: Look
  shot: Shot
  score: Score | undefined
  keysReady = false
  revision = 0
  private readonly listeners = new Set<() => void>()
  private host: HTMLElement | undefined
  private mode: ViewMode = "scene"
  private dirty = true
  private last = 0
  private audio: AudioContext | undefined
  private source: AudioBufferSourceNode | undefined
  private saveTimer = 0
  private frameHandle = 0

  constructor(
    readonly take: LoadedTake,
    readonly entry: FilmEntry,
  ) {
    this.renderer.outputColorSpace = SRGBColorSpace
    this.stage = new Stage(
      this.renderer,
      take,
      Math.min(take.take.scale, 2),
      entry,
    )
    this.look = initialLook(entry.id, this.stage.film.look)
    const look = this.look
    this.shot = this.stage.shotAt(0, look)
    const height = take.take.window.height
    this.viewCamera.up.set(0, 0, 1)
    this.viewCamera.position.set(-height * 1.45, -height * 2.75, height * 2.25)
    this.controls = new OrbitControls(this.viewCamera, this.canvas)
    this.controls.target.set(-height * 0.05, -height * 0.3, height * 0.56)
    this.controls.enableDamping = true
    this.controls.addEventListener("change", () => {
      this.dirty = true
    })
    this.controls.update()
    void this.stage.keys
      .ensure(take.take.keys.map((key) => key.id))
      .then(() => {
        this.keysReady = true
        this.touch()
      })
    if (this.stage.film.scored) {
      void renderScore().then((score) => {
        this.score = score
        this.touch()
      })
    }
    this.frameHandle = requestAnimationFrame(this.loop)
  }

  get film(): Film {
    return this.stage.film
  }

  frame() {
    return frameOfTime(this.time, this.film.fps, this.film.duration)
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  snapshot = () => this.revision

  attach(host: HTMLElement, mode: ViewMode) {
    this.host = host
    this.mode = mode
    host.appendChild(this.canvas)
    this.controls.enabled = mode === "scene"
    this.dirty = true
  }

  detach(host: HTMLElement) {
    if (this.host === host) {
      this.host = undefined
      this.canvas.remove()
    }
  }

  seek(time: number) {
    this.time = Math.max(0, Math.min(this.film.duration - 1e-3, time))
    if (this.playing) {
      this.startAudio()
    }
    this.touch()
  }

  step(frames: number) {
    this.pause()
    this.seek((this.frame() + frames) / this.film.fps + 1e-4)
  }

  toggle() {
    if (this.playing) {
      this.pause()
    } else {
      this.playing = true
      this.last = performance.now()
      if (this.time >= this.film.duration - 0.05) {
        this.time = 0
      }
      this.startAudio()
      this.touch()
    }
  }

  pause() {
    this.playing = false
    this.stopAudio()
    this.touch()
  }

  setLook(look: Look) {
    this.look = look
    window.clearTimeout(this.saveTimer)
    this.saveTimer = window.setTimeout(() => {
      void saveLook(this.film.id, look)
    }, 400)
    this.touch()
  }

  project(point: Vector3): Projected {
    const host = this.host
    if (host === undefined) {
      return { x: 0, y: 0, visible: false }
    }
    const projected = point.clone().project(this.viewCamera)
    return {
      x: (projected.x * 0.5 + 0.5) * host.clientWidth,
      y: (0.5 - projected.y * 0.5) * host.clientHeight,
      visible: projected.z < 1,
    }
  }

  dispose() {
    cancelAnimationFrame(this.frameHandle)
    this.stopAudio()
    this.controls.dispose()
    this.renderer.dispose()
  }

  private touch() {
    this.dirty = true
    this.revision += 1
    for (const listener of this.listeners) {
      listener()
    }
  }

  private startAudio() {
    this.stopAudio()
    if (this.score === undefined) {
      return
    }
    this.audio ??= new AudioContext({
      sampleRate: this.score.buffer.sampleRate,
    })
    const source = this.audio.createBufferSource()
    source.buffer = this.score.buffer
    source.connect(this.audio.destination)
    source.start(0, this.time)
    this.source = source
  }

  private stopAudio() {
    this.source?.stop()
    this.source?.disconnect()
    this.source = undefined
  }

  private loop = (now: number) => {
    this.frameHandle = requestAnimationFrame(this.loop)
    if (this.playing) {
      this.time += (now - this.last) / 1000
      this.last = now
      if (this.time >= this.film.duration && this.film.scored) {
        this.time = this.film.duration - 1e-3
        this.pause()
      }
      this.time %= this.film.duration
      this.touch()
    }
    if (this.mode === "scene") {
      this.controls.update()
    }
    const host = this.host
    if (host === undefined || !this.dirty) {
      return
    }
    this.dirty = false
    this.shot = this.stage.shotAt(this.time, this.look)
    if (this.take.clip !== undefined) {
      const wanted = this.stage.around(this.time)
      this.stage.keys.retain(wanted)
      void this.stage.keys.ensure(wanted).then(() => {
        this.dirty = true
      })
    }
    this.stage.apply(this.shot, this.look)
    const ratio = Math.min(window.devicePixelRatio, 1.5)
    const hostWidth = Math.max(1, host.clientWidth)
    const hostHeight = Math.max(1, host.clientHeight)
    if (this.mode === "scene") {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(hostWidth * ratio, hostHeight * ratio, false)
      this.canvas.style.width = `${hostWidth}px`
      this.canvas.style.height = `${hostHeight}px`
      this.canvas.style.left = "0px"
      this.canvas.style.top = "0px"
      this.viewCamera.aspect = hostWidth / hostHeight
      this.viewCamera.updateProjectionMatrix()
      this.gizmos.update(
        this.shot,
        this.stage.film,
        this.stage.camera,
        keyLightPosition(this.look, this.stage.film.height),
        read(this.look, "surface.lift"),
      )
      this.stage.renderView(this.look, this.viewCamera, this.gizmos.group, {
        output: null,
        width: Math.round(hostWidth * ratio),
        height: Math.round(hostHeight * ratio),
        depthOfField: false,
        flip: false,
      })
      return
    }
    const aspect = this.film.output.width / this.film.output.height
    const fitWidth = Math.min(hostWidth, hostHeight * aspect)
    const fitHeight = fitWidth / aspect
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(fitWidth * ratio, fitHeight * ratio, false)
    this.canvas.style.width = `${fitWidth}px`
    this.canvas.style.height = `${fitHeight}px`
    this.canvas.style.left = `${(hostWidth - fitWidth) / 2}px`
    this.canvas.style.top = `${(hostHeight - fitHeight) / 2}px`
    const samples =
      this.mode === "output"
        ? 48
        : this.playing
          ? 64
          : read(this.look, "lens.samples")
    this.stage.renderFilm(
      this.shot,
      this.look,
      {
        output: null,
        width: Math.round(fitWidth * ratio),
        height: Math.round(fitHeight * ratio),
        depthOfField: true,
        flip: false,
      },
      this.frame(),
      samples,
    )
  }
}
