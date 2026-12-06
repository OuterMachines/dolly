import { LANDING_SHOTS, loopFilm, type LandingShot } from "@/film/landing"
import type { Film } from "@/film/shot"
import type { LoadedTake } from "@/film/take"
import { launchFilm } from "@/film/timeline"

export interface FilmEntry {
  readonly id: string
  readonly title: string
  readonly take: string
  readonly landing: LandingShot | undefined
  readonly make: (source: LoadedTake, lift: number) => Film
}

export const FILMS: ReadonlyArray<FilmEntry> = [
  {
    id: "launch",
    title: "Launch film",
    take: "launch",
    landing: undefined,
    make: launchFilm,
  },
  ...LANDING_SHOTS.map(
    (shot): FilmEntry => ({
      id: `landing-${shot.id}`,
      title: shot.title,
      take: `landing/${shot.id}`,
      landing: shot,
      make: loopFilm(shot),
    }),
  ),
]

export const filmEntry = (id: string) =>
  FILMS.find((entry) => entry.id === id) ?? FILMS[0]
