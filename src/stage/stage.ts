import {
  GLSL3,
  Mesh,
  WebGLRenderTarget,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  BufferGeometry,
  Float32BufferAttribute,
  Vector2,
  Vector3,
  Vector4,
  type Camera,
  type Object3D,
  type Texture,
  type WebGLRenderer,
} from "three"
import { verticalFov } from "@/film/clock"
import { read, type Look } from "@/film/look"
import { radians, type Vec3 } from "@/film/math"
import { clipFrameKey, type LoadedTake, type Rect } from "@/film/take"
import type { FilmEntry } from "@/film/project"
import type { Film, Shot } from "@/film/shot"
import { FilmPass, type FilmTarget } from "@/stage/film-pass"
import { blankTexture, KeyStore } from "@/stage/keys"
import {
  compileMaterial,
  shaderProblem,
  type Material,
  type MaterialProblem,
} from "@/stage/material"
import {
  SURFACE_FRAGMENT,
  SURFACE_VERTEX,
  WINDOW_PRELUDE,
  WINDOW_VERTEX,
} from "@/stage/shaders"
import { Titles } from "@/stage/titles"
import { WINDOW_MATERIAL } from "@/stage/window-material"

const NO_RECT = new Vector4(0, 0, 0, 0)

const rectVector = (rect: Rect | undefined) =>
  rect === undefined
    ? NO_RECT
    : new Vector4(rect.x, rect.y, rect.width, rect.height)

const roundedPanel = (width: number, height: number, radius: number) => {
  const r = Math.min(radius, width / 2, height / 2)
  const corners = [
    [width / 2 - r, height / 2 - r, 0],
    [-width / 2 + r, height / 2 - r, Math.PI / 2],
    [-width / 2 + r, -height / 2 + r, Math.PI],
    [width / 2 - r, -height / 2 + r, (Math.PI * 3) / 2],
  ] as const
  const outline = corners.flatMap(([x, y, start]) =>
    Array.from({ length: 13 }, (_, step) => {
      const angle = start + (step / 12) * (Math.PI / 2)
      return [x + Math.cos(angle) * r, y + Math.sin(angle) * r] as const
    }),
  )
  const positions = outline.flatMap((point, index) => {
    const next = outline[(index + 1) % outline.length] ?? point
    return [0, 0, 0, point[0], point[1], 0, next[0], next[1], 0]
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3))
  return geometry
}

const assign = (
  material: ShaderMaterial,
  name: string,
  value: number | Texture | Vector2 | Vector3 | Vector4,
) => {
  const uniform = material.uniforms[name]
  if (uniform !== undefined) {
    uniform.value = value
  }
}

export const keyLightPosition = (look: Look, height: number): Vec3 => [
  read(look, "pool.x"),
  read(look, "pool.y"),
  height * 1.2,
]

export const shotKeys = (shot: Shot, take: LoadedTake) =>
  [
    shot.screen.from,
    shot.screen.to,
    "blank",
    shot.screen.reveal?.key ?? "",
  ].filter(
    (id, index, ids) =>
      id !== "" &&
      ids.indexOf(id) === index &&
      (take.take.keys.some((key) => key.id === id) ||
        clipFrameKey(id) !== undefined),
  )

const DEEPENED_BACKDROP = 0.0095

const builtInShader = () => {
  const compiled = compileMaterial(WINDOW_MATERIAL, WINDOW_PRELUDE)
  if (!compiled.ok) {
    throw new Error(
      `The built-in window material does not compile: ${compiled.problem.message}`,
    )
  }
  return compiled.source
}

export class FilmLane {
  readonly titles = new Titles()
  readonly pass = new FilmPass()

  dispose() {
    this.titles.dispose()
    this.pass.dispose()
  }
}

export class Stage {
  readonly scene = new Scene()
  readonly camera = new PerspectiveCamera(34, 16 / 9, 1, 400000)
  readonly keys: KeyStore
  readonly lane = new FilmLane()
  film: Film
  private readonly blank = blankTexture()
  private readonly windowMaterial: ShaderMaterial
  private readonly surfaceMaterial: ShaderMaterial
  private readonly windowMesh: Mesh
  private readonly surfaceMesh: Mesh
  private shownFrom: Texture
  private shownTo: Texture
  private corner = -1
  private lift = -1
  private readonly trial = new WebGLRenderTarget(1, 1)

