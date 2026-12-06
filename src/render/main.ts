import "@fontsource-variable/geist/index.css"
import "@fontsource-variable/geist-mono/index.css"
import { Effect } from "effect"
import {
  SRGBColorSpace,
  UnsignedByteType,
  WebGLRenderTarget,
  WebGLRenderer,
} from "three"
import { frameCount, timeOfFrame } from "@/film/clock"
import { filmEntry } from "@/film/films"
import { initialLook, read } from "@/film/look"
import { encodeWav, renderScore } from "@/film/score"
import { loadTake } from "@/film/take"
import { shotKeys, Stage } from "@/stage/stage"
import { loadTitleFonts } from "@/stage/titles"

export interface FilmReady {
  readonly film: string
  readonly take: string
  readonly frames: number
  readonly fps: number
  readonly width: number
  readonly height: number
  readonly scored: boolean
}

export interface FilmRender {
  readonly ready: Promise<FilmReady>
  readonly frame: (index: number) => Promise<number>
  readonly score: () => Promise<number>
  readonly poster: (index: number) => Promise<void>
  readonly mask: (index: number) => Promise<void>
}

declare global {
  interface Window {
    film?: FilmRender
  }
}

const params = new URLSearchParams(window.location.search)
const entry = filmEntry(params.get("film") ?? "launch")
const keyScale = Number(params.get("scale") ?? "8")

const post = (path: string, body: BodyInit) =>
  fetch(path, { method: "POST", body }).then((response) =>
    response.ok
      ? undefined
      : Promise.reject(
          new Error(`The sink refused ${path}: ${response.status}`),
        ),
  )

const setup = Effect.runPromise(
  Effect.all([
    loadTake(params.get("take") ?? entry?.take ?? "launch"),
    Effect.promise(loadTitleFonts),
  ]),
).then(([take]) => {
  if (entry === undefined) {
    return Promise.reject(new Error("No film"))
  }
  const canvas = document.createElement("canvas")
  const renderer = new WebGLRenderer({
    canvas,
    antialias: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance",
    premultipliedAlpha: false,
  })
  renderer.outputColorSpace = SRGBColorSpace
  const stage = new Stage(
    renderer,
    take,
    Math.min(take.take.scale, keyScale),
    entry,
  )
  const film = stage.film
  const width = Number(params.get("width") ?? film.output.width)
  const height = Number(params.get("height") ?? film.output.height)
  canvas.width = width
  canvas.height = height
  const look = initialLook(entry.id, film.look)
  const output = new WebGLRenderTarget(width, height, {
    type: UnsignedByteType,
    depthBuffer: false,
  })
  const pixels = new Uint8Array(width * height * 4)
  const place = async (index: number) => {
    const shot = stage.shotAt(timeOfFrame(index, film.fps), look)
    await stage.prepare(shot)
    stage.keys.retain(shotKeys(shot, take))
    stage.apply(shot, look)
    return shot
  }
  const image = () => {
    renderer.readRenderTargetPixels(output, 0, 0, width, height, pixels)
    return new ImageData(new Uint8ClampedArray(pixels), width, height)
  }
  return {
    take,
    stage,
    film,
    look,
    output,
    pixels,
    width,
    height,
    place,
    image,
    renderer,
  }
})

window.film = {
  ready: setup.then(({ take, film, width, height }) => ({
    film: film.id,
    take: take.name,
    frames: frameCount(film.duration, film.fps),
    fps: film.fps,
    width,
    height,
    scored: film.scored,
  })),
  frame: async (index) => {
    const { stage, look, output, width, height, place, renderer, pixels } =
      await setup
    const started = performance.now()
    const shot = await place(index)
    stage.renderFilm(
      shot,
      look,
      { output, width, height, depthOfField: true, flip: true },
      index,
      read(look, "lens.samples"),
    )
    renderer.readRenderTargetPixels(output, 0, 0, width, height, pixels)
    await post(`/__film/frame?index=${index}`, pixels)
    return performance.now() - started
  },
  score: async () => {
    const score = await renderScore()
    await post("/__film/score", encodeWav(score.buffer))
    return score.loudness
  },
  poster: async (index) => {
    const { stage, look, output, width, height, place, image } = await setup
    const shot = await place(index)
    stage.renderFilm(
      shot,
      look,
      { output, width, height, depthOfField: true, flip: true },
      index,
      read(look, "lens.samples"),
    )
    const canvas = new OffscreenCanvas(width, height)
    canvas.getContext("2d")?.putImageData(image(), 0, 0)
    await post(
      "/__film/still?name=poster",
      await canvas.convertToBlob({ type: "image/webp", quality: 0.9 }),
    )
  },
  mask: async (index) => {
    const { stage, look, output, width, height, place, image } = await setup
    const shot = await place(index)
    stage.renderSilhouette(shot, look, {
      output,
      width,
      height,
      depthOfField: true,
      flip: true,
    })
    const coverage = image()
    const data = coverage.data
    for (let offset = 0; offset < data.length; offset += 4) {
      data[offset + 3] = 255 - (data[offset] ?? 0)
      data[offset] = 0
      data[offset + 1] = 0
      data[offset + 2] = 0
    }
    const full = new OffscreenCanvas(width, height)
    full.getContext("2d")?.putImageData(coverage, 0, 0)
    const half = new OffscreenCanvas(
      Math.round(width / 2),
      Math.round(height / 2),
    )
    const context = half.getContext("2d")
    if (context !== null) {
      context.imageSmoothingQuality = "high"
      context.drawImage(full, 0, 0, half.width, half.height)
    }
    await post(
      "/__film/still?name=mask",
      await half.convertToBlob({ type: "image/png" }),
    )
  },
}
