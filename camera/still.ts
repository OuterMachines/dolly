import { Console, Effect, FileSystem, Path, Result } from "effect"
import * as Base64 from "effect/encoding/Base64"
import type { Locator } from "playwright"
import {
  AppFailed,
  attempt,
  settle,
  type App,
  type AppWindow,
} from "@camera/app"

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface Key {
  readonly id: string
  readonly image: string
  readonly marks: Readonly<Record<string, Rect>>
  readonly chars?: ReadonlyArray<number>
}

export interface Field {
  readonly locator: Locator
  readonly caret?: boolean
  readonly placeholder?: boolean
  readonly chars?: boolean
}

export interface Still {
  readonly id: string
  readonly marks?: Readonly<Record<string, Locator>>
  readonly field?: Field
}

interface Measured {
  readonly marks: Readonly<Record<string, Rect>>
  readonly chars: ReadonlyArray<number>
}

const failed = (step: string) => (cause: { readonly message: string }) =>
  new AppFailed({ step, message: cause.message })

const round = (value: number) => Math.round(value * 100) / 100

export const rectOf = (locator: Locator, step: string, timeout = 30000) =>
  attempt(step, async () => {
    await locator.waitFor({ state: "visible", timeout })
    return locator.boundingBox()
  }).pipe(
    Effect.flatMap((box) =>
      box === null
        ? Effect.fail(
            new AppFailed({
              step,
              message: "The element has no box on screen.",
            }),
          )
        : Effect.succeed({
            x: round(box.x),
            y: round(box.y),
            width: round(box.width),
            height: round(box.height),
          }),
    ),
  )

const measureField = (field: Field) =>
  attempt("measure the field", () =>
    field.locator.evaluate(
      (element, spec) => {
        const round = (value: number) => Math.round(value * 100) / 100
        const rectOf = (rect: DOMRect): Rect => ({
          x: round(rect.x),
          y: round(rect.y),
          width: round(rect.width),
          height: round(rect.height),
        })
        if (!(element instanceof HTMLElement))
          throw new Error("The field is not an HTML element.")
        const marks: Record<string, Rect> = {}
        const style = getComputedStyle(element)
        const multiline = element instanceof HTMLTextAreaElement
        const control = multiline || element instanceof HTMLInputElement
        const value = control ? element.value : (element.textContent ?? "")
        const area = element.getBoundingClientRect()
        const mirror = document.createElement("div")
        const node = document.createTextNode(value)
        if (control) {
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
          mirror.style.left = `${area.left - element.scrollLeft}px`
          mirror.style.top = `${area.top - element.scrollTop}px`
          mirror.style.width = `${area.width + element.scrollLeft}px`
          mirror.style.borderStyle = "solid"
          mirror.style.borderColor = "transparent"
          mirror.style.visibility = "hidden"
          mirror.style.pointerEvents = "none"
          if (multiline) {
            mirror.style.whiteSpace = "pre-wrap"
            mirror.style.overflowWrap = "break-word"
          } else {
            mirror.style.whiteSpace = "pre"
            mirror.style.display = "flex"
            mirror.style.alignItems = "center"
            mirror.style.height = `${area.height}px`
          }
          mirror.append(node, document.createTextNode("​"))
          document.body.append(mirror)
        }
        const texts: Array<Text> = []
        if (!control) {
          const walker = document.createTreeWalker(
            element,
            NodeFilter.SHOW_TEXT,
          )
          for (let text = walker.nextNode(); text !== null; ) {
            if (text instanceof Text) texts.push(text)
            text = walker.nextNode()
          }
        }
        const point = (offset: number): readonly [Node, number] => {
          if (control)
            return offset < node.length
              ? [node, offset]
              : [mirror.lastChild ?? node, 0]
          let left = offset
          for (const text of texts) {
            if (left <= text.length) return [text, left]
            left -= text.length
          }
          const last = texts.at(-1)
          return last === undefined ? [element, 0] : [last, last.length]
        }
        const at = (offset: number) => {
          const range = document.createRange()
          const [container, index] = point(offset)
          range.setStart(container, index)
          range.collapse(true)
          return range.getClientRects()[0] ?? range.getBoundingClientRect()
        }
        const caretRect = at(value.length)
        const lineHeight = Number.parseFloat(style.lineHeight)
        const caretHeight = Number.isFinite(lineHeight)
          ? Math.min(lineHeight, caretRect.height || lineHeight)
          : caretRect.height || Number.parseFloat(style.fontSize) * 1.2
        const caretTop = caretRect.top + (caretRect.height - caretHeight) / 2
        const chars = spec.chars
          ? Array.from({ length: value.length + 1 }, (_, length) =>
              round(at(length).left),
            )
          : []
        if (spec.chars && value.length > 0) {
          const first = at(0)
          marks.text = rectOf(
            new DOMRect(
              first.left,
              caretTop,
              caretRect.left - first.left,
              caretHeight,
            ),
          )
        }
        mirror.remove()
        document.getElementById("dolly-caret")?.remove()
        if (spec.caret) {
          const caret = document.createElement("div")
          caret.id = "dolly-caret"
          caret.style.position = "fixed"
          caret.style.left = `${caretRect.left}px`
          caret.style.top = `${caretTop}px`
          caret.style.width = "1.5px"
          caret.style.height = `${caretHeight}px`
          caret.style.background =
            style.caretColor === "auto" ? style.color : style.caretColor
          caret.style.borderRadius = "0.75px"
          caret.style.zIndex = "2147483647"
          caret.style.pointerEvents = "none"
          document.body.append(caret)
          marks.caret = rectOf(caret.getBoundingClientRect())
        }
        element.setAttribute("data-dolly-field", "")
        document.getElementById("dolly-field-style")?.remove()
        const sheet = document.createElement("style")
        sheet.id = "dolly-field-style"
        sheet.textContent = [
          "[data-dolly-field] { caret-color: transparent !important; }",
          spec.placeholder
            ? ""
            : "[data-dolly-field]::placeholder { color: transparent !important; }",
        ].join("\n")
        document.head.append(sheet)
        marks.field = rectOf(area)
        element.focus({ preventScroll: true })
        if (control)
          element.setSelectionRange(element.value.length, element.value.length)
        const measured: Measured = { marks, chars }
        return measured
      },
      {
        caret: field.caret ?? true,
        placeholder: field.placeholder ?? true,
        chars: field.chars ?? false,
      },
    ),
  )

