import {
  Color,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  NoBlending,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Object3D,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from "three"
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js"
import {
  BLOOM_DOWN_FRAGMENT,
  BLOOM_UP_FRAGMENT,
  DOF_FRAGMENT,
  FINAL_FRAGMENT,
  QUAD_VERTEX,
  TILE_FRAGMENT,
} from "@/stage/shaders"

const TILE = 32
const BLOOM_LEVELS = 6

export interface FilmSettings {
  readonly focus: number
  readonly blur: number
  readonly maxBlur: number
  readonly samples: number
  readonly exposure: number
  readonly bloom: number
  readonly threshold: number
  readonly shoulder: number
  readonly vignette: number
  readonly grain: number
  readonly fade: number
  readonly frame: number
  readonly titleOpacity: number
  readonly backdrop: number
  readonly deepen: boolean
  readonly glitch: number
  readonly glitchSeed: number
}

export interface FilmTarget {
  readonly output: WebGLRenderTarget | null
  readonly width: number
  readonly height: number
  readonly depthOfField: boolean
  readonly flip: boolean
}

const quadMaterial = (
  fragmentShader: string,
  uniforms: ShaderMaterial["uniforms"],
) =>
  new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: QUAD_VERTEX,
    fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  })

const floatTarget = (width: number, height: number, samples = 0) =>
  new WebGLRenderTarget(width, height, {
    type: HalfFloatType,
    samples,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    depthBuffer: samples > 0,
  })

export class FilmPass {
  private width = 0
  private height = 0
  private scene = floatTarget(1, 1, 4)
  private tiles = floatTarget(1, 1)
  private focused = floatTarget(1, 1)
  private bloomDown: Array<WebGLRenderTarget> = []
  private bloomUp: Array<WebGLRenderTarget> = []
  private readonly quad = new FullScreenQuad()

  private readonly tileMaterial = quadMaterial(TILE_FRAGMENT, {
    sceneMap: { value: null },
    tile: { value: TILE },
    focus: { value: 1000 },
    blur: { value: 0.05 },
    maxBlur: { value: 0.045 },
    resolution: { value: new Vector2(1, 1) },
  })

  private readonly dofMaterial = quadMaterial(DOF_FRAGMENT, {
    sceneMap: { value: null },
    tileMap: { value: null },
    samples: { value: 64 },
    frame: { value: 0 },
    focus: { value: 1000 },
    blur: { value: 0.05 },
    maxBlur: { value: 0.045 },
    resolution: { value: new Vector2(1, 1) },
  })

  private readonly downMaterial = quadMaterial(BLOOM_DOWN_FRAGMENT, {
    source: { value: null },
    texel: { value: new Vector2(1, 1) },
    prefilter: { value: 0 },
    threshold: { value: 1 },
    exposure: { value: 1 },
  })

  private readonly upMaterial = quadMaterial(BLOOM_UP_FRAGMENT, {
    source: { value: null },
    base: { value: null },
    texel: { value: new Vector2(1, 1) },
  })

  private readonly finalMaterial = quadMaterial(FINAL_FRAGMENT, {
    imageMap: { value: null },
    bloomMap: { value: null },
    titleMap: { value: null },
    exposure: { value: 1 },
    bloomStrength: { value: 0 },
    shoulder: { value: 0.7 },
    vignette: { value: 0 },
    grain: { value: 0 },
    fade: { value: 0 },
    titleOpacity: { value: 0 },
    frame: { value: 0 },
    flip: { value: 0 },
    aspect: { value: 16 / 9 },
    deepen: { value: 0 },
    glitch: { value: 0 },
    glitchSeed: { value: 0 },
  })

  get sceneTexture() {
    return this.scene.texture
  }

  get focusedTexture() {
    return this.focused.texture
  }

  resize(width: number, height: number) {
    if (width === this.width && height === this.height) {
      return
    }
    this.width = width
    this.height = height
    this.dispose()
    this.scene = floatTarget(width, height, 4)
    this.tiles = floatTarget(Math.ceil(width / TILE), Math.ceil(height / TILE))
    this.tiles.texture.minFilter = NearestFilter
    this.tiles.texture.magFilter = NearestFilter
    this.focused = floatTarget(width, height)
    this.bloomDown = Array.from({ length: BLOOM_LEVELS }, (_, level) =>
      floatTarget(
        Math.max(1, Math.round(width / 2 ** (level + 1))),
        Math.max(1, Math.round(height / 2 ** (level + 1))),
      ),
    )
    this.bloomUp = this.bloomDown.map((target) =>
      floatTarget(target.width, target.height),
    )
  }

