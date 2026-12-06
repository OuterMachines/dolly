import { Effect } from "effect"
import { useEffect, useState, type ReactNode } from "react"
import { FILMS, filmEntry } from "@/film/films"
import { loadTake } from "@/film/take"
import { loadTitleFonts } from "@/stage/titles"
import { EngineContext, useEngine } from "@/studio/context"
import { DevelopPage } from "@/studio/DevelopPage"
import { Engine } from "@/studio/engine"
import { ScorePage } from "@/studio/ScorePage"
import { ShaderPage } from "@/studio/ShaderPage"
import { LensPage, StagePage } from "@/studio/StagePage"
import { TwinPage } from "@/studio/TwinPage"

interface Page {
  readonly title: string
  readonly view: () => ReactNode
}

const PAGES: ReadonlyArray<Page> = [
  { title: "The stage", view: () => <StagePage /> },
  { title: "Through the lens", view: () => <LensPage /> },
  { title: "The twin", view: () => <TwinPage /> },
  { title: "The window's shader", view: () => <ShaderPage /> },
  { title: "Develop", view: () => <DevelopPage /> },
  { title: "The score", view: () => <ScorePage /> },
]

const askedFilm = () =>
  filmEntry(new URLSearchParams(window.location.search).get("film") ?? "launch")

const switchFilm = (id: string) => {
  const query = new URLSearchParams(window.location.search)
  query.set("film", id)
  query.set("t", "0")
  window.location.search = `?${query.toString()}`
}

const Shell = () => {
  const engine = useEngine()
  const [page, setPage] = useState(() =>
    Number(new URLSearchParams(window.location.search).get("page") ?? "0"),
  )
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) {
        return
      }
      if (event.code === "Space") {
        event.preventDefault()
        engine.toggle()
      } else if (event.code === "ArrowLeft") {
        engine.step(event.shiftKey ? -24 : -1)
      } else if (event.code === "ArrowRight") {
        engine.step(event.shiftKey ? 24 : 1)
      } else if (event.code === "Home") {
        engine.seek(0)
      } else if (/^Digit[1-9]$/u.test(event.code)) {
        const index = Number(event.code.slice(5)) - 1
        if (index < PAGES.length) {
          setPage(index)
        }
      }
    }
    window.addEventListener("keydown", keys)
    return () => window.removeEventListener("keydown", keys)
  }, [engine])
  const resting = engine.playing ? undefined : engine.time.toFixed(3)
  useEffect(() => {
    if (resting === undefined) {
      return undefined
    }
    const query = new URLSearchParams(window.location.search)
    query.set("page", String(page))
    query.set("t", resting)
    window.history.replaceState(null, "", `?${query.toString()}`)
    return undefined
  }, [page, resting])
  const current = PAGES[page] ?? PAGES[0]
  return (
    <div className="studio">
      <header className="studio-header">
        <span className="studio-brand">Outer film</span>
        <span>
          {String(page + 1).padStart(2, "0")} /{" "}
          {String(PAGES.length).padStart(2, "0")} · {current?.title}
        </span>
        <nav className="studio-pages">
          {PAGES.map((entry, index) => (
            <button
              key={entry.title}
              type="button"
              data-active={index === page}
              onClick={() => setPage(index)}
            >
              {String(index + 1).padStart(2, "0")}
            </button>
          ))}
        </nav>
        <select
          className="studio-film"
          value={engine.film.id}
          onChange={(event) => switchFilm(event.currentTarget.value)}
        >
          {FILMS.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
        <span className="studio-credit">
          {engine.film.title}, behind the scenes · three.js,{" "}
          {engine.film.output.width} × {engine.film.output.height},{" "}
          {engine.film.fps} fps
        </span>
      </header>
      <main className="studio-body">{current?.view()}</main>
    </div>
  )
}

export const Studio = () => {
  const [engine, setEngine] = useState<Engine | undefined>(undefined)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  useEffect(() => {
    let made: Engine | undefined
    let cancelled = false
    void Effect.runPromise(
      Effect.all([
        loadTake(
          new URLSearchParams(window.location.search).get("take") ??
            askedFilm()?.take ??
            "launch",
        ),
        Effect.promise(loadTitleFonts),
      ]).pipe(
        Effect.match({
          onFailure: (error) => setProblem(String(error)),
          onSuccess: ([take]) => {
            const entry = askedFilm()
            if (!cancelled && entry !== undefined) {
              made = new Engine(take, entry)
              made.seek(
                Number(
                  new URLSearchParams(window.location.search).get("t") ?? "0",
                ),
              )
              setEngine(made)
            }
          },
        }),
      ),
    )
    return () => {
      cancelled = true
      made?.dispose()
    }
  }, [])
  if (engine === undefined) {
    return <div className="loading">{problem ?? "Loading the take"}</div>
  }
  return (
    <EngineContext value={engine}>
      <Shell />
    </EngineContext>
  )
}