const clear = (app: App) =>
  attempt("clear the still", () =>
    app.page.evaluate(() => {
      document.getElementById("dolly-caret")?.remove()
      document.getElementById("dolly-field-style")?.remove()
      for (const element of document.querySelectorAll("[data-dolly-field]"))
        element.removeAttribute("data-dolly-field")
    }),
  )

export const screenshot = (app: App, folder: string, id: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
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
    const image = `${id}.png`
    yield* fs
      .writeFile(path.join(folder, image), bytes)
      .pipe(Effect.mapError(failed("write the still")))
    return image
  })

export const still = (app: App, folder: string, spec: Still) =>
  Effect.gen(function* () {
    yield* settle(app)
    const field =
      spec.field === undefined
        ? { marks: {}, chars: [] }
        : yield* measureField(spec.field)
    const marks: Record<string, Rect> = { ...field.marks }
    for (const [name, locator] of Object.entries(spec.marks ?? {}))
      marks[name] = yield* rectOf(locator, `mark ${name}`)
    yield* Console.log(`dolly: still ${spec.id}`)
    yield* settle(app)
    const image = yield* screenshot(app, folder, spec.id)
    yield* clear(app)
    const key: Key = {
      id: spec.id,
      image,
      marks,
      ...(spec.field?.chars === true ? { chars: field.chars } : {}),
    }
    return key
  })

export const writeTake = (
  window: AppWindow,
  folder: string,
  scale: number,
  keys: ReadonlyArray<Key>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const take = {
      window: { width: window.width, height: window.height },
      scale,
      ...(window.trafficLights === undefined
        ? {}
        : { trafficLights: window.trafficLights }),
      keys,
    }
    yield* fs
      .writeFileString(
        path.join(folder, "take.json"),
        `${JSON.stringify(take, null, 2)}\n`,
      )
      .pipe(Effect.mapError(failed("write the take")))
    yield* Console.log(`dolly: ${keys.length} stills in ${folder}`)
  })
