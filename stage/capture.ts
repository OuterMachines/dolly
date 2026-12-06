import { Console, Effect, FileSystem, Path, Result } from "effect"
import * as Base64 from "effect/encoding/Base64"
import {
  AppFailed,
  SCALE,
  VIEWPORT,
  attempt,
  settle,
  type App,
} from "@stage/app"

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface Shot {
  readonly id: string
  readonly caret: boolean
  readonly placeholder: boolean
  readonly latest?: string
  readonly chars?: string
  readonly rows?: ReadonlyArray<string>
  readonly chip?: string
}

export interface Key {
  readonly id: string
  readonly image: string
  readonly marks: Readonly<Record<string, Rect>>
  readonly chars?: ReadonlyArray<number>
}

interface Measured {
  readonly marks: Readonly<Record<string, Rect>>
  readonly chars: ReadonlyArray<number>
}

interface Measure {
  readonly caret: boolean
  readonly placeholder: boolean
  readonly latest: string | null
  readonly chars: string | null
  readonly rows: ReadonlyArray<string>
  readonly chip: string | null
}

const measure = (app: App, input: Measure) =>
  attempt("measure", () =>
    app.page.evaluate((spec) => {
      const round = (value: number) => Math.round(value * 100) / 100
      const rectOf = (rect: DOMRect): Rect => ({
        x: round(rect.x),
        y: round(rect.y),
        width: round(rect.width),
        height: round(rect.height),
      })
      const marks: Record<string, Rect> = {}
      const textarea = Array.from(
        document.querySelectorAll<HTMLTextAreaElement>(
          "textarea[data-outer-prompt-input]",
        ),
      ).find((element) =>
        (element.getAttribute("aria-label") ?? "").startsWith("Message"),
      )
      if (textarea === undefined)
        throw new Error("The composer is not on screen.")
      const style = getComputedStyle(textarea)
      const caretColor = style.caretColor
      const painted = (element: HTMLElement) => {
        const look = getComputedStyle(element)
        return (
          (look.backgroundColor !== "rgba(0, 0, 0, 0)" &&
            look.backgroundColor !== "transparent") ||
          look.backgroundImage !== "none" ||
          Number.parseFloat(look.borderTopWidth) > 0
        )
      }
      let box: HTMLElement | null = textarea
      while (
        box !== null &&
        (box.querySelector("[aria-label='Send message']") === null ||
          !painted(box))
      )
        box = box.parentElement
      if (box !== null) marks.composer = rectOf(box.getBoundingClientRect())
      const area = textarea.getBoundingClientRect()
      const mirror = document.createElement("div")
      for (const property of [
        "font-family",
        "font-size",
        "font-weight",
        "font-style",
        "letter-spacing",
        "line-height",
        "padding-top",
        "padding-right",
        "padding-bottom",
        "padding-left",
        "border-top-width",
        "border-right-width",
        "border-bottom-width",
        "border-left-width",
        "text-indent",
        "text-transform",
        "word-spacing",
        "tab-size",
        "font-feature-settings",
        "font-variation-settings",
        "font-kerning",
        "font-optical-sizing",
        "text-rendering",
        "box-sizing",
      ])
        mirror.style.setProperty(property, style.getPropertyValue(property))
      mirror.style.position = "fixed"
      mirror.style.left = `${area.left}px`
      mirror.style.top = `${area.top - textarea.scrollTop}px`
      mirror.style.width = `${area.width}px`
      mirror.style.whiteSpace = "pre-wrap"
      mirror.style.overflowWrap = "break-word"
      mirror.style.borderStyle = "solid"
      mirror.style.borderColor = "transparent"
      mirror.style.visibility = "hidden"
      mirror.style.pointerEvents = "none"
      const node = document.createTextNode(textarea.value)
      mirror.append(node, document.createTextNode("​"))
      document.body.append(mirror)
      const at = (offset: number) => {
        const range = document.createRange()
        range.setStart(
          offset < node.length ? node : (mirror.lastChild ?? node),
          offset < node.length ? offset : 0,
        )
        range.collapse(true)
        return range.getClientRects()[0] ?? range.getBoundingClientRect()
      }
      const caretRect = at(textarea.value.length)
      const lineHeight = Number.parseFloat(style.lineHeight)
      const caretHeight = Number.isFinite(lineHeight)
        ? Math.min(lineHeight, caretRect.height || lineHeight)
        : caretRect.height
      const caretTop = caretRect.top + (caretRect.height - caretHeight) / 2
      const chars =
        spec.chars === null
          ? []
          : Array.from({ length: spec.chars.length + 1 }, (_, length) =>
              round(at(length).left),
            )
      if (spec.chars !== null && textarea.value.length > 0) {
        const range = document.createRange()
        range.selectNodeContents(node)
        const line = range.getBoundingClientRect()
        marks.text = rectOf(
          new DOMRect(line.left, caretTop, line.width, caretHeight),
        )
      }
      mirror.remove()
      document.getElementById("film-caret")?.remove()
      if (spec.caret) {
        const caret = document.createElement("div")
        caret.id = "film-caret"
        caret.style.position = "fixed"
        caret.style.left = `${caretRect.left}px`
        caret.style.top = `${caretTop}px`
        caret.style.width = "1.5px"
        caret.style.height = `${caretHeight}px`
        caret.style.background = caretColor
        caret.style.borderRadius = "0.75px"
        caret.style.zIndex = "2147483647"
        caret.style.pointerEvents = "none"
        document.body.append(caret)
        marks.caret = rectOf(caret.getBoundingClientRect())
      }
      document.getElementById("film-capture-style")?.remove()
      const sheet = document.createElement("style")
      sheet.id = "film-capture-style"
      sheet.textContent = [
        "textarea[data-outer-prompt-input] { caret-color: transparent !important; }",
        spec.placeholder
          ? ""
          : "textarea[data-outer-prompt-input]::placeholder { color: transparent !important; }",
      ].join("\n")
      document.head.append(sheet)
      const panelLeft = (() => {
        let panel = document.elementFromPoint(1200, 450)
        while (
          panel?.parentElement !== null &&
          panel?.parentElement !== undefined &&
          panel.parentElement.getBoundingClientRect().left >= 960
        )
          panel = panel.parentElement
        if (panel === null || panel.getBoundingClientRect().left < 960)
          return Number.POSITIVE_INFINITY
        marks.panel = rectOf(panel.getBoundingClientRect())
        return panel.getBoundingClientRect().left
      })()
      const deepest = (text: string, inPanel: boolean) => {
        const candidates = Array.from(
          document.querySelectorAll<HTMLElement>("body *"),
        ).filter((element) => {
          if ((element.textContent ?? "").trim() !== text) return false
          const rect = element.getBoundingClientRect()
          if (rect.width === 0 || rect.height === 0) return false
          return inPanel ? rect.left >= panelLeft : rect.right <= panelLeft
        })
        return candidates.find(
          (element) =>
            !candidates.some(
              (other) => other !== element && element.contains(other),
            ),
        )
      }
      const bubble = (element: HTMLElement) => {
        let current: HTMLElement | null = element
        while (current !== null) {
          if (
            painted(current) &&
            Number.parseFloat(getComputedStyle(current).borderTopLeftRadius) > 0
          )
            return current
          current = current.parentElement
        }
        return element
      }
      if (spec.latest !== null) {
        const found = deepest(spec.latest, false)
        if (found !== undefined)
          marks.latest = rectOf(bubble(found).getBoundingClientRect())
      }
      if (spec.chip !== null) {
        const found = deepest(spec.chip, false)
        if (found !== undefined)
          marks.task = rectOf(
            (found.parentElement ?? found).getBoundingClientRect(),
          )
      }
      const rowRects = spec.rows.flatMap((title) => {
        const found = deepest(title, true)
        if (found === undefined) return []
        let row: HTMLElement = found
        while (
          row.parentElement !== null &&
          row.parentElement.getBoundingClientRect().height < 90
        )
          row = row.parentElement
        return [row.getBoundingClientRect()]
      })
      if (rowRects.length > 0) {
        const left = Math.min(...rowRects.map((rect) => rect.left))
        const top = Math.min(...rowRects.map((rect) => rect.top))
        const right = Math.max(...rowRects.map((rect) => rect.right))
        const bottom = Math.max(...rowRects.map((rect) => rect.bottom))
        marks.rows = rectOf(new DOMRect(left, top, right - left, bottom - top))
      }
      textarea.focus({ preventScroll: true })
      textarea.setSelectionRange(textarea.value.length, textarea.value.length)
      return { marks, chars }
    }, input),
  )