  render(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    overlay: Object3D | undefined,
    title: Texture,
    settings: FilmSettings,
    target: FilmTarget,
  ) {
    this.resize(target.width, target.height)
    renderer.setRenderTarget(this.scene)
    renderer.setClearColor(
      new Color(settings.backdrop, settings.backdrop, settings.backdrop),
      target.depthOfField ? 100000 : 1,
    )
    renderer.clear(true, true, true)
    renderer.render(scene, camera)
    if (overlay !== undefined) {
      renderer.autoClear = false
      renderer.render(overlay, camera)
      renderer.autoClear = true
    }

    const resolution = new Vector2(target.width, target.height)
    const image = target.depthOfField
      ? this.depthOfField(renderer, settings, resolution)
      : this.scene.texture
    const bloom = this.bloom(renderer, image, settings)

    const uniforms = this.finalMaterial.uniforms
    this.assign(uniforms, "imageMap", image)
    this.assign(uniforms, "bloomMap", bloom)
    this.assign(uniforms, "titleMap", title)
    this.assign(uniforms, "exposure", settings.exposure)
    this.assign(uniforms, "bloomStrength", settings.bloom / BLOOM_LEVELS)
    this.assign(uniforms, "shoulder", settings.shoulder)
    this.assign(uniforms, "vignette", settings.vignette)
    this.assign(uniforms, "grain", settings.grain)
    this.assign(uniforms, "fade", settings.fade)
    this.assign(uniforms, "titleOpacity", settings.titleOpacity)
    this.assign(uniforms, "frame", settings.frame)
    this.assign(uniforms, "flip", target.flip ? 1 : 0)
    this.assign(uniforms, "deepen", settings.deepen ? 1 : 0)
    this.assign(uniforms, "glitch", settings.glitch)
    this.assign(uniforms, "glitchSeed", settings.glitchSeed)
    this.assign(uniforms, "aspect", target.width / target.height)
    renderer.setRenderTarget(target.output)
    this.quad.material = this.finalMaterial
    this.quad.render(renderer)
  }

  dispose() {
    this.scene.dispose()
    this.tiles.dispose()
    this.focused.dispose()
    for (const target of [...this.bloomDown, ...this.bloomUp]) {
      target.dispose()
    }
  }

  private assign(
    uniforms: ShaderMaterial["uniforms"],
    name: string,
    value: Texture | number | Vector2 | null,
  ) {
    const uniform = uniforms[name]
    if (uniform !== undefined) {
      uniform.value = value
    }
  }

  private lens(
    uniforms: ShaderMaterial["uniforms"],
    settings: FilmSettings,
    resolution: Vector2,
  ) {
    this.assign(uniforms, "focus", settings.focus)
    this.assign(uniforms, "blur", settings.blur)
    this.assign(uniforms, "maxBlur", settings.maxBlur)
    this.assign(uniforms, "resolution", resolution)
  }

  private depthOfField(
    renderer: WebGLRenderer,
    settings: FilmSettings,
    resolution: Vector2,
  ) {
    this.lens(this.tileMaterial.uniforms, settings, resolution)
    this.assign(this.tileMaterial.uniforms, "sceneMap", this.scene.texture)
    renderer.setRenderTarget(this.tiles)
    this.quad.material = this.tileMaterial
    this.quad.render(renderer)

    this.lens(this.dofMaterial.uniforms, settings, resolution)
    this.assign(this.dofMaterial.uniforms, "sceneMap", this.scene.texture)
    this.assign(this.dofMaterial.uniforms, "tileMap", this.tiles.texture)
    this.assign(this.dofMaterial.uniforms, "samples", settings.samples)
    this.assign(this.dofMaterial.uniforms, "frame", settings.frame)
    renderer.setRenderTarget(this.focused)
    this.quad.material = this.dofMaterial
    this.quad.render(renderer)
    return this.focused.texture
  }

  private bloom(
    renderer: WebGLRenderer,
    image: Texture,
    settings: FilmSettings,
  ) {
    const down = this.downMaterial.uniforms
    this.assign(down, "threshold", settings.threshold)
    this.assign(down, "exposure", settings.exposure)
    this.quad.material = this.downMaterial
    this.bloomDown.reduce(
      (source, target, level) => {
        this.assign(down, "source", source.texture)
        this.assign(
          down,
          "texel",
          new Vector2(0.5 / source.width, 0.5 / source.height),
        )
        this.assign(down, "prefilter", level === 0 ? 1 : 0)
        renderer.setRenderTarget(target)
        this.quad.render(renderer)
        return {
          texture: target.texture,
          width: target.width,
          height: target.height,
        }
      },
      { texture: image, width: this.width, height: this.height },
    )
    const up = this.upMaterial.uniforms
    this.quad.material = this.upMaterial
    const last = this.bloomDown.length - 1
    return this.bloomUp.reduceRight((source, target, level) => {
      const base = this.bloomDown[level]
      if (base === undefined) {
        return source
      }
      if (level === last) {
        return base.texture
      }
      const smaller = this.bloomDown[level + 1] ?? base
      this.assign(up, "source", source)
      this.assign(up, "base", base.texture)
      this.assign(
        up,
        "texel",
        new Vector2(0.5 / smaller.width, 0.5 / smaller.height),
      )
      renderer.setRenderTarget(target)
      this.quad.render(renderer)
      return target.texture
    }, this.bloomDown[last]?.texture ?? image)
  }
}
