import { Effect } from "effect"
import { useEffect, useRef, useState } from "react"
import { filmOf, takesUrl } from "@/film/project"
import { PROJECTS, projectOf } from "@/film/projects"
import { loadMaterial, MaterialUnreadable } from "@/film/material"
import { loadTake } from "@/film/take"
import { loadTitleFonts } from "@/stage/titles"
import { Workspace } from "@/studio/Areas"
import {
  DEFAULT_LAYOUTS,
  findArea,
  loadLayouts,
  saveLayouts,
  WORKSPACES,
  type Layout,
} from "@/studio/layout"
import { EngineContext, useEngine } from "@/studio/context"
import { Engine } from "@/studio/engine"

const asked = (name: string) =>
  new URLSearchParams(window.location.search).get(name)

const askedProject = () => projectOf(asked("project"))

const askedFilm = () => {
  const project = askedProject()
  return project === undefined ? undefined : filmOf(project, asked("film"))
}

const open = (project: string, film: string | undefined) => {
  const query = new URLSearchParams(window.location.search)
  query.set("project", project)
  if (film === undefined) query.delete("film")
  else query.set("film", film)
  query.delete("take")
  query.set("t", "0")
  window.location.search = `?${query.toString()}`
}

const Shell = () => {
  const engine = useEngine()
  const [page, setPage] = useState(() =>
    Number(new URLSearchParams(window.location.search).get("page") ?? "0"),
  )
  const [layouts, setLayouts] = useState(loadLayouts)
  const [maximized, setMaximized] = useState<string | undefined>(undefined)
  const hovered = useRef<string | undefined>(undefined)
  const name = WORKSPACES[page] ?? "Stage"
  const layout: Layout = layouts[name] ?? DEFAULT_LAYOUTS[name]
  const shown = useRef({ layout, maximized })
  useEffect(() => {
    shown.current = { layout, maximized }
  })
  const choose = (index: number) => {
    setPage(index)
    setMaximized(undefined)
  }
  useEffect(() => {
    const timer = window.setTimeout(() => saveLayouts(layouts), 250)
    return () => window.clearTimeout(timer)
  }, [layouts])
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      ) {
        return
      }
      if (event.code === "Space" && event.ctrlKey) {
        event.preventDefault()
        const current = shown.current
        const target = hovered.current
        if (current.maximized !== undefined) {
          setMaximized(undefined)
        } else if (
          target !== undefined &&
          current.layout.kind === "split" &&
          findArea(current.layout, target) !== undefined
        ) {
          setMaximized(target)
        }
      } else if (event.code === "Space") {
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
        if (index < WORKSPACES.length) {
          setPage(index)
          setMaximized(undefined)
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
  return (
    <div className="studio">
      <header className="studio-header">
        <span className="studio-brand">Dolly</span>
        <nav className="segmented" aria-label="Workspaces">
          {WORKSPACES.map((entry, index) => (
            <button
              key={entry}
              type="button"
              title={`${entry} · ${index + 1}`}
              data-active={index === page}
              onClick={() => choose(index)}
            >
              {entry}
            </button>
          ))}
        </nav>
        <span className="studio-credit">
          {engine.film.title}, behind the scenes · {engine.film.output.width} ×{" "}
          {engine.film.output.height}, {engine.film.fps} fps
        </span>
        <select
          className="picker"
          aria-label="Project"
          value={engine.project.id}
          onChange={(event) => open(event.currentTarget.value, undefined)}
        >
          {PROJECTS.map((project) => (
            <option key={project.id} value={project.id}>
              {project.app}
            </option>
          ))}
        </select>
        <select
          className="picker"
          aria-label="Film"
          value={engine.entry.id}
          onChange={(event) =>
            open(engine.project.id, event.currentTarget.value)
          }
        >
          {engine.project.films.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      </header>
      <main className="studio-body">
        <Workspace
          key={name}
          name={name}
          layout={layout}
          maximized={maximized}
          onChange={(next) =>
            setLayouts((current) => ({ ...current, [name]: next }))
          }
          onMaximize={setMaximized}
          onHover={(id) => {
            hovered.current = id
          }}
          onReset={() => {
            setMaximized(undefined)
            setLayouts((current) =>
              Object.fromEntries(
                Object.entries(current).filter(([key]) => key !== name),
              ),
            )
          }}
        />
      </main>
    </div>
  )
}

export const Studio = () => {
  const [engine, setEngine] = useState<Engine | undefined>(undefined)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  useEffect(() => {
    let made: Engine | undefined
    let cancelled = false
    const project = askedProject()
    const entry = askedFilm()
    if (project === undefined || entry === undefined) {
      setProblem("No project has a film yet: add one under projects/.")
      return undefined
    }
    void Effect.runPromise(
      Effect.all([
        loadTake(takesUrl(project), asked("take") ?? entry.take),
        loadMaterial(project.id, entry.id),
        Effect.promise(loadTitleFonts),
      ]).pipe(
        Effect.match({
          onFailure: (error) =>
            setProblem(
              error instanceof MaterialUnreadable
                ? error.message
                : `${String(error)}. Shoot it with bun run shoot ${project.id}.`,
            ),
          onSuccess: ([take, material]) => {
            if (!cancelled) {
              made = new Engine(project, take, entry, material)
              made.seek(Number(asked("t") ?? "0"))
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
    return (
      <div className="loading">
        {problem ?? "Loading the take"}
        {problem === undefined ? null : (
          <nav className="studio-projects">
            {PROJECTS.map((project) => (
              <a key={project.id} href={`?project=${project.id}`}>
                {project.app}
              </a>
            ))}
          </nav>
        )}
      </div>
    )
  }
  return (
    <EngineContext value={engine}>
      <Shell />
    </EngineContext>
  )
}
