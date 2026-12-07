import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react"
import {
  closeArea,
  EDITOR_IDS,
  findArea,
  freshId,
  joinAreas,
  neighbour,
  setEditor,
  setRatio,
  splitArea,
  type AreaLeaf,
  type AreaSplit,
  type Direction,
  type Layout,
  type Side,
} from "@/studio/layout"
import { EngineContext } from "@/studio/context"
import { EDITORS } from "@/studio/editors"
import { SlotContext } from "@/studio/Viewport"

const DIVIDER = 10
const MIN_WIDTH = 160
const MIN_HEIGHT = 120
const DEAD_ZONE = 12

type Corner = "tl" | "tr" | "bl" | "br"

const CORNERS: ReadonlyArray<Corner> = ["tl", "tr", "bl", "br"]

const ARROWS: Readonly<Record<Side, string>> = {
  left: "←",
  right: "→",
  top: "↑",
  bottom: "↓",
}

interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

type Intent =
  | { readonly kind: "none" }
  | { readonly kind: "refused" }
  | {
      readonly kind: "split"
      readonly area: string
      readonly direction: Direction
      readonly ratio: number
      readonly fresh: "first" | "second"
      readonly box: Box
      readonly at: number
    }
  | {
      readonly kind: "join"
      readonly keep: string
      readonly remove: string
      readonly side: Side
      readonly box: Box
    }

interface Drag {
  readonly area: string
  readonly corner: Corner
  readonly x: number
  readonly y: number
  readonly intent: Intent
}

interface Actions {
  readonly name: string
  readonly layout: Layout
  readonly maximized: string | undefined
  readonly change: (layout: Layout) => void
  readonly maximize: (id: string | undefined) => void
  readonly hover: (id: string) => void
  readonly reset: () => void
  readonly split: (id: string, direction: Direction) => void
  readonly close: (id: string) => void
  readonly startCorner: (
    event: ReactPointerEvent<HTMLDivElement>,
    area: string,
    corner: Corner,
  ) => void
}

const ActionsContext = createContext<Actions | undefined>(undefined)

const useActions = () => {
  const actions = useContext(ActionsContext)
  if (actions === undefined) {
    throw new Error("An area sits outside a workspace")
  }
  return actions
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high)

const editorOf = (value: string) => EDITOR_IDS.find((id) => id === value)

const MoreIcon = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
    <circle cx="3" cy="7" r="1.3" fill="currentColor" />
    <circle cx="7" cy="7" r="1.3" fill="currentColor" />
    <circle cx="11" cy="7" r="1.3" fill="currentColor" />
  </svg>
)

const AreaMenu = ({ area }: { readonly area: AreaLeaf }) => {
  const actions = useActions()
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<
    { readonly top: number; readonly right: number } | undefined
  >(undefined)
  const open = at !== undefined
  useEffect(() => {
    if (!open) {
      return undefined
    }
    const away = (event: PointerEvent) => {
      const target = event.target
      if (
        target instanceof Node &&
        (menu.current?.contains(target) === true ||
          button.current?.contains(target) === true)
      ) {
        return
      }
      setAt(undefined)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAt(undefined)
      }
    }
    window.addEventListener("pointerdown", away)
    window.addEventListener("keydown", escape)
    return () => {
      window.removeEventListener("pointerdown", away)
      window.removeEventListener("keydown", escape)
    }
  }, [open])
  const maximized = actions.maximized === area.id
  const only = actions.layout.kind === "area"
  const choose = (act: () => void) => () => {
    setAt(undefined)
    act()
  }
  return (
    <>
      <button
        ref={button}
        type="button"
        className="area-menu-button"
        aria-label="Area"
        aria-expanded={open}
        data-open={open}
        onClick={() => {
          const bounds = button.current?.getBoundingClientRect()
          setAt(
            open || bounds === undefined
              ? undefined
              : {
                  top: bounds.bottom + 6,
                  right: window.innerWidth - bounds.right,
                },
          )
        }}
      >
        <MoreIcon />
      </button>
      {at === undefined ? null : (
        <div
          ref={menu}
          className="area-menu"
          role="menu"
          style={{ top: at.top, right: at.right }}
        >
          <button
            type="button"
            role="menuitem"
            disabled={maximized}
            onClick={choose(() => actions.split(area.id, "row"))}
          >
            Split left and right
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={maximized}
            onClick={choose(() => actions.split(area.id, "column"))}
          >
            Split top and bottom
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={only && !maximized}
            onClick={choose(() =>
              actions.maximize(maximized ? undefined : area.id),
            )}
          >
            {maximized ? "Back to the layout" : "Maximize"}
            <kbd>Ctrl Space</kbd>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={only || maximized}
            onClick={choose(() => actions.close(area.id))}
          >
            Close area
          </button>
          <hr />
          <button type="button" role="menuitem" onClick={choose(actions.reset)}>
            Reset the {actions.name} layout
          </button>
        </div>
      )}
    </>
  )
}

