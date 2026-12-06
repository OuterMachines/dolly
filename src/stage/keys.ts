import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  Texture,
  type WebGLRenderer,
} from "three"
import type { Vec3 } from "@/film/math"
import {
  clipFrameKey,
  takeImageUrl,
  type LoadedTake,
  type TakeKey,
} from "@/film/take"

export interface LoadedKey {
  readonly key: TakeKey
  readonly texture: Texture
  readonly caretColor: Vec3
}

const linear = (channel: number) => {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

const FALLBACK_CARET: Vec3 = [0.1, 0.45, 0.85]

const caretColorOf = (
  bitmap: ImageBitmap,
  key: TakeKey,
  pixelScale: number,
): Vec3 => {
  const caret = key.marks["caret"]
  if (caret === undefined) {
    return FALLBACK_CARET
  }
  const canvas = new OffscreenCanvas(1, 5)
  const context = canvas.getContext("2d", { willReadFrequently: true })
  if (context === null) {
    return FALLBACK_CARET
  }
  const centreX = (caret.x + caret.width / 2) * pixelScale
  const top = (caret.y + caret.height * 0.25) * pixelScale
  const span = caret.height * 0.5 * pixelScale
  context.drawImage(bitmap, centreX - 0.5, top, 1, span, 0, 0, 1, 5)
  const pixels = context.getImageData(0, 0, 1, 5).data
  const brightest = [0, 1, 2, 3, 4]
    .map((row) => [
      pixels[row * 4] ?? 0,
      pixels[row * 4 + 1] ?? 0,
      pixels[row * 4 + 2] ?? 0,
    ])
    .reduce((best, candidate) =>
      (candidate[0] ?? 0) + (candidate[1] ?? 0) + (candidate[2] ?? 0) >
      (best[0] ?? 0) + (best[1] ?? 0) + (best[2] ?? 0)
        ? candidate
        : best,
    )
  return [
    linear(brightest[0] ?? 0),
    linear(brightest[1] ?? 0),
    linear(brightest[2] ?? 0),
  ]
}

export const blankTexture = () => {
  const texture = new DataTexture(new Uint8Array([8, 8, 9, 255]), 1, 1)
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

export class KeyStore {
  private readonly loading = new Map<string, Promise<LoadedKey>>()
  private readonly ready = new Map<string, LoadedKey>()

  constructor(
    readonly source: LoadedTake,
    private readonly renderer: WebGLRenderer,
    readonly pixelScale: number,
  ) {}

  get(id: string) {
    return this.ready.get(id)
  }

  ensure(ids: ReadonlyArray<string>) {
    return Promise.all(ids.map((id) => this.load(id))).then(() => undefined)
  }

  retain(ids: ReadonlyArray<string>) {
    for (const [id, loaded] of this.ready) {
      if (!ids.includes(id)) {
        loaded.texture.dispose()
        this.ready.delete(id)
        this.loading.delete(id)
      }
    }
  }

  private load(id: string) {
    const existing = this.loading.get(id)
    if (existing !== undefined) {
      return existing
    }
    const key =
      this.source.take.keys.find((candidate) => candidate.id === id) ??
      clipFrameKey(id)
    const pending =
      key === undefined
        ? Promise.reject(new Error(`The take has no key ${id}`))
        : this.decode(key)
    this.loading.set(id, pending)
    return pending
  }

  private async decode(key: TakeKey) {
    const response = await fetch(takeImageUrl(this.source.name, key))
    const blob = await response.blob()
    const window = this.source.take.window
    const width = Math.round(window.width * this.pixelScale)
    const height = Math.round(window.height * this.pixelScale)
    const bitmap = await createImageBitmap(blob, {
      resizeWidth: width,
      resizeHeight: height,
      resizeQuality: "high",
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    })
    const texture = new Texture(bitmap)
    texture.flipY = false
    texture.colorSpace = SRGBColorSpace
    texture.generateMipmaps = true
    texture.minFilter = LinearMipmapLinearFilter
    texture.magFilter = LinearFilter
    texture.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    texture.needsUpdate = true
    this.renderer.initTexture(texture)
    const loaded: LoadedKey = {
      key,
      texture,
      caretColor: caretColorOf(bitmap, key, this.pixelScale),
    }
    this.ready.set(key.id, loaded)
    return loaded
  }
}
