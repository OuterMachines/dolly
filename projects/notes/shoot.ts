import { defineShoot, type Camera } from "@camera/shoot"
import { NOTE } from "@projects/notes/note"

const PORT = 4391

const open = (camera: Camera) =>
  camera.openWeb({
    url: `http://127.0.0.1:${PORT}/`,
    window: {
      width: 1280,
      height: 800,
      trafficLights: { x: 14, y: 13 },
      background: { r: 24, g: 24, b: 27, a: 1 },
    },
    scale: 3,
    serve: {
      executable: process.execPath,
      args: [`${camera.project}/app/serve.ts`],
      cwd: camera.project,
      env: { PORT: String(PORT) },
    },
  })

export default defineShoot({
  takes: {
    stills: async (camera) => {
      const app = await open(camera)
      const field = app.page.getByPlaceholder("Write a note…")
      await camera.still(app, { id: "empty", field: { locator: field } })
      await camera.still(app, {
        id: "blank",
        field: { locator: field, caret: false, placeholder: false },
      })
      await field.fill(NOTE)
      await camera.still(app, {
        id: "typed",
        field: { locator: field, chars: true },
      })
      await app.page.getByRole("button", { name: "Add note" }).click()
      await camera.still(app, {
        id: "added",
        field: { locator: field },
        marks: { note: app.page.locator("li.new") },
      })
    },
    clip: async (camera) => {
      const app = await open(camera)
      await camera.clip(app, {
        notes: "A note typed into Notes and added to the list.",
        cursorAt: { x: 940, y: 620 },
        act: async (take) => {
          await take.wait(700)
          await take.click(
            "field",
            app.page.getByPlaceholder("Write a note…"),
            { fx: 0.2 },
          )
          await take.wait(250)
          await take.type(NOTE)
          await take.wait(350)
          await take.click(
            "add",
            app.page.getByRole("button", { name: "Add note" }),
          )
          await take.markOn("note", app.page.locator("li.new"))
          await take.wait(1600)
        },
      })
    },
  },
})
