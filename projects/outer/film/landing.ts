import type { Output } from "@/film/shot"
import { loopFilm, type LoopShot } from "@/film/loop"
import type { FilmEntry } from "@/film/project"

interface LandingShot extends LoopShot {
  readonly id: string
  readonly file: string
}

const tilted = (
  id: string,
  title: string,
  output: Output,
  target: readonly [number, number],
  angles: readonly [number, number, number, number],
): LandingShot => ({
  id,
  file: id,
  title,
  output,
  target,
  distance: angles[0],
  elevation: angles[1],
  azimuth: angles[2],
  roll: angles[3],
  focal: 50,
  aperture: 0.8,
  crossfade: 0.6,
  flat: false,
})

const PORTRAIT: Output = { width: 1440, height: 1600 }
const LANDSCAPE: Output = { width: 1600, height: 1200 }

const LANDING_SHOTS: ReadonlyArray<LandingShot> = [
  {
    id: "hero",
    file: "hero-dev",
    title: "Landing · hero",
    output: { width: 2560, height: 1606 },
    target: [720, 450],
    distance: 1,
    elevation: 89.9,
    azimuth: 0,
    roll: 0,
    focal: 50,
    aperture: 0,
    crossfade: 0,
    flat: true,
  },
  tilted(
    "activity",
    "Landing · activity",
    { width: 2560, height: 1488 },
    [1190, 400],
    [1.55, 42, -20, -5],
  ),
  tilted("tasks", "Landing · tasks", PORTRAIT, [1220, 640], [1.5, 38, -24, -6]),
  {
    ...tilted(
      "spaces",
      "Landing · spaces",
      PORTRAIT,
      [430, 400],
      [2.3, 44, -28, -6],
    ),
    crossfade: 0,
  },
  tilted(
    "places",
    "Landing · places",
    LANDSCAPE,
    [1205, 540],
    [1.35, 42, -20, -5],
  ),
  tilted(
    "vc",
    "Landing · version control",
    PORTRAIT,
    [860, 500],
    [3.4, 44, -16, -4],
  ),
  tilted(
    "plugins",
    "Landing · plugins",
    LANDSCAPE,
    [720, 450],
    [2.05, 48, -16, -4],
  ),
  {
    ...tilted(
      "agents",
      "Landing · agents",
      LANDSCAPE,
      [915, 470],
      [1.46, 47, -16, -4],
    ),
    crossfade: 0,
  },
]

export const LANDING_FILMS: ReadonlyArray<FilmEntry> = LANDING_SHOTS.map(
  (shot) => ({
    id: `landing-${shot.id}`,
    title: shot.title,
    take: `landing/${shot.id}`,
    loop: { flat: shot.flat, file: shot.file },
    make: loopFilm(`landing-${shot.id}`, shot),
  }),
)
