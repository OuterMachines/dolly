import {
  PerspectiveCamera,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { frameOfTime } from "@/film/clock"
import type { FilmEntry, Project } from "@/film/project"
import { initialLook, read, saveLook, type Look } from "@/film/look"
import { forgetMaterial, saveMaterial } from "@/film/material"
import type { Score } from "@/film/score"
import type { LoadedTake } from "@/film/take"
import type { Film, Shot } from "@/film/shot"
import { Gizmos } from "@/stage/gizmos"
import type { Material, MaterialProblem } from "@/stage/material"
import { FilmLane, keyLightPosition, Stage } from "@/stage/stage"
import { WINDOW_MATERIAL } from "@/stage/window-material"

export type ViewMode = "scene" | "lens" | "output"

export interface Projected {
  readonly x: number
  readonly y: number
  readonly visible: boolean
}

interface Orbit {
  readonly camera: PerspectiveCamera
  readonly target: Vector3
}

export class View {
  readonly canvas = document.createElement("canvas")
  readonly lane = new FilmLane()
  readonly controls: OrbitControls | undefined
  dirty = true
  private readonly context: CanvasRenderingContext2D | null

  constructor(
    readonly host: HTMLElement,
    readonly mode: ViewMode,
    readonly slot: string,
    readonly camera: PerspectiveCamera,
    target: Vector3,
    changed: () => void,
  ) {
    this.context = this.canvas.getContext("2d")
    host.appendChild(this.canvas)
    if (mode === "scene") {
      const controls = new OrbitControls(camera, this.canvas)
      controls.target.copy(target)
      controls.enableDamping = true
      controls.addEventListener("change", () => {
        this.dirty = true
        changed()
      })
      controls.update()
      this.controls = controls
    }
  }

  toScreen(point: Vector3): Projected {
    const projected = point.clone().project(this.camera)
    return {
      x: (projected.x * 0.5 + 0.5) * this.host.clientWidth,
      y: (0.5 - projected.y * 0.5) * this.host.clientHeight,
      visible: projected.z < 1,
    }
  }

  show(
    source: HTMLCanvasElement,
    width: number,
    height: number,
    place: {
      readonly left: number
      readonly top: number
      readonly width: number
      readonly height: number
    },
  ) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    const style = this.canvas.style
    style.left = `${place.left}px`
    style.top = `${place.top}px`
    style.width = `${place.width}px`
    style.height = `${place.height}px`
    if (this.context !== null) {
      this.context.globalCompositeOperation = "copy"
      this.context.drawImage(
        source,
        0,
        source.height - height,
        width,
        height,
        0,
        0,
        width,
        height,
      )
    }
  }

  dispose() {
    this.controls?.dispose()
    this.lane.dispose()
    this.canvas.remove()
  }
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
  time = 0
  playing = false
  look: Look
  material: Material
  materialProblem: MaterialProblem | undefined
  materialSaved: boolean
  shot: Shot
  score: Score | undefined
  keysReady = false
  revision = 0
  private readonly listeners = new Set<() => void>()
  private readonly views = new Set<View>()
  private readonly orbits = new Map<string, Orbit>()
  private stale = true
  private last = 0
  private audio: AudioContext | undefined
  private source: AudioBufferSourceNode | undefined
  private saveTimer = 0
  private materialTimer = 0
  private frameHandle = 0

  constructor(
    readonly project: Project,
    readonly take: LoadedTake,
    readonly entry: FilmEntry,
    saved: Material | undefined,
  ) {
    this.renderer.outputColorSpace = SRGBColorSpace
    this.stage = new Stage(
      this.renderer,
      take,
      Math.min(take.take.scale, 2),
      entry,
    )
    this.look = initialLook(project.id, entry.id, this.stage.film.look)
    this.material = saved ?? WINDOW_MATERIAL
    this.materialSaved = saved !== undefined
    this.materialProblem =
      saved === undefined ? undefined : this.stage.useMaterial(saved)
    this.shot = this.stage.shotAt(0, this.look)
    this.renderer.setPixelRatio(1)
    void this.stage.keys
      .ensure(take.take.keys.map((key) => key.id))
      .then(() => {
        this.keysReady = true
        this.touch()
      })
    if (entry.score !== undefined) {
      void entry.score.render().then((score) => {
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

  attach(host: HTMLElement, mode: ViewMode, slot: string) {
    const orbit = this.orbitOf(slot)
    const view = new View(host, mode, slot, orbit.camera, orbit.target, () =>
      this.notify(),
    )
    this.views.add(view)
    return view
  }

  detach(view: View) {
    const controls = view.controls
    if (controls !== undefined) {
      this.orbits.set(view.slot, {
        camera: view.camera,
        target: controls.target.clone(),
      })
    }
    this.views.delete(view)
    view.dispose()
  }

  copyOrbit(from: string, to: string) {
    const live = [...this.views].find((view) => view.slot === from)
    const orbit =
      live?.controls === undefined
        ? this.orbits.get(from)
        : { camera: live.camera, target: live.controls.target }
    if (orbit !== undefined) {
      this.orbits.set(to, {
        camera: orbit.camera.clone(),
        target: orbit.target.clone(),
      })
    }
  }

  redraw(view: View) {
    view.dirty = true
    this.notify()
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
      void saveLook(this.project.id, this.entry.id, look)
    }, 400)
    this.touch()
  }

  setMaterial(material: Material) {
    this.material = material
    this.materialProblem = this.stage.useMaterial(material)
    window.clearTimeout(this.materialTimer)
    if (this.materialProblem === undefined) {
      this.materialSaved = true
      this.materialTimer = window.setTimeout(() => {
        void saveMaterial(this.project.id, this.entry.id, material)
      }, 400)
    }
    this.touch()
  }

  resetMaterial() {
    window.clearTimeout(this.materialTimer)
    this.material = WINDOW_MATERIAL
    this.materialProblem = this.stage.useMaterial(WINDOW_MATERIAL)
    this.materialSaved = false
    void forgetMaterial(this.project.id, this.entry.id)
    this.touch()
  }

  dispose() {
    cancelAnimationFrame(this.frameHandle)
    this.stopAudio()
    for (const view of this.views) {
      view.dispose()
    }
    this.views.clear()
    this.stage.lane.dispose()
    this.renderer.dispose()
  }

  private orbitOf(slot: string): Orbit {
    const kept = this.orbits.get(slot)
    if (kept !== undefined) {
      return kept
    }
    const height = this.take.take.window.height
    const camera = new PerspectiveCamera(30, 1, 5, 400000)
    camera.up.set(0, 0, 1)
    camera.position.set(-height * 1.45, -height * 2.75, height * 2.25)
    return {
      camera,
      target: new Vector3(-height * 0.05, -height * 0.3, height * 0.56),
    }
  }

  private notify() {
    this.revision += 1
    for (const listener of this.listeners) {
      listener()
    }
  }

  private touch() {
    this.shot = this.stage.shotAt(this.time, this.look)
    this.stale = true
    for (const view of this.views) {
      view.dirty = true
    }
    this.notify()
  }

  private fit(width: number, height: number) {
    const size = this.renderer.getSize(new Vector2())
    if (width > size.x || height > size.y) {
      this.renderer.setSize(
        Math.max(width, size.x),
        Math.max(height, size.y),
        false,
      )
    }
    this.renderer.setViewport(0, 0, width, height)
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
      if (this.time >= this.film.duration && this.entry.score !== undefined) {
        this.time = this.film.duration - 1e-3
        this.pause()
      }
      this.time %= this.film.duration
      this.touch()
    }
    for (const view of this.views) {
      view.controls?.update()
    }
    const due = [...this.views].filter((view) => view.dirty)
    if (due.length === 0) {
      return
    }
    if (this.stale) {
      this.stale = false
      if (this.take.clip !== undefined) {
        const wanted = this.stage.around(this.time)
        this.stage.keys.retain(wanted)
        const missing = wanted.filter(
          (id) => this.stage.keys.get(id) === undefined,
        )
        if (missing.length > 0) {
          void this.stage.keys.ensure(missing).then(() => this.touch())
        }
      }
      this.stage.apply(this.shot, this.look)
      this.gizmos.update(
        this.shot,
        this.stage.film,
        this.stage.camera,
        keyLightPosition(this.look, this.stage.film.height),
        read(this.look, "surface.lift"),
      )
    }
    const ratio = Math.min(window.devicePixelRatio, 1.5)
    const aspect = this.film.output.width / this.film.output.height
    for (const view of due) {
      view.dirty = false
      const hostWidth = view.host.clientWidth
      const hostHeight = view.host.clientHeight
      if (hostWidth < 2 || hostHeight < 2) {
        continue
      }
      const fitWidth =
        view.mode === "scene"
          ? hostWidth
          : Math.min(hostWidth, hostHeight * aspect)
      const fitHeight = view.mode === "scene" ? hostHeight : fitWidth / aspect
      const width = Math.max(1, Math.round(fitWidth * ratio))
      const height = Math.max(1, Math.round(fitHeight * ratio))
      this.fit(width, height)
      const target = {
        output: null,
        width,
        height,
        flip: false,
      }
      if (view.mode === "scene") {
        view.camera.aspect = hostWidth / hostHeight
        view.camera.updateProjectionMatrix()
        this.stage.renderView(
          this.look,
          view.camera,
          this.gizmos.group,
          { ...target, depthOfField: false },
          view.lane,
        )
      } else {
        this.stage.renderFilm(
          this.shot,
          this.look,
          { ...target, depthOfField: true },
          this.frame(),
          view.mode === "output"
            ? 48
            : this.playing
              ? 64
              : read(this.look, "lens.samples"),
          view.lane,
        )
      }
      view.show(this.canvas, width, height, {
        left: (hostWidth - fitWidth) / 2,
        top: (hostHeight - fitHeight) / 2,
        width: fitWidth,
        height: fitHeight,
      })
    }
  }
}