const AreaView = ({ area }: { readonly area: AreaLeaf }) => {
  const actions = useActions()
  const editor = EDITORS[area.editor]
  const { Body, Caption, Tools } = editor
  const maximized = actions.maximized === area.id
  return (
    <section
      className="panel area"
      data-area={area.id}
      data-editor={area.editor}
      data-flush={editor.flush}
      onPointerEnter={() => actions.hover(area.id)}
    >
      <header className="area-header">
        <select
          className="area-editor"
          aria-label="Editor"
          value={area.editor}
          onChange={(event) =>
            actions.change(
              setEditor(
                actions.layout,
                area.id,
                editorOf(event.currentTarget.value) ?? area.editor,
              ),
            )
          }
        >
          {EDITOR_IDS.map((id) => (
            <option key={id} value={id}>
              {EDITORS[id].name}
            </option>
          ))}
        </select>
        {Caption === undefined ? null : (
          <span className="area-caption">
            <Caption />
          </span>
        )}
        <span className="area-fill" />
        {Tools === undefined ? null : <Tools />}
        {maximized ? (
          <button
            type="button"
            className="area-back"
            onClick={() => actions.maximize(undefined)}
          >
            Back to the layout
          </button>
        ) : null}
        <AreaMenu area={area} />
      </header>
      <div className="area-body">
        <SlotContext value={area.id}>
          <Body />
        </SlotContext>
      </div>
      {actions.maximized === undefined
        ? CORNERS.map((corner) => (
            <div
              key={corner}
              className="area-corner"
              data-corner={corner}
              title="Drag inward to split, outward to join"
              onPointerDown={(event) =>
                actions.startCorner(event, area.id, corner)
              }
            />
          ))
        : null}
    </section>
  )
}

const SplitView = ({ split }: { readonly split: AreaSplit }) => {
  const actions = useActions()
  const container = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const row = split.direction === "row"
  const follow = (event: ReactPointerEvent<HTMLDivElement>) => {
    const bounds = container.current?.getBoundingClientRect()
    if (!dragging || bounds === undefined) {
      return
    }
    const length = (row ? bounds.width : bounds.height) - DIVIDER
    const along =
      (row ? event.clientX - bounds.left : event.clientY - bounds.top) -
      DIVIDER / 2
    const least = Math.min(0.45, (row ? MIN_WIDTH : MIN_HEIGHT) / length)
    actions.change(
      setRatio(
        actions.layout,
        split.id,
        clamp(along / length, least, 1 - least),
      ),
    )
  }
  return (
    <div className="split" data-direction={split.direction} ref={container}>
      <div className="split-part" style={{ flex: `${split.ratio} 1 0px` }}>
        <LayoutView layout={split.first} />
      </div>
      <div
        className="divider"
        role="separator"
        aria-orientation={row ? "vertical" : "horizontal"}
        data-direction={split.direction}
        data-dragging={dragging}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          setDragging(true)
        }}
        onPointerMove={follow}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
      />
      <div className="split-part" style={{ flex: `${1 - split.ratio} 1 0px` }}>
        <LayoutView layout={split.second} />
      </div>
    </div>
  )
}

const LayoutView = ({ layout }: { readonly layout: Layout }) =>
  layout.kind === "area" ? (
    <AreaView area={layout} />
  ) : (
    <SplitView split={layout} />
  )

const Preview = ({ intent }: { readonly intent: Intent }) => {
  if (intent.kind === "join") {
    return (
      <div className="area-preview-join" style={intent.box}>
        <span>{ARROWS[intent.side]}</span>
      </div>
    )
  }
  if (intent.kind !== "split") {
    return null
  }
  const { box, at } = intent
  const row = intent.direction === "row"
  const end = row ? box.left + box.width : box.top + box.height
  const start = row ? box.left : box.top
  const from = intent.fresh === "first" ? start : at
  const to = intent.fresh === "first" ? at : end
  const fresh = row
    ? { left: from, top: box.top, width: to - from, height: box.height }
    : { left: box.left, top: from, width: box.width, height: to - from }
  const line = row
    ? { left: at - 1, top: box.top + 10, width: 2, height: box.height - 20 }
    : { left: box.left + 10, top: at - 1, width: box.width - 20, height: 2 }
  return (
    <>
      <div className="area-preview-fresh" style={fresh} />
      <div className="area-preview-line" style={line} />
    </>
  )
}

export interface WorkspaceProps {
  readonly name: string
  readonly layout: Layout
  readonly maximized: string | undefined
  readonly onChange: (layout: Layout) => void
  readonly onMaximize: (id: string | undefined) => void
  readonly onHover: (id: string) => void
  readonly onReset: () => void
}

