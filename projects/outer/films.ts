import { defineFilms } from "@/film/project"
import { LANDING_FILMS } from "@projects/outer/film/landing"
import { launchFilm } from "@projects/outer/film/launch"
import { LAUNCH_VOICES, launchScore } from "@projects/outer/film/score"

export default defineFilms({
  app: "Outer",
  films: [
    {
      id: "launch",
      title: "Launch film",
      take: "launch",
      make: launchFilm,
      score: { voices: LAUNCH_VOICES, render: launchScore },
    },
    ...LANDING_FILMS,
  ],
})
