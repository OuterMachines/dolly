import { defineShoot, type Camera, type ClipTake } from "@camera/shoot"

const PORT = 4395
const ORIGIN = `http://127.0.0.1:${PORT}`
const SHOWN = { project: "notes", film: "typing" }
const MATERIAL = `${ORIGIN}/__film/shader?project=${SHOWN.project}&film=${SHOWN.film}`
const TINT = " * vec3(1.0, 0.72, 0.46)"

const open = (camera: Camera) =>
  camera.openWeb({
    url: `${ORIGIN}/?project=${SHOWN.project}&film=${SHOWN.film}&page=1&t=0`,
    window: { width: 1440, height: 900 },
    serve: {
      executable: process.execPath,
      args: [
        "node_modules/vite/bin/vite.js",
        "--port",
        String(PORT),
        "--strictPort",
        "--host",
        "127.0.0.1",
      ],
      cwd: `${camera.project}/../..`,
    },
  })

const keptMaterial = () =>
  fetch(MATERIAL).then((response) =>
    response.status === 204 ? undefined : response.text(),
  )

const restoreMaterial = (kept: string | undefined) =>
  kept === undefined
    ? fetch(MATERIAL, { method: "DELETE" })
    : fetch(MATERIAL, { method: "POST", body: kept })

const centreOf = async (take: ClipTake, selector: string) => {
  const box = await take.app.page.locator(selector).boundingBox()
  if (box === null) {
    throw new Error(`The studio shows no ${selector}`)
  }
  return {
    x: Math.round(box.x + box.width / 2),
    y: Math.round(box.y + box.height / 2),
    box,
  }
}

const workspace = (take: ClipTake, name: string) =>
  take.click(
    name.toLowerCase(),
    take.app.page.getByRole("button", { name, exact: true }),
  )

const tour = async (take: ClipTake) => {
  const page = take.app.page
  await take.wait(600)
  await take.click(
    "play",
    page.locator('[data-area="lens-timeline"] .play-button'),
  )
  await take.wait(3200)

  await workspace(take, "Stage")
  await take.wait(900)
  const scene = await centreOf(take, '[data-area="stage-view"]')
  await take.drag(
    "orbit",
    { x: scene.x - 70, y: scene.y + 30 },
    { x: scene.x + 50, y: scene.y + 36 },
    1700,
  )
  await take.wait(700)

  const timeline = await centreOf(
    take,
    '[data-area="stage-timeline"] .area-body svg',
  )
  const left = timeline.box.x + 96
  const span = timeline.box.width - 118
  await take.drag(
    "scrub",
    { x: Math.round(left + span * 0.3), y: timeline.y - 20 },
    { x: Math.round(left + span * 0.72), y: timeline.y - 20 },
    1500,
  )
  await take.wait(700)

  const corner = await centreOf(
    take,
    '[data-area="stage-view"] .area-corner[data-corner="tr"]',
  )
  await take.drag(
    "split",
    { x: corner.x, y: corner.y },
    { x: Math.round(scene.box.x + scene.box.width * 0.52), y: corner.y + 70 },
    1100,
  )
  await take.wait(500)
  await take.choose(
    "lens view",
    page.locator('[data-area="area1"] .area-editor'),
    "lens",
  )
  await take.wait(2000)

  await workspace(take, "Shader")
  await take.wait(900)
  await take.click(
    "glass",
    page
      .locator(".node", {
        has: page.locator(".node-name", { hasText: /^Glass$/u }),
      })
      .locator(".node-code"),
  )
  await take.wait(700)
  const editor = page.locator(".code-editor")
  await take.moveTo(editor, { fx: 0.42, fy: 0.27 })
  await take.offCamera(() =>
    editor.evaluate((element) => {
      if (element instanceof HTMLTextAreaElement) {
        const at =
          element.value.indexOf("return color;") + "return color".length
        element.focus()
        element.setSelectionRange(at, at)
      }
    }),
  )
  await take.markOn("code", editor)
  await take.type(TINT, 70)
  await take.wait(1400)

  await workspace(take, "Lens")
  await take.wait(3000)
}

const NOTES_TAKE = "../notes/takes/stills/take.json"

export default defineShoot({
  takes: {
    studio: async (camera) => {
      if (!(await Bun.file(`${camera.project}/${NOTES_TAKE}`).exists())) {
        throw new Error(
          "The studio shows the Notes film, which has no takes yet: run bun run shoot notes first.",
        )
      }
      const app = await open(camera)
      const kept = await keptMaterial()
      await Bun.sleep(3000)
      try {
        await camera.clip(app, {
          notes:
            "Dolly's studio filming Notes: play, orbit, scrub, split, edit the glass, look through the lens.",
          cursorAt: { x: 1080, y: 640 },
          act: tour,
        })
      } finally {
        await restoreMaterial(kept)
      }
    },
  },
})
