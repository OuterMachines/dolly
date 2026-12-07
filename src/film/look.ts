import { Schema } from "effect"

export interface LookParam {
  readonly key: string
  readonly label: string
  readonly value: number
  readonly min: number
  readonly max: number
  readonly step: number
  readonly unit: string
}

const param = (
  key: string,
  label: string,
  value: number,
  range: readonly [number, number, number],
  unit = "",
): LookParam => ({
  key,
  label,
  value,
  min: range[0],
  max: range[1],
  step: range[2],
  unit,
})

export const LOOK_PARAMS = [
  param("lens.blur", "Blur", 0.05, [0, 0.25, 0.001]),
  param("lens.maxBlur", "Max blur", 0.045, [0.005, 0.1, 0.001]),
  param("lens.samples", "Samples", 256, [16, 512, 16]),
  param("film.exposure", "Exposure", 1.75, [0.25, 4, 0.01]),
  param("film.bloom", "Bloom", 0.55, [0, 2, 0.01]),
  param("film.threshold", "Bloom threshold", 0.85, [0, 2, 0.01]),
  param("film.shoulder", "Shoulder", 0.7, [0.3, 0.98, 0.01]),
  param("film.vignette", "Vignette", 0.6, [0, 1, 0.01]),
  param("film.grain", "Grain", 0.05, [0, 0.3, 0.005]),
  param("display.density", "Density", 2, [1, 4, 1], "px / pt"),
  param("display.gap", "Gap", 0.055, [0, 0.3, 0.005]),
  param("display.rowTop", "Row top", 0.07, [0, 0.45, 0.01]),
  param("display.rowBottom", "Row bottom", 0.93, [0.55, 1, 0.01]),
  param("display.glow", "Glass glow", 0.06, [0, 0.5, 0.01]),
  param("display.detailFrom", "Detail from", 0.1, [0.01, 0.5, 0.01]),
  param("display.detailTo", "Detail to", 0.3, [0.05, 1, 0.01]),
  param("display.mipBias", "Mip bias", -0.35, [-2, 1, 0.05]),
  param("glass.sheen", "Sheen", 0.01, [0, 0.1, 0.001]),
  param("glass.rimWidth", "Rim width", 1.6, [0, 8, 0.1], "pt"),
  param("glass.rim", "Rim", 0.012, [0, 0.1, 0.001]),
  param("glass.fresnel", "Fresnel power", 4, [1, 8, 0.1]),
  param("glass.corner", "Corner radius", 16, [0, 40, 0.5], "pt"),
  param("pool.x", "Pool x", -260, [-1500, 1500, 10], "pt"),
  param("pool.y", "Pool y", 200, [-1000, 1000, 10], "pt"),
  param("pool.sigma", "Pool σ", 620, [100, 2000, 10], "pt"),
  param("pool.low", "Pool low", 0.85, [0, 1.5, 0.01]),
  param("pool.high", "Pool high", 1.08, [0, 2, 0.01]),
  param("surface.lift", "Lift", 28, [0, 200, 1], "pt"),
  param("surface.albedo", "Albedo", 0.035, [0, 0.3, 0.001]),
  param("surface.shadow", "Shadow", 0.85, [0, 1, 0.01]),
  param("surface.softness", "Softness", 0.9, [0.1, 4, 0.05]),
  param("surface.spill", "Screen spill", 0.05, [0, 0.5, 0.005]),
  param("surface.falloff", "Falloff", 2600, [400, 10000, 50], "pt"),
  param("caret.width", "Caret width", 1.6, [0.5, 4, 0.1], "pt"),
  param("caret.hold", "Hold", 0.5, [0.05, 1, 0.01], "s"),
  param("caret.afterglow", "Afterglow", 0.026, [0, 0.2, 0.001], "s"),
  param("caret.paint", "Paint offset", 2.5, [0.5, 8, 0.1], "pt"),
] as const

export type LookKey = (typeof LOOK_PARAMS)[number]["key"]

export type Look = ReadonlyMap<LookKey, number>

const SavedLook = Schema.Struct({
  default: Schema.Record(Schema.String, Schema.Number),
})

const saved = new Map(
  Object.entries(
    import.meta.glob("/projects/*/looks/*.json", { eager: true }),
  ).map(([path, module]) => [
    path.replace(
      /^\/projects\/(?<project>[^/]+)\/looks\/(?<film>[^/]+)\.json$/u,
      "$<project>/$<film>",
    ),
    Schema.decodeUnknownSync(SavedLook)(module).default,
  ]),
)

export const lookParam = (key: LookKey) =>
  LOOK_PARAMS.find((candidate) => candidate.key === key) ?? LOOK_PARAMS[0]

export const initialLook = (
  project: string,
  film: string,
  overrides: ReadonlyArray<readonly [LookKey, number]>,
): Look => {
  const values = saved.get(`${project}/${film}`) ?? {}
  return new Map(
    LOOK_PARAMS.map((entry) => [
      entry.key,
      values[entry.key] ??
        overrides.find(([key]) => key === entry.key)?.[1] ??
        entry.value,
    ]),
  )
}

export const read = (look: Look, key: LookKey) =>
  look.get(key) ?? lookParam(key).value

export const withValue = (look: Look, key: LookKey, value: number): Look =>
  new Map([...look, [key, value]])

const lookDocument = (look: Look) => JSON.stringify(Object.fromEntries(look))

export const saveLook = (project: string, film: string, look: Look) =>
  fetch(`/__film/look?${new URLSearchParams({ project, film }).toString()}`, {
    method: "POST",
    body: lookDocument(look),
  })
