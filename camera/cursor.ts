import { Effect } from "effect"
import { attempt, type App, type Point } from "@camera/app"
import type { Rect } from "@camera/still"

const ARROW =
  '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="18" viewBox="0 0 12.6 19"><path d="M0.6 0.6 L0.6 15.7 L4.3 12.3 L6.7 17.9 Q7 18.6 7.7 18.3 L9.4 17.5 Q10.1 17.2 9.8 16.5 L7.4 11.2 L12.2 11.2 Z" fill="#000" stroke="#fff" stroke-width="1.05" stroke-linejoin="round"/></svg>'

export const showCursor = (app: App, at: Point) =>
  attempt("show cursor", () =>
    app.page.evaluate(
      ({ svg, point }) => {
        const existing = document.getElementById("dolly-cursor")
        const cursor = existing ?? document.createElement("div")
        if (existing === null) {
          cursor.id = "dolly-cursor"
          cursor.innerHTML = svg
          cursor.style.position = "fixed"
          cursor.style.left = "0"
          cursor.style.top = "0"
          cursor.style.width = "12px"
          cursor.style.height = "18px"
          cursor.style.zIndex = "2147483647"
          cursor.style.pointerEvents = "none"
          cursor.style.transformOrigin = "0.6px 0.6px"
          cursor.style.filter = "drop-shadow(0 1px 1.2px rgba(0, 0, 0, 0.45))"
          cursor.style.willChange = "transform"
          document.documentElement.append(cursor)
        }
        cursor.dataset.x = String(point.x)
        cursor.dataset.y = String(point.y)
        cursor.style.transform = `translate(${point.x - 0.6}px, ${point.y - 0.6}px)`
        cursor.style.display = "block"
      },
      { svg: ARROW, point: at },
    ),
  ).pipe(
    Effect.andThen(attempt("mouse", () => app.page.mouse.move(at.x, at.y))),
  )

export const glide = (app: App, to: Point, milliseconds?: number) =>
  attempt("move cursor", () =>
    app.page.evaluate(
      ({ target, duration }) =>
        new Promise<void>((resolve) => {
          const cursor = document.getElementById("dolly-cursor")
          if (cursor === null) {
            resolve()
            return
          }
          const from = {
            x: Number(cursor.dataset.x ?? target.x),
            y: Number(cursor.dataset.y ?? target.y),
          }
          const dx = target.x - from.x
          const dy = target.y - from.y
          const distance = Math.hypot(dx, dy)
          const length =
            duration ?? Math.min(900, Math.max(380, 300 + distance * 0.45))
          const bend = Math.min(60, distance * 0.12)
          const normal =
            distance === 0
              ? { x: 0, y: 0 }
              : { x: -dy / distance, y: dx / distance }
          const control = {
            x: from.x + dx * 0.5 + normal.x * bend,
            y: from.y + dy * 0.5 + normal.y * bend,
          }
          const ease = (t: number) =>
            t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
          const started = performance.now()
          const step = (now: number) => {
            const t = Math.min(1, (now - started) / length)
            const e = ease(t)
            const x =
              (1 - e) * (1 - e) * from.x +
              2 * (1 - e) * e * control.x +
              e * e * target.x
            const y =
              (1 - e) * (1 - e) * from.y +
              2 * (1 - e) * e * control.y +
              e * e * target.y
            cursor.style.transform = `translate(${x - 0.6}px, ${y - 0.6}px)`
            if (t < 1) requestAnimationFrame(step)
            else {
              cursor.dataset.x = String(target.x)
              cursor.dataset.y = String(target.y)
              resolve()
            }
          }
          requestAnimationFrame(step)
        }),
      { target: to, duration: milliseconds ?? null },
    ),
  ).pipe(
    Effect.andThen(attempt("mouse", () => app.page.mouse.move(to.x, to.y))),
  )

const press = (app: App, pressed: boolean) =>
  attempt("press cursor", () =>
    app.page.evaluate((down) => {
      const cursor = document.getElementById("dolly-cursor")
      if (cursor === null) return
      const base = cursor.style.transform.replace(/ scale\([^)]*\)/u, "")
      cursor.style.transform = down ? `${base} scale(0.86)` : base
    }, pressed),
  )

const DRAG_STEP = 16

const ease = (t: number) =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2

const place = (app: App, point: Point) =>
  attempt("move cursor", () =>
    app.page.evaluate((at) => {
      const cursor = document.getElementById("dolly-cursor")
      if (cursor === null) return
      cursor.dataset.x = String(at.x)
      cursor.dataset.y = String(at.y)
      cursor.style.transform = `translate(${at.x - 0.6}px, ${at.y - 0.6}px) scale(0.86)`
    }, point),
  )

export const dragBetween = (
  app: App,
  from: Point,
  to: Point,
  milliseconds: number,
) =>
  Effect.gen(function* () {
    yield* glide(app, from)
    yield* press(app, true)
    yield* attempt("mouse down", () => app.page.mouse.down())
    const steps = Math.max(2, Math.round(milliseconds / DRAG_STEP))
    for (let step = 1; step <= steps; step += 1) {
      const progress = ease(step / steps)
      const point = {
        x: Math.round(from.x + (to.x - from.x) * progress),
        y: Math.round(from.y + (to.y - from.y) * progress),
      }
      yield* place(app, point)
      yield* attempt("mouse", () => app.page.mouse.move(point.x, point.y))
      yield* Effect.sleep(`${DRAG_STEP} millis`)
    }
    yield* attempt("mouse up", () => app.page.mouse.up())
    yield* press(app, false)
  })

export const pressHere = (app: App) =>
  Effect.gen(function* () {
    yield* press(app, true)
    yield* Effect.sleep("90 millis")
    yield* press(app, false)
  })

export const clickHere = (app: App) =>
  Effect.gen(function* () {
    yield* press(app, true)
    yield* attempt("mouse down", () => app.page.mouse.down())
    yield* Effect.sleep("90 millis")
    yield* attempt("mouse up", () => app.page.mouse.up())
    yield* press(app, false)
  })

export interface Aim {
  readonly fx?: number
  readonly fy?: number
  readonly dx?: number
  readonly dy?: number
}

export const aimAt = (rect: Rect, aim: Aim = {}): Point => ({
  x: Math.round(rect.x + rect.width * (aim.fx ?? 0.5) + (aim.dx ?? 0)),
  y: Math.round(rect.y + rect.height * (aim.fy ?? 0.5) + (aim.dy ?? 0)),
})
