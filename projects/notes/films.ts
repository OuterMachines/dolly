import { loopFilm } from "@/film/loop"
import { defineFilms } from "@/film/project"
import { typingFilm } from "@projects/notes/film/typing"

export default defineFilms({
  app: "Notes",
  films: [
    { id: "typing", title: "Typing a note", take: "stills", make: typingFilm },
    {
      id: "loop",
      title: "Adding a note, looped",
      take: "clip",
      loop: { flat: false, file: "notes-loop" },
      make: loopFilm("loop", {
        title: "Adding a note, looped",
        output: { width: 1600, height: 1200 },
        target: [640, 300],
        distance: 1.45,
        elevation: 44,
        azimuth: -20,
        roll: -5,
        focal: 50,
        aperture: 0.8,
        crossfade: 0.6,
        flat: false,
      }),
    },
  ],
})
