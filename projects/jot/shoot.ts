import { defineShoot, type Camera } from "@camera/shoot"
import { buildJot } from "@projects/jot/app/build"
import { NOTE } from "@projects/jot/note"

const open = async (camera: Camera) =>
  camera.openMac({
    app: await buildJot(),
    window: { width: 1280, height: 800 },
  })

export default defineShoot({
  takes: {
    stills: async (camera) => {
      const app = await open(camera)
      const draft = app.find({ identifier: "draft" })
      await camera.still(app, { id: "empty", field: { element: draft } })
      await draft.fill(NOTE)
      await camera.still(app, {
        id: "typed",
        field: { element: draft, chars: true },
      })
      await app.find({ role: "button", name: "Add" }).press()
      await camera.still(app, {
        id: "added",
        field: { element: draft },
        marks: { note: app.find({ identifier: "note-new" }) },
      })
    },
    clip: async (camera) => {
      const app = await open(camera)
      await camera.clip(app, {
        notes:
          "A note typed into Jot, a native SwiftUI app, and added to the Inbox.",
        cursorAt: { x: 900, y: 520 },
        act: async (take) => {
          await take.wait(700)
          await take.click("field", app.find({ identifier: "draft" }), {
            fx: 0.1,
          })
          await take.wait(250)
          await take.type(NOTE)
          await take.wait(350)
          await take.click("add", app.find({ role: "button", name: "Add" }))
          await take.markOn("note", app.find({ identifier: "note-new" }))
          await take.wait(1200)
          await take.click("ideas", app.find({ identifier: "shelf-ideas" }))
          await take.wait(1400)
        },
      })
    },
  },
})
