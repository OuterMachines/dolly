import type { Score, Voice } from "@/film/score"
import type { Film } from "@/film/shot"
import type { LoadedTake } from "@/film/take"

export interface Loop {
  readonly flat: boolean
  readonly file: string
}

export interface FilmScore {
  readonly voices: ReadonlyArray<Voice>
  readonly render: () => Promise<Score>
}

export interface FilmEntry {
  readonly id: string
  readonly title: string
  readonly take: string
  readonly loop?: Loop
  readonly score?: FilmScore
  readonly make: (source: LoadedTake, lift: number) => Film
}

export interface Films {
  readonly app: string
  readonly films: ReadonlyArray<FilmEntry>
}

export interface Project extends Films {
  readonly id: string
}

export const defineFilms = (films: Films) => films

const isFilms = (value: unknown): value is Films =>
  typeof value === "object" &&
  value !== null &&
  "app" in value &&
  typeof value.app === "string" &&
  "films" in value &&
  Array.isArray(value.films) &&
  value.films.length > 0

export const projectFrom = (
  id: string,
  module: unknown,
): Project | undefined => {
  const films =
    typeof module === "object" && module !== null && "default" in module
      ? module.default
      : undefined
  return isFilms(films) ? { id, app: films.app, films: films.films } : undefined
}

export const takesUrl = (project: Project) => `/projects/${project.id}/takes`

export const filmOf = (project: Project, id: string | null) =>
  project.films.find((entry) => entry.id === id) ?? project.films[0]
