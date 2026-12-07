import { CanvasTexture, LinearFilter, SRGBColorSpace } from "three"
import type { Title } from "@/film/shot"

const TITLE_FONT =
  "'Geist Mono Variable', 'Geist Mono', ui-monospace, monospace"

export const loadTitleFonts = () =>
  Promise.all([
    document.fonts.load(`500 96px ${TITLE_FONT}`),
    document.fonts.load(`400 96px ${TITLE_FONT}`),
  ]).then(() => undefined)

export class Titles {
  private readonly canvas = document.createElement("canvas")
  readonly texture = new CanvasTexture(this.canvas)
  private drawn = ""

  constructor() {
    this.texture.colorSpace = SRGBColorSpace
    this.texture.minFilter = LinearFilter
    this.texture.generateMipmaps = false
  }

  update(title: Title | undefined, width: number, height: number) {
    const signature = `${title?.text ?? ""}|${title?.span.toFixed(3) ?? ""}|${width}x${height}`
    if (signature === this.drawn) {
      return
    }
    this.drawn = signature
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
      this.texture.dispose()
    }
    const context = this.canvas.getContext("2d")
    if (context === null) {
      return
    }
    context.clearRect(0, 0, width, height)
    if (title !== undefined) {
      context.font = `500 ${Math.round(height * 0.05)}px ${TITLE_FONT}`
      context.textAlign = "left"
      context.textBaseline = "middle"
      context.fillStyle = "rgb(236 236 238)"
      const advance = context.measureText("M").width
      const left = width / 2 - (title.span * advance) / 2
      Array.from(title.text).forEach((character, index) => {
        context.fillText(character, left + index * advance, height / 2)
      })
    }
    this.texture.needsUpdate = true
  }

  dispose() {
    this.texture.dispose()
  }
}