const clear = (app: App) =>
  attempt("clear capture", () =>
    app.page.evaluate(() => {
      document.getElementById("film-caret")?.remove()
      document.getElementById("film-capture-style")?.remove()
    }),
  )

export interface Capture {
  readonly app: App
  readonly folder: string
  readonly shot: Shot
}

export const capture = (input: Capture) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { app, shot } = input
    yield* settle(app)
    const measured: Measured = yield* measure(app, {
      caret: shot.caret,
      placeholder: shot.placeholder,
      latest: shot.latest ?? null,
      chars: shot.chars ?? null,
      rows: shot.rows ?? [],
      chip: shot.chip ?? null,
    })
    yield* Console.log(`film stage: key ${shot.id}`)
    yield* settle(app)
    const data = yield* attempt("screenshot", () =>
      app.cdp.send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        captureBeyondViewport: false,
        optimizeForSpeed: false,
      }),
    )
    const bytes = yield* Result.match(Base64.decode(data.data), {
      onFailure: (failure) =>
        Effect.fail(
          new AppFailed({ step: "screenshot", message: failure.message }),
        ),
      onSuccess: Effect.succeed,
    })
    const image = `${shot.id}.png`
    yield* fs
      .writeFile(path.join(input.folder, image), bytes)
      .pipe(
        Effect.mapError(
          (cause) =>
            new AppFailed({ step: "write key", message: cause.message }),
        ),
      )
    yield* clear(app)
    const key: Key = {
      id: shot.id,
      image,
      marks:
        measured.marks.latest === undefined && measured.marks.rows !== undefined
          ? { ...measured.marks, latest: measured.marks.rows }
          : measured.marks,
      ...(shot.chars === undefined ? {} : { chars: measured.chars }),
    }
    return key
  })

export const scaleUp = (app: App) =>
  attempt("scale", () =>
    app.cdp.send("Emulation.setDeviceMetricsOverride", {
      ...VIEWPORT,
      deviceScaleFactor: SCALE,
      mobile: false,
    }),
  )