export const Workspace = (props: WorkspaceProps) => {
  const engine = useContext(EngineContext)
  const root = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<Drag | undefined>(undefined)
  const latest = useRef({ props, drag })
  useEffect(() => {
    latest.current = { props, drag }
  })

  const boxOf = (id: string): Box | undefined => {
    const origin = root.current?.getBoundingClientRect()
    const element = root.current?.querySelector(`[data-area="${id}"]`)
    if (origin === undefined || element === null || element === undefined) {
      return undefined
    }
    const bounds = element.getBoundingClientRect()
    return {
      left: bounds.left - origin.left,
      top: bounds.top - origin.top,
      width: bounds.width,
      height: bounds.height,
    }
  }

  const intentAt = (x: number, y: number, start: Drag): Intent => {
    const origin = root.current?.getBoundingClientRect()
    const box = boxOf(start.area)
    if (origin === undefined || box === undefined) {
      return { kind: "none" }
    }
    const dx = x - start.x
    const dy = y - start.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < DEAD_ZONE) {
      return { kind: "none" }
    }
    const px = x - origin.left
    const py = y - origin.top
    const across = Math.abs(dx) >= Math.abs(dy)
    const inside =
      px > box.left &&
      px < box.left + box.width &&
      py > box.top &&
      py < box.top + box.height
    if (inside) {
      const direction: Direction = across ? "row" : "column"
      const offset = across ? px - box.left : py - box.top
      const length = (across ? box.width : box.height) - DIVIDER
      const least = Math.min(0.45, (across ? MIN_WIDTH : MIN_HEIGHT) / length)
      const ratio = clamp((offset - DIVIDER / 2) / length, least, 1 - least)
      const fresh = across
        ? start.corner === "tl" || start.corner === "bl"
          ? "first"
          : "second"
        : start.corner === "tl" || start.corner === "tr"
          ? "first"
          : "second"
      return {
        kind: "split",
        area: start.area,
        direction,
        ratio,
        fresh,
        box,
        at: (across ? box.left : box.top) + DIVIDER / 2 + ratio * length,
      }
    }
    const side: Side = across
      ? dx > 0
        ? "right"
        : "left"
      : dy > 0
        ? "bottom"
        : "top"
    const other = neighbour(latest.current.props.layout, start.area, side)
    const otherBox = other === undefined ? undefined : boxOf(other.id)
    if (
      other === undefined ||
      otherBox === undefined ||
      px < otherBox.left ||
      px > otherBox.left + otherBox.width ||
      py < otherBox.top ||
      py > otherBox.top + otherBox.height
    ) {
      return { kind: "refused" }
    }
    return {
      kind: "join",
      keep: start.area,
      remove: other.id,
      side,
      box: otherBox,
    }
  }

  const splitInto = (
    layout: Layout,
    id: string,
    direction: Direction,
    ratio: number,
    fresh: "first" | "second",
  ) => {
    const made = freshId(layout, "area")
    engine?.copyOrbit(`${id}:scene`, `${made}:scene`)
    return splitArea(layout, id, direction, ratio, fresh, made)
  }

  const dragging = drag !== undefined
  useEffect(() => {
    if (!dragging) {
      return undefined
    }
    const move = (event: PointerEvent) =>
      setDrag((current) =>
        current === undefined
          ? current
          : {
              ...current,
              intent: intentAt(event.clientX, event.clientY, current),
            },
      )
    const up = () => {
      const intent = latest.current.drag?.intent
      const { layout, onChange } = latest.current.props
      if (intent?.kind === "split") {
        onChange(
          splitInto(
            layout,
            intent.area,
            intent.direction,
            intent.ratio,
            intent.fresh,
          ),
        )
      } else if (intent?.kind === "join") {
        onChange(joinAreas(layout, intent.keep, intent.remove))
      }
      setDrag(undefined)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", up)
    return () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", up)
    }
  }, [dragging])

  const actions: Actions = {
    name: props.name,
    layout: props.layout,
    maximized: props.maximized,
    change: props.onChange,
    maximize: props.onMaximize,
    hover: props.onHover,
    reset: props.onReset,
    split: (id, direction) =>
      props.onChange(splitInto(props.layout, id, direction, 0.5, "second")),
    close: (id) => props.onChange(closeArea(props.layout, id)),
    startCorner: (event, area, corner) => {
      event.preventDefault()
      event.stopPropagation()
      setDrag({
        area,
        corner,
        x: event.clientX,
        y: event.clientY,
        intent: { kind: "none" },
      })
    },
  }
  const shown =
    props.maximized === undefined
      ? undefined
      : findArea(props.layout, props.maximized)
  return (
    <ActionsContext value={actions}>
      <div className="workspace" ref={root}>
        {shown === undefined ? (
          <LayoutView layout={props.layout} />
        ) : (
          <AreaView area={shown} />
        )}
        {drag === undefined ? null : (
          <>
            <div className="area-drag-cover" data-intent={drag.intent.kind} />
            <Preview intent={drag.intent} />
          </>
        )}
      </div>
    </ActionsContext>
  )
}
