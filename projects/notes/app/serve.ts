import { join } from "node:path"

const page = Bun.file(join(import.meta.dir, "index.html"))

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(process.env["PORT"] ?? "4391"),
  fetch: () => new Response(page, { headers: { "content-type": "text/html" } }),
})

console.log(`Notes on ${server.url}`)
