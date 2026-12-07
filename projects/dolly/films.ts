import { defineFilms } from "@/film/project"
import { productFilm } from "@projects/dolly/film/product"

export default defineFilms({
  app: "Dolly",
  films: [
    {
      id: "product",
      title: "Dolly, filmed with Dolly",
      take: "studio",
      make: productFilm,
    },
  ],
})