  constructor(
    readonly renderer: WebGLRenderer,
    readonly take: LoadedTake,
    pixelScale: number,
    readonly entry: FilmEntry,
  ) {
    this.shownFrom = this.blank
    this.shownTo = this.blank
    this.keys = new KeyStore(take, renderer, pixelScale)
    this.camera.up.set(0, 0, 1)
    const size = new Vector2(take.take.window.width, take.take.window.height)
    this.windowMaterial = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: WINDOW_VERTEX,
      fragmentShader: builtInShader(),
      uniforms: {
        keyFrom: { value: this.blank },
        keyTo: { value: this.blank },
        keyUnder: { value: this.blank },
        paintFrom: { value: NO_RECT },
        paintTo: { value: NO_RECT },
        keyMix: { value: 1 },
        revealRect: { value: NO_RECT },
        revealX: { value: 0 },
        revealOn: { value: 0 },
        caretRect: { value: NO_RECT },
        caretLevel: { value: 0 },
        caretColor: { value: new Vector3(0.1, 0.45, 0.85) },
        caretWidth: { value: 1.6 },
        windowSize: { value: size },
        lights: {
          value: new Vector3(
            (take.take.trafficLights?.x ?? 0) + 6,
            (take.take.trafficLights?.y ?? 0) + 6,
            take.take.trafficLights === undefined ? 0 : 1,
          ),
        },
        display: { value: 1 },
        density: { value: 2 },
        gap: { value: 0.055 },
        rowTop: { value: 0.07 },
        rowBottom: { value: 0.93 },
        glow: { value: 0.06 },
        detailFrom: { value: 0.1 },
        detailTo: { value: 0.3 },
        mipBias: { value: -0.35 },
        sheen: { value: 0.01 },
        rimWidth: { value: 1.6 },
        rim: { value: 0.012 },
        fresnelPower: { value: 4 },
        corner: { value: 16 },
        poolCentre: { value: new Vector2(-260, 200) },
        poolSigma: { value: 620 },
        poolLow: { value: 0.85 },
        poolHigh: { value: 1.08 },
        lightPosition: { value: new Vector3(0, 0, 1000) },
        depthInAlpha: { value: 1 },
        silhouette: { value: 0 },
        pointer: { value: new Vector3(0, 0, 0) },
        pointerPress: { value: 0 },
      },
    })
    this.surfaceMaterial = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: SURFACE_VERTEX,
      fragmentShader: SURFACE_FRAGMENT,
      uniforms: {
        windowSize: { value: size },
        corner: { value: 16 },
        lift: { value: 28 },
        albedo: { value: 0.035 },
        shadowStrength: { value: 0.85 },
        softness: { value: 0.9 },
        spill: { value: 0.05 },
        falloff: { value: 2600 },
        display: { value: 1 },
        poolCentre: { value: new Vector2(-260, 200) },
        poolSigma: { value: 620 },
        depthInAlpha: { value: 1 },
      },
    })
    this.windowMesh = new Mesh(
      roundedPanel(size.x, size.y, 16),
      this.windowMaterial,
    )
    this.surfaceMesh = new Mesh(
      new PlaneGeometry(60000, 60000),
      this.surfaceMaterial,
    )
    this.windowMesh.frustumCulled = false
    this.scene.add(this.surfaceMesh, this.windowMesh)
    this.film = entry.make(take, 28)
    this.surfaceMesh.visible = this.film.surface
  }

  useMaterial(material: Material): MaterialProblem | undefined {
    const compiled = compileMaterial(material, WINDOW_PRELUDE)
    if (!compiled.ok) {
      return compiled.problem
    }
    const shader = this.windowMaterial
    const previous = shader.fragmentShader
    if (compiled.source === previous) {
      return undefined
    }
    shader.fragmentShader = compiled.source
    shader.needsUpdate = true
    let problem: MaterialProblem | undefined
    const debug = this.renderer.debug
    const reporter = debug.onShaderError
    debug.onShaderError = (gl, program, _vertex, fragment) => {
      const log = gl.getShaderInfoLog(fragment) ?? ""
      problem = shaderProblem(
        log.trim() === "" ? (gl.getProgramInfoLog(program) ?? "") : log,
        gl.getShaderSource(fragment) ?? "",
        compiled,
      )
    }
    const target = this.renderer.getRenderTarget()
    this.renderer.setRenderTarget(this.trial)
    this.renderer.render(this.scene, this.camera)
    this.renderer.setRenderTarget(target)
    debug.onShaderError = reporter
    if (problem !== undefined) {
      shader.fragmentShader = previous
      shader.needsUpdate = true
    }
    return problem
  }

  shotAt(time: number, look: Look) {
    this.refit(look)
    return this.film.shotAt(time, {
      hold: read(look, "caret.hold"),
      afterglow: read(look, "caret.afterglow"),
    })
  }

  prepare(shot: Shot) {
    return this.keys.ensure(shotKeys(shot, this.take))
  }

  around(time: number) {
    return this.film.keysAround(time)
  }

  apply(shot: Shot, look: Look) {
    this.refit(look)
    const camera = shot.camera
    this.camera.fov = verticalFov(camera.focal)
    this.camera.aspect = this.film.output.width / this.film.output.height
    this.camera.near = Math.max(0.5, camera.distance * 0.02)
    this.camera.far = camera.distance * 400
    this.camera.updateProjectionMatrix()
    this.camera.position.set(...camera.position)
    this.camera.up.set(0, 0, 1)
    this.camera.lookAt(...camera.target)
    this.camera.rotateZ(radians(camera.roll))
    this.camera.updateMatrixWorld()

    const screen = shot.screen
    const from = this.keys.get(screen.from)
    const to = this.keys.get(screen.to)
    const under = this.keys.get("blank")
    const typed =
      screen.reveal === undefined ? undefined : this.keys.get(screen.reveal.key)
    const shown = typed ?? to
    const w = this.windowMaterial
    this.shownTo = shown?.texture ?? this.shownTo
    this.shownFrom = from?.texture ?? this.shownTo
    assign(w, "keyFrom", this.shownFrom)
    assign(w, "keyTo", this.shownTo)
    assign(w, "keyUnder", under?.texture ?? shown?.texture ?? this.blank)
    assign(
      w,
      "paintFrom",
      rectVector(under === undefined ? undefined : from?.key.marks["caret"]),
    )
    assign(
      w,
      "paintTo",
      rectVector(under === undefined ? undefined : shown?.key.marks["caret"]),
    )
    assign(w, "keyMix", from === undefined ? 1 : screen.mix)
    assign(w, "revealRect", rectVector(screen.reveal?.rect))
    assign(w, "revealX", screen.reveal?.x ?? 0)
    assign(
      w,
      "revealOn",
      screen.reveal === undefined || under === undefined ? 0 : 1,
    )
    const caretVisible = screen.caret !== undefined && under !== undefined
    assign(
      w,
      "caretRect",
      rectVector(caretVisible ? screen.caret?.rect : undefined),
    )
    assign(w, "caretLevel", caretVisible ? (screen.caret?.level ?? 0) : 0)
    const caretColor = shown?.caretColor ?? [0.1, 0.45, 0.85]
    assign(w, "caretColor", new Vector3(...caretColor))
    assign(w, "caretWidth", read(look, "caret.width"))
    assign(w, "display", screen.display)
    assign(
      w,
      "pointer",
      new Vector3(
        screen.pointer?.x ?? 0,
        screen.pointer?.y ?? 0,
        screen.pointer?.level ?? 0,
      ),
    )
    assign(w, "pointerPress", screen.pointer?.press ?? 0)
    assign(w, "density", read(look, "display.density"))
    assign(w, "gap", read(look, "display.gap"))
    assign(w, "rowTop", read(look, "display.rowTop"))
    assign(w, "rowBottom", read(look, "display.rowBottom"))
    assign(w, "glow", read(look, "display.glow"))
    assign(w, "detailFrom", read(look, "display.detailFrom"))
    assign(w, "detailTo", read(look, "display.detailTo"))
    assign(w, "mipBias", read(look, "display.mipBias"))
    assign(w, "sheen", read(look, "glass.sheen"))
    assign(w, "rimWidth", read(look, "glass.rimWidth"))
    assign(w, "rim", read(look, "glass.rim"))
    assign(w, "fresnelPower", read(look, "glass.fresnel"))
    assign(w, "corner", read(look, "glass.corner"))
    const pool = new Vector2(read(look, "pool.x"), read(look, "pool.y"))
    assign(w, "poolCentre", pool)
    assign(w, "poolSigma", read(look, "pool.sigma"))
    assign(w, "poolLow", read(look, "pool.low"))
    assign(w, "poolHigh", read(look, "pool.high"))
    assign(
      w,
      "lightPosition",
      new Vector3(...keyLightPosition(look, this.film.height)),
    )

    const s = this.surfaceMaterial
    assign(s, "corner", read(look, "glass.corner"))
    assign(s, "lift", read(look, "surface.lift"))
    assign(s, "albedo", read(look, "surface.albedo"))
    assign(s, "shadowStrength", read(look, "surface.shadow"))
    assign(s, "softness", read(look, "surface.softness"))
    assign(s, "spill", read(look, "surface.spill"))
    assign(s, "falloff", read(look, "surface.falloff"))
    assign(s, "display", screen.display)
    assign(s, "poolCentre", pool)
    assign(s, "poolSigma", read(look, "pool.sigma"))
  }

  renderFilm(
    shot: Shot,
    look: Look,
    target: FilmTarget,
    frame: number,
    samples: number,
    lane: FilmLane = this.lane,
  ) {
    this.setDepthInAlpha(true)
    lane.titles.update(shot.title, target.width, target.height)
    lane.pass.render(
      this.renderer,
      this.scene,
      this.camera,
      undefined,
      lane.titles.texture,
      {
        focus: shot.camera.focus,
        blur: read(look, "lens.blur") * shot.camera.aperture,
        maxBlur: read(look, "lens.maxBlur"),
        samples,
        exposure: read(look, "film.exposure") * shot.camera.exposure,
        bloom: read(look, "film.bloom"),
        threshold: read(look, "film.threshold"),
        shoulder: read(look, "film.shoulder"),
        vignette: read(look, "film.vignette"),
        grain: read(look, "film.grain"),
        fade: shot.fade,
        frame,
        titleOpacity: shot.title?.opacity ?? 0,
        backdrop: this.film.deepen
          ? DEEPENED_BACKDROP /
            (read(look, "film.exposure") * shot.camera.exposure)
          : 0,
        deepen: this.film.deepen,
        glitch: shot.glitch,
        glitchSeed: shot.glitchSeed,
      },
      { ...target, depthOfField: true },
    )
  }

  renderSilhouette(shot: Shot, look: Look, target: FilmTarget) {
    this.setDepthInAlpha(true)
    assign(this.windowMaterial, "silhouette", 1)
    const surface = this.surfaceMesh.visible
    this.surfaceMesh.visible = false
    this.lane.titles.update(undefined, 4, 4)
    this.lane.pass.render(
      this.renderer,
      this.scene,
      this.camera,
      undefined,
      this.lane.titles.texture,
      {
        focus: shot.camera.focus,
        blur: read(look, "lens.blur") * shot.camera.aperture,
        maxBlur: read(look, "lens.maxBlur"),
        samples: read(look, "lens.samples"),
        exposure: 1,
        bloom: 0,
        threshold: 1,
        shoulder: 0.999,
        vignette: 0,
        grain: 0,
        fade: 0,
        frame: 0,
        titleOpacity: 0,
        backdrop: 0,
        deepen: false,
        glitch: 0,
        glitchSeed: 0,
      },
      { ...target, depthOfField: true },
    )
    this.surfaceMesh.visible = surface
    assign(this.windowMaterial, "silhouette", 0)
  }

  renderView(
    look: Look,
    camera: Camera,
    overlay: Object3D,
    target: FilmTarget,
    lane: FilmLane = this.lane,
  ) {
    this.setDepthInAlpha(false)
    lane.titles.update(undefined, 4, 4)
    lane.pass.render(
      this.renderer,
      this.scene,
      camera,
      overlay,
      lane.titles.texture,
      {
        focus: 1,
        blur: 0,
        maxBlur: 0,
        samples: 1,
        exposure: read(look, "film.exposure"),
        bloom: read(look, "film.bloom") * 0.5,
        threshold: read(look, "film.threshold"),
        shoulder: read(look, "film.shoulder"),
        vignette: 0,
        grain: 0,
        fade: 0,
        frame: 0,
        titleOpacity: 0,
        backdrop: 0,
        deepen: false,
        glitch: 0,
        glitchSeed: 0,
      },
      { ...target, depthOfField: false },
    )
  }

  private setDepthInAlpha(on: boolean) {
    assign(this.windowMaterial, "depthInAlpha", on ? 1 : 0)
    assign(this.surfaceMaterial, "depthInAlpha", on ? 1 : 0)
  }

  private refit(look: Look) {
    const corner = read(look, "glass.corner")
    const lift = read(look, "surface.lift")
    if (corner !== this.corner) {
      this.corner = corner
      this.windowMesh.geometry.dispose()
      this.windowMesh.geometry = roundedPanel(
        this.film.width,
        this.film.height,
        corner,
      )
    }
    if (lift !== this.lift) {
      this.lift = lift
      this.windowMesh.position.z = lift
      this.film = this.entry.make(this.take, lift)
      this.surfaceMesh.visible = this.film.surface
    }
  }
}
