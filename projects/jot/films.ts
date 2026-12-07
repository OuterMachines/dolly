import { loopFilm } from "@/film/loop"
import { defineFilms } from "@/film/project"

export default defineFilms({
  app: "Jot",
  films: [
    {
      id: "loop",
      title: "Adding a note in Jot, looped",
      take: "clip",
      loop: { flat: false, file: "jot-loop" },
      make: loopFilm("loop", {
        title: "Adding a note in Jot, looped",
        output: { width: 1920, height: 1200 },
        target: [600, 450],
        distance: 2.3,
        elevation: 40,
        azimuth: -14,
        roll: -2.5,
        focal: 50,
        aperture: 0.3,
        crossfade: 0.6,
        flat: false,
      }),
    },
  ],
})
