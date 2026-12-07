import { Option, Schema } from "effect"

export const EDITOR_IDS = [
  "scene",
  "lens",
  "camera",
  "timeline",
  "twin",
  "shader",
  "develop",
  "score",
] as const

export type EditorId = (typeof EDITOR_IDS)[number]

export type Direction = "row" | "column"

export interface AreaLeaf {
  readonly kind: "area"
  readonly id: string
  readonly editor: EditorId
}

export interface AreaSplit {
  readonly kind: "split"
  readonly id: string
  readonly direction: Direction
  readonly ratio: number
  readonly first: Layout
  readonly second: Layout
}

export type Layout = AreaLeaf | AreaSplit

export type Side = "left" | "right" | "top" | "bottom"

const LeafSchema = Schema.Struct({
  kind: Schema.Literal("area"),
  id: Schema.String,
  editor: Schema.Literals(EDITOR_IDS),
})

const SplitSchema: Schema.Codec<AreaSplit> = Schema.Struct({
  kind: Schema.Literal("split"),
  id: Schema.String,
  direction: Schema.Literals(["row", "column"]),
  ratio: Schema.Number,
  first: Schema.suspend((): Schema.Codec<Layout> => LayoutSchema),
  second: Schema.suspend((): Schema.Codec<Layout> => LayoutSchema),
})

const LayoutSchema: Schema.Codec<Layout> = Schema.Union([
  LeafSchema,
  SplitSchema,
])

const SavedLayouts = Schema.fromJsonString(
  Schema.Record(Schema.String, LayoutSchema),
)

export const WORKSPACES = [
  "Stage",
  "Lens",
  "Twin",
  "Shader",
  "Develop",
  "Score",
] as const

export type Workspace = (typeof WORKSPACES)[number]

const area = (id: string, editor: EditorId): Layout => ({
  kind: "area",
  id,
  editor,
})

const split = (
  id: string,
  direction: Direction,
  ratio: number,
  first: Layout,
  second: Layout,
): Layout => ({ kind: "split", id, direction, ratio, first, second })

const filming = (name: string, view: EditorId) =>
  split(
    `${name}-root`,
    "row",
    0.77,
    split(
      `${name}-left`,
      "column",
      0.7,
      area(`${name}-view`, view),
      area(`${name}-timeline`, "timeline"),
    ),
    area(`${name}-camera`, "camera"),
  )

export const DEFAULT_LAYOUTS: Readonly<Record<Workspace, Layout>> = {
  Stage: filming("stage", "scene"),
  Lens: filming("lens", "lens"),
  Twin: area("twin", "twin"),
  Shader: area("shader", "shader"),
  Develop: area("develop", "develop"),
  Score: area("score", "score"),
}

const STORAGE = "dolly.studio.layouts.v1"

export const loadLayouts = (): Readonly<Record<string, Layout>> =>
  Option.getOrElse(
    Schema.decodeUnknownOption(SavedLayouts)(
      window.localStorage.getItem(STORAGE) ?? "",
    ),
    () => ({}),
  )

export const saveLayouts = (layouts: Readonly<Record<string, Layout>>) =>
  window.localStorage.setItem(STORAGE, JSON.stringify(layouts))

export const leaves = (layout: Layout): ReadonlyArray<AreaLeaf> =>
  layout.kind === "area"
    ? [layout]
    : [...leaves(layout.first), ...leaves(layout.second)]

const ids = (layout: Layout): ReadonlyArray<string> =>
  layout.kind === "area"
    ? [layout.id]
    : [layout.id, ...ids(layout.first), ...ids(layout.second)]

export const freshId = (layout: Layout, stem: string) => {
  const taken = new Set(ids(layout))
  let count = 1
  while (taken.has(`${stem}${count}`)) {
    count += 1
  }
  return `${stem}${count}`
}

const replace = (
  layout: Layout,
  id: string,
  change: (found: Layout) => Layout,
): Layout => {
  if (layout.id === id) {
    return change(layout)
  }
  if (layout.kind === "area") {
    return layout
  }
  const first = replace(layout.first, id, change)
  const second = replace(layout.second, id, change)
  return first === layout.first && second === layout.second
    ? layout
    : { ...layout, first, second }
}

export const setEditor = (layout: Layout, id: string, editor: EditorId) =>
  replace(layout, id, (found) =>
    found.kind === "area" ? { ...found, editor } : found,
  )

export const setRatio = (layout: Layout, id: string, ratio: number) =>
  replace(layout, id, (found) =>
    found.kind === "split" ? { ...found, ratio } : found,
  )

export const splitArea = (
  layout: Layout,
  id: string,
  direction: Direction,
  ratio: number,
  fresh: "first" | "second",
  freshAreaId: string,
) => {
  const splitId = freshId(layout, "split")
  return replace(layout, id, (found) => {
    if (found.kind !== "area") {
      return found
    }
    const copy = area(freshAreaId, found.editor)
    return split(
      splitId,
      direction,
      ratio,
      fresh === "first" ? copy : found,
      fresh === "first" ? found : copy,
    )
  })
}

const parentOf = (layout: Layout, id: string): AreaSplit | undefined => {
  if (layout.kind === "area") {
    return undefined
  }
  if (layout.first.id === id || layout.second.id === id) {
    return layout
  }
  return parentOf(layout.first, id) ?? parentOf(layout.second, id)
}

export const closeArea = (layout: Layout, id: string) => {
  const parent = parentOf(layout, id)
  if (parent === undefined) {
    return layout
  }
  const kept = parent.first.id === id ? parent.second : parent.first
  return replace(layout, parent.id, () => kept)
}

export const neighbour = (
  layout: Layout,
  id: string,
  side: Side,
): AreaLeaf | undefined => {
  const parent = parentOf(layout, id)
  const direction: Direction =
    side === "left" || side === "right" ? "row" : "column"
  if (parent === undefined || parent.direction !== direction) {
    return undefined
  }
  const after = side === "right" || side === "bottom"
  const other = after
    ? parent.first.id === id
      ? parent.second
      : undefined
    : parent.second.id === id
      ? parent.first
      : undefined
  return other?.kind === "area" ? other : undefined
}

export const joinAreas = (layout: Layout, keep: string, remove: string) => {
  const parent = parentOf(layout, keep)
  if (
    parent === undefined ||
    (parent.first.id !== remove && parent.second.id !== remove)
  ) {
    return layout
  }
  const kept = parent.first.id === keep ? parent.first : parent.second
  return replace(layout, parent.id, () => kept)
}

export const findArea = (layout: Layout, id: string) =>
  leaves(layout).find((leaf) => leaf.id === id)
