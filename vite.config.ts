import * as BunServices from "@effect/platform-bun/BunServices"
import react from "@vitejs/plugin-react"
import { Effect, FileSystem, Path, Schema } from "effect"
import { defineConfig, type Plugin } from "vite"

const dollyRoot = import.meta.dirname

const LookDocument = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Number),
)

const Name = Schema.String.check(Schema.isPattern(/^[a-z0-9-]+$/u))

const ShaderDocument = Schema.fromJsonString(
  Schema.Struct({
    functions: Schema.String,
    nodes: Schema.Array(Schema.Unknown),
    wires: Schema.Array(Schema.Unknown),
  }),
)

const shaderFile = (query: URLSearchParams) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const project = yield* Schema.decodeUnknownEffect(Name)(
      query.get("project"),
    )
    const film = yield* Schema.decodeUnknownEffect(Name)(query.get("film"))
    return path.join(dollyRoot, "projects", project, "shaders", `${film}.json`)
  })

const shaderRequest = (method: string, query: URLSearchParams, body: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const file = yield* shaderFile(query)
    if (method === "GET") {
      return (yield* fs.exists(file))
        ? yield* fs.readFileString(file)
        : undefined
    }
    if (method === "DELETE") {
      yield* fs.remove(file, { force: true })
      const folder = path.dirname(file)
      const left = yield* fs
        .readDirectory(folder)
        .pipe(Effect.orElseSucceed(() => ["kept"]))
      if (left.length === 0) {
        yield* fs.remove(folder, { recursive: true })
      }
      return ""
    }
    yield* Schema.decodeUnknownEffect(ShaderDocument)(body)
    yield* fs.makeDirectory(path.dirname(file), { recursive: true })
    yield* fs.writeFileString(file, body)
    return ""
  }).pipe(Effect.provide(BunServices.layer))

const saveLook = (query: URLSearchParams, body: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const project = yield* Schema.decodeUnknownEffect(Name)(
      query.get("project"),
    )
    const film = yield* Schema.decodeUnknownEffect(Name)(query.get("film"))
    const look = yield* Schema.decodeUnknownEffect(LookDocument)(body)
    const looks = path.join(dollyRoot, "projects", project, "looks")
    yield* fs.makeDirectory(looks, { recursive: true })
    yield* fs.writeFileString(
      path.join(looks, `${film}.json`),
      `${JSON.stringify(look, null, 2)}\n`,
    )
  }).pipe(Effect.provide(BunServices.layer))

const filmStudio = (): Plugin => ({
  name: "dolly-studio",
  configureServer(server) {
    server.middlewares.use("/__film/shader", (request, response) => {
      const chunks: Array<Buffer> = []
      request.on("data", (chunk: Buffer) => chunks.push(chunk))
      request.on("end", () => {
        void Effect.runPromise(
          shaderRequest(
            request.method ?? "GET",
            new URL(request.url ?? "", "http://studio").searchParams,
            Buffer.concat(chunks).toString("utf8"),
          ).pipe(
            Effect.match({
              onFailure: (error) => {
                response.statusCode = 400
                response.end(String(error))
              },
              onSuccess: (text) => {
                if (text === undefined || text === "") {
                  response.statusCode = 204
                  response.end()
                } else {
                  response.setHeader("content-type", "application/json")
                  response.end(text)
                }
              },
            }),
          ),
        )
      })
    })
    server.middlewares.use("/__film/look", (request, response) => {
      const chunks: Array<Buffer> = []
      request.on("data", (chunk: Buffer) => chunks.push(chunk))
      request.on("end", () => {
        void Effect.runPromise(
          saveLook(
            new URL(request.url ?? "", "http://studio").searchParams,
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
  root: dollyRoot,
  plugins: [react(), filmStudio()],
  resolve: {
    alias: {
      "@projects": `${dollyRoot}/projects`,
      "@": `${dollyRoot}/src`,
    },
  },
  server: {
    port: 4380,
    strictPort: false,
    watch: {
      ignored: [
        "**/projects/*/looks/**",
        "**/projects/*/shaders/**",
        "**/projects/*/takes/**",
        "**/projects/*/renders/**",
      ],
    },
  },
  build: {
    rollupOptions: {
      input: {
        studio: `${dollyRoot}/index.html`,
        render: `${dollyRoot}/render.html`,
      },
    },
  },
})
