import * as BunServices from "@effect/platform-bun/BunServices"
import react from "@vitejs/plugin-react"
import { Effect, FileSystem, Path, Schema } from "effect"
import { defineConfig, type Plugin } from "vite"

const filmRoot = import.meta.dirname

const LookDocument = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Number),
)

const FilmName = Schema.String.check(Schema.isPattern(/^[a-z0-9-]+$/u))

const saveLook = (film: string, body: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const name = yield* Schema.decodeUnknownEffect(FilmName)(film)
    const look = yield* Schema.decodeUnknownEffect(LookDocument)(body)
    yield* fs.writeFileString(
      path.join(filmRoot, "src", "film", "looks", `${name}.json`),
      `${JSON.stringify(look, null, 2)}\n`,
    )
  }).pipe(Effect.provide(BunServices.layer))

const filmStudio = (): Plugin => ({
  name: "outer-film-studio",
  configureServer(server) {
    server.middlewares.use("/__film/look", (request, response) => {
      const chunks: Array<Buffer> = []
      request.on("data", (chunk: Buffer) => chunks.push(chunk))
      request.on("end", () => {
        void Effect.runPromise(
          saveLook(
            new URL(request.url ?? "", "http://studio").searchParams.get(
              "film",
            ) ?? "",
            Buffer.concat(chunks).toString("utf8"),
          ).pipe(
            Effect.match({
              onFailure: (error) => {
                response.statusCode = 400
                response.end(String(error))
              },
              onSuccess: () => {
                response.statusCode = 204
                response.end()
              },
            }),
          ),
        )
      })
    })
  },
})

export default defineConfig({
  root: filmRoot,
  plugins: [react(), filmStudio()],
  resolve: {
    alias: { "@": `${filmRoot}/src` },
  },
  server: {
    port: 4380,
    strictPort: false,
    watch: {
      ignored: ["**/src/film/looks/**", "**/takes/**", "**/renders/**"],
    },
  },
  build: {
    rollupOptions: {
      input: {
        studio: `${filmRoot}/index.html`,
        render: `${filmRoot}/render.html`,
      },
    },
  },
})
