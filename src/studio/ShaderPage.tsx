import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react"
import { read } from "@/film/look"
import { materialFile } from "@/film/material"
import { findKey, takeImageUrl, type TakeKey } from "@/film/take"
import {
  feeds,
  FUNCTIONS,
  OUTPUT_NODE,
  parseNode,
  splitPort,
  type Material,
  type MaterialNode,
  type PortType,
  type Signature,
} from "@/stage/material"
import { WINDOW_PRELUDE } from "@/stage/shaders"
import { useEngine } from "@/studio/context"
import { Scrub } from "@/studio/Inspector"
import { Viewport } from "@/studio/Viewport"

const DESIGN_WIDTH = 2000
const DESIGN_HEIGHT = 1040
const NEW_NODE_WIDTH = 240
const NEW_NODE_HEIGHT = 150
const NEW_NODE_GAP = 24
const DRAWER_WIDTH = 472

const PORT_COLOURS: Readonly<Record<PortType, string>> = {
  float: "#a4a4a4",
  vec2: "#7f86c9",
  vec3: "#b9b37a",
  vec4: "#7fc49a",
}

const IN_SCOPE = [
  ...WINDOW_PRELUDE.matchAll(/^(?:uniform|varying) \w+ (?<name>\w+);$/gmu),
].map((match) => match.groups?.["name"] ?? "")

const NEW_NODE = `vec3 color(vec3 color) {
  return color;
}
`

const portLabel = (name: string) => {
  const words = name
    .replace(/(?<lower>[a-z0-9])(?<upper>[A-Z])/gu, "$<lower> $<upper>")
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const Param = ({
  label,
  children,
}: {
  readonly label: string
  readonly children: ReactNode
}) => (
  <div className="node-param">
    <span>{label}</span>
    <b>{children}</b>
  </div>
)

const useImage = (url: string) => {
  const [image, setImage] = useState<HTMLImageElement | undefined>(undefined)
  useEffect(() => {
    const element = new Image()
    element.onload = () => setImage(element)
    element.src = url
  }, [url])
  return image
}

const SubpixelPreview = ({
  keyed,
  url,
}: {
  readonly keyed: TakeKey
  readonly url: string
}) => {
  const engine = useEngine()
  const canvas = useRef<HTMLCanvasElement>(null)
  const image = useImage(url)
  const look = engine.look
  const caret = engine.shot.screen.caret
  const level = caret?.level ?? 0
  const density = read(look, "display.density")
  const gap = read(look, "display.gap")
  const rowTop = read(look, "display.rowTop")
  const rowBottom = read(look, "display.rowBottom")
  const glow = read(look, "display.glow")
  const caretWidth = read(look, "caret.width")
  const caretColour = engine.stage.keys.get(keyed.id)?.caretColor
  useEffect(() => {
    const target = canvas.current
    const anchor = keyed.marks["caret"] ?? caret?.rect
    if (target === null || image === undefined || anchor === undefined) {
      return
    }
    const context = target.getContext("2d")
    if (context === null) {
      return
    }
    const cell = 12
    const columns = Math.floor(target.width / cell)
    const rows = Math.floor(target.height / cell)
    const scale = image.naturalWidth / engine.take.take.window.width
    const left = anchor.x - columns / density / 2 + 1.5
    const top = anchor.y + anchor.height / 2 - rows / density / 2
    const sampler = new OffscreenCanvas(columns, rows)
    const sample = sampler.getContext("2d", { willReadFrequently: true })
    if (sample === null) {
      return
    }
    sample.imageSmoothingQuality = "high"
    sample.drawImage(
      image,
      left * scale,
      top * scale,
      (columns / density) * scale,
      (rows / density) * scale,
      0,
      0,
      columns,
      rows,
    )
    const pixels = sample.getImageData(0, 0, columns, rows).data
    context.fillStyle = "#0a0a0a"
    context.fillRect(0, 0, target.width, target.height)
    const fill = ((1 - 2 * gap) / 3) * (rowBottom - rowTop)
    const encode = (value: number) => Math.round(255 * Math.min(1, value))
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const offset = (row * columns + column) * 4
        const pointX = left + (column + 0.5) / density
        const pointY = top + (row + 0.5) / density
        const lit =
          caret !== undefined &&
          level > 0.5 &&
          pointX >= caret.rect.x &&
          pointX <= caret.rect.x + caretWidth &&
          pointY >= caret.rect.y &&
          pointY <= caret.rect.y + caret.rect.height
        const colour =
          lit && caretColour !== undefined
            ? caretColour.map((channel) => Math.pow(channel, 1 / 2.2))
            : [
                (pixels[offset] ?? 0) / 255,
                (pixels[offset + 1] ?? 0) / 255,
                (pixels[offset + 2] ?? 0) / 255,
              ]
        ;[0, 1, 2].forEach((channel) => {
          const value =
            (colour[channel] ?? 0) * Math.min(1, 0.5 / fill / 3 + 0.25)
          const tint = [0, 0, 0]
          tint[channel] = encode(value * (1 - glow) * 1.8 + glow)
          context.fillStyle = `rgb(${tint[0]} ${tint[1]} ${tint[2]})`
          context.fillRect(
            column * cell + (channel + gap) * (cell / 3),
            row * cell + rowTop * cell,
            (1 - 2 * gap) * (cell / 3),
            (rowBottom - rowTop) * cell,
          )
        })
      }
    }
  }, [
    image,
    keyed,
    caret,
    level,
    density,
    gap,
    rowTop,
    rowBottom,
    glow,
    caretWidth,
    caretColour,
    engine.take.take.window.width,
  ])
  return (
    <canvas className="node-preview" ref={canvas} width={288} height={180} />
  )
}

const BlinkPlot = () => {
  const engine = useEngine()
  const timing = {
    hold: read(engine.look, "caret.hold"),
    afterglow: read(engine.look, "caret.afterglow"),
  }
  const first = engine.film.points[0] ?? 1
  const caret = engine.film.caret
  const points = Array.from({ length: 301 }, (_, index) => {
    const time = first - 0.15 + (index / 300) * 3
    const level = caret === undefined ? 0 : caret(time, timing)
    return `${8 + (index / 300) * 248},${78 - level * 62}`
  })
  return (
    <svg className="node-preview" viewBox="0 0 264 92" height={92}>
      <text x={8} y={12} fill="#6e6e6e" fontSize={9} fontFamily="var(--mono)">
        tick
      </text>
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="#e5675c"
        strokeWidth={1.6}
      />
      <text x={70} y={88} fill="#6e6e6e" fontSize={9} fontFamily="var(--mono)">
        {Math.round(timing.hold * 1000)} ms
      </text>
    </svg>
  )
}

const PoolPreview = ({ url }: { readonly url: string }) => {
  const engine = useEngine()
  const canvas = useRef<HTMLCanvasElement>(null)
  const image = useImage(url)
  const x = read(engine.look, "pool.x")
  const y = read(engine.look, "pool.y")
  const sigma = read(engine.look, "pool.sigma")
  useEffect(() => {
    const target = canvas.current
    const context = target?.getContext("2d")
    if (
      target === null ||
      context === null ||
      context === undefined ||
      image === undefined
    ) {
      return
    }
    const frameSize = engine.take.take.window
    const scale = target.width / frameSize.width
    context.globalAlpha = 0.45
    context.drawImage(image, 0, 0, target.width, target.height)
    context.globalAlpha = 1
    const centreX = (x + frameSize.width / 2) * scale
    const centreY = (frameSize.height / 2 - y) * scale
    const glow = context.createRadialGradient(
      centreX,
      centreY,
      0,
      centreX,
      centreY,
      sigma * scale * 2,
    )
    glow.addColorStop(0, "rgb(255 214 150 / 38%)")
    glow.addColorStop(1, "rgb(255 214 150 / 0%)")
    context.fillStyle = glow
    context.fillRect(0, 0, target.width, target.height)
    context.setLineDash([4, 4])
    context.strokeStyle = "rgb(233 217 176 / 80%)"
    context.beginPath()
    context.arc(centreX, centreY, sigma * scale, 0, Math.PI * 2)
    context.stroke()
  }, [image, x, y, sigma, engine.take.take.window])
  return (
    <canvas className="node-preview" ref={canvas} width={240} height={150} />
  )
}

const FresnelPlot = () => {
  const engine = useEngine()
  const power = read(engine.look, "glass.fresnel")
  const points = Array.from({ length: 91 }, (_, degrees) => {
    const value = Math.pow(1 - Math.cos((degrees * Math.PI) / 180), power)
    return `${8 + degrees * 2.6},${70 - value * 58}`
  })
  return (
    <svg className="node-preview" viewBox="0 0 252 80" height={80}>
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="#cecece"
        strokeWidth={1.4}
      />
    </svg>
  )
}

interface Shown {
  readonly shown: TakeKey | undefined
  readonly url: string
}

const WindowExtras = () => (
  <Param label="Mip bias">
    <Scrub name="display.mipBias" />
  </Param>
)

const TwinExtras = ({ shown, url }: Shown) => {
  const engine = useEngine()
  const reveal = engine.shot.screen.reveal
  return (
    <>
      {url === "" ? null : <img className="node-preview" src={url} alt="" />}
      <Param label="Image">{shown?.image ?? "none"}</Param>
      <Param label="Source">
        Real app · {engine.take.take.keys.length} keys
      </Param>
      <Param label="Typing">
        {reveal === undefined ? "none in this shot" : `key ${reveal.key}`}
      </Param>
      <BlinkPlot />
      <div className="node-note">
        The caret blinks on each tick, held <Scrub name="caret.hold" />, then
        out with a <Scrub name="caret.afterglow" /> afterglow,{" "}
        <Scrub name="caret.width" /> wide. Driven by <code>cursorLevel(t)</code>
        .
      </div>
    </>
  )
}

const PixelsExtras = () => {
  const engine = useEngine()
  const frame = engine.take.take.window
  const density = read(engine.look, "display.density")
  return (
    <>
      <Param label="Density">
        <Scrub name="display.density" />
      </Param>
      <div className="node-note">
        <code>
          floor(uv · {Math.round(frame.width * density)}×
          {Math.round(frame.height * density)}) + 0.5
        </code>
      </div>
    </>
  )
}

const LitExtras = () => (
  <div className="node-note">
    The twin again, at the centre of each display pixel and unfiltered, for the
    subpixel stripes to light.
  </div>
)

const DetailExtras = () => (
  <div className="node-note">
    <code>
      1 − smoothstep(
      <Scrub name="display.detailFrom" />, <Scrub name="display.detailTo" />,
      fwidth(px))
    </code>
    <br />
    The mask fades out as a display pixel shrinks under a few on screen, so the
    pull back never shimmers.
  </div>
)

const MaskExtras = ({ shown, url }: Shown) => {
  const engine = useEngine()
  const gap = read(engine.look, "display.gap")
  const rows =
    read(engine.look, "display.rowBottom") - read(engine.look, "display.rowTop")
  return (
    <>
      {shown === undefined ? null : <SubpixelPreview keyed={shown} url={url} />}
      <Param label="Stripes">R · G · B</Param>
      <Param label="Gap">
        <Scrub name="display.gap" />
      </Param>
      <Param label="Rows">
        <Scrub name="display.rowTop" /> – <Scrub name="display.rowBottom" />
      </Param>
      <Param label="Gain">
        ÷ fill ≈ {(1 / (((1 - 2 * gap) / 3) * rows)).toFixed(1)}×
      </Param>
      <Param label="Glass glow">
        <Scrub name="display.glow" />
      </Param>
    </>
  )
}

const MixExtras = () => (
  <div className="node-note">
    The stripes where a display pixel is big enough to see, the smooth twin
    everywhere else.
  </div>
)

const PoolExtras = ({ url }: Shown) => (
  <>
    <PoolPreview url={url} />
    <Param label="Centre">
      <Scrub name="pool.x" />, <Scrub name="pool.y" />
    </Param>
    <Param label="σ">
      <Scrub name="pool.sigma" />
    </Param>
    <Param label="Range">
      <Scrub name="pool.low" /> → <Scrub name="pool.high" />
    </Param>
  </>
)

const GlassExtras = () => (
  <>
    <Param label="Sheen">
      <Scrub name="glass.sheen" />
    </Param>
    <Param label="Rim">
      <Scrub name="glass.rimWidth" /> · <Scrub name="glass.rim" />
    </Param>
    <Param label="Corner">
      <Scrub name="glass.corner" />
    </Param>
  </>
)

const FresnelExtras = () => (
  <>
    <FresnelPlot />
    <div className="node-note">
      <code>
        pow(1 − N·V, <Scrub name="glass.fresnel" />)
      </code>{" "}
      · the sheen as the glass turns edge-on
    </div>
  </>
)

const OutputExtras = () => (
  <>
    <div className="node-output-view">
      <Viewport mode="output" />
    </div>
    <div className="node-note">
      Linear light, half float. Each pixel&apos;s distance from the lens rides
      in alpha, for the depth of field.
    </div>
  </>
)

const EXTRAS: Readonly<Record<string, (shown: Shown) => ReactNode>> = {
  window: () => <WindowExtras />,
  twin: (shown) => <TwinExtras {...shown} />,
  pixels: () => <PixelsExtras />,
  lit: () => <LitExtras />,
  detail: () => <DetailExtras />,
  mask: (shown) => <MaskExtras {...shown} />,
  mix: () => <MixExtras />,
  pool: (shown) => <PoolExtras {...shown} />,
  glass: () => <GlassExtras />,
  fresnel: () => <FresnelExtras />,
  output: () => <OutputExtras />,
}

const PortRow = ({
  reference,
  side,
  type,
  name,
  connected,
  onDown,
}: {
  readonly reference: string
  readonly side: "in" | "out"
  readonly type: PortType
  readonly name: string
  readonly connected: boolean
  readonly onDown: (
    event: PointerEvent<HTMLSpanElement>,
    reference: string,
    side: "in" | "out",
  ) => void
}) => (
  <div className="port" data-side={side}>
    <span
      className="port-dot"
      data-port={reference}
      data-side={side}
      data-connected={connected}
      style={{ color: PORT_COLOURS[type] }}
      title={`${portLabel(name)} · ${type}`}
      onPointerDown={(event) => onDown(event, reference, side)}
    />
    {portLabel(name)}
  </div>
)

type Gesture =
  | {
      readonly kind: "move"
      readonly id: string
      readonly dx: number
      readonly dy: number
      readonly x: number
      readonly y: number
    }
  | {
      readonly kind: "wire"
      readonly from: string
      readonly x: number
      readonly y: number
    }

interface Drawn {
  readonly key: string
  readonly d: string
  readonly colour: string
}

const curve = (
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
) => {
  const bend = Math.max(60, Math.abs(to.x - from.x) * 0.5)
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`
}

const withNode = (
  material: Material,
  id: string,
  change: (node: MaterialNode) => MaterialNode,
): Material => ({
  ...material,
  nodes: material.nodes.map((node) => (node.id === id ? change(node) : node)),
})

const CodeDrawer = ({
  editing,
  onOpen,
  onClose,
}: {
  readonly editing: string
  readonly onOpen: (id: string) => void
  readonly onClose: () => void
}) => {
  const engine = useEngine()
  const material = engine.material
  const node = material.nodes.find((candidate) => candidate.id === editing)
  const original =
    editing === FUNCTIONS ? material.functions : (node?.code ?? "")
  const [draft, setDraft] = useState(original)
  const editor = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (draft === original) {
      return undefined
    }
    const timer = window.setTimeout(() => {
      const current = engine.material
      engine.setMaterial(
        editing === FUNCTIONS
          ? { ...current, functions: draft }
          : withNode(current, editing, (shown) => ({ ...shown, code: draft })),
      )
    }, 250)
    return () => window.clearTimeout(timer)
  }, [draft, original, editing, engine])
  const problem = engine.materialProblem
  const runs =
    editing === FUNCTIONS ||
    editing === OUTPUT_NODE ||
    feeds(material, editing, OUTPUT_NODE)
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      onClose()
      return
    }
    if (event.key !== "Tab") {
      return
    }
    event.preventDefault()
    const target = event.currentTarget
    const start = target.selectionStart
    const next = `${draft.slice(0, start)}  ${draft.slice(target.selectionEnd)}`
    setDraft(next)
    requestAnimationFrame(() => {
      editor.current?.setSelectionRange(start + 2, start + 2)
    })
  }
  const elsewhere =
    problem !== undefined && problem.at !== editing
      ? material.nodes.find((candidate) => candidate.id === problem.at)
      : undefined
  return (
    <aside className="code-drawer" aria-label="Code">
      <header className="code-head">
        {editing === FUNCTIONS || node === undefined ? (
          <h2>Shared functions</h2>
        ) : (
          <input
            className="code-title"
            aria-label="Node title"
            value={node.title}
            onChange={(event) =>
              engine.setMaterial(
                withNode(material, editing, (shown) => ({
                  ...shown,
                  title: event.target.value,
                })),
              )
            }
          />
        )}
        <button
          type="button"
          className="round-button"
          aria-label="Close the code"
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <p className="code-sub">
        {editing === FUNCTIONS
          ? "Functions any node can call, such as twin() and subpixelMask()."
          : "One GLSL function: its parameters are the node's inputs, and what it returns and its out parameters are its outputs."}
      </p>
      <textarea
        ref={editor}
        className="code-editor"
        aria-label="GLSL"
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={keys}
      />
      <div
        className="code-status"
        data-problem={problem !== undefined && problem.at === editing}
      >
        {problem !== undefined && problem.at === editing
          ? `${problem.line === undefined ? "" : `Line ${problem.line}: `}${problem.message}`
          : !runs
            ? "Not wired to the Output yet, so it does not run."
            : draft !== original
              ? "Compiling…"
              : "Compiles. The window shows it now."}
        {elsewhere === undefined ? null : (
          <button
            type="button"
            className="code-link"
            onClick={() => onOpen(elsewhere.id)}
          >
            {elsewhere.title} has a problem
          </button>
        )}
      </div>
      <details className="code-scope">
        <summary>What the code can read</summary>
        <p>{IN_SCOPE.join(", ")}, cameraPosition</p>
      </details>
      {node === undefined || editing === OUTPUT_NODE ? null : (
        <footer className="code-foot">
          <button
            type="button"
            className="graph-button"
            data-danger="true"
            onClick={() => {
              engine.setMaterial({
                ...material,
                nodes: material.nodes.filter(
                  (candidate) => candidate.id !== editing,
                ),
                wires: material.wires.filter(
                  (wire) =>
                    splitPort(wire.from).node !== editing &&
                    splitPort(wire.to).node !== editing,
                ),
              })
              onClose()
            }}
          >
            Delete node
          </button>
        </footer>
      )}
    </aside>
  )
}

const ResetButton = () => {
  const engine = useEngine()
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) {
      return undefined
    }
    const timer = window.setTimeout(() => setAsking(false), 4000)
    return () => window.clearTimeout(timer)
  }, [asking])
  return (
    <button
      type="button"
      className="graph-button"
      data-danger={asking}
      onClick={() => {
        if (asking) {
          engine.resetMaterial()
          setAsking(false)
        } else {
          setAsking(true)
        }
      }}
    >
      {asking ? "Put back the built-in material?" : "Reset"}
    </button>
  )
}

export const ShaderView = () => {
  const engine = useEngine()
  const frame = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({
    width: DESIGN_WIDTH,
    height: DESIGN_HEIGHT,
  })
  const [editing, setEditing] = useState<string | undefined>(undefined)
  const [gesture, setGesture] = useState<Gesture | undefined>(undefined)
  const [paths, setPaths] = useState<ReadonlyArray<Drawn>>([])
  const material = engine.material
  const take = engine.take
  const shown = findKey(take.take, engine.shot.screen.to) ?? take.take.keys[0]
  const url = shown === undefined ? "" : takeImageUrl(take, shown)
  const scale = Math.min(
    (room.width - (editing === undefined ? 0 : DRAWER_WIDTH)) / DESIGN_WIDTH,
    (room.height - 56) / DESIGN_HEIGHT,
  )
  const signatures = new Map(
    material.nodes.map((node) => {
      const parsed = parseNode(node.code)
      return [node.id, parsed.ok ? parsed.signature : undefined] as const
    }),
  )
  const portOf = (reference: string) => {
    const { node, port } = splitPort(reference)
    const signature = signatures.get(node)
    return [...(signature?.outputs ?? []), ...(signature?.inputs ?? [])].find(
      (candidate) => candidate.name === port,
    )
  }
  const connected = new Set(
    material.wires
      .filter(
        (wire) =>
          portOf(wire.from) !== undefined && portOf(wire.to) !== undefined,
      )
      .flatMap((wire) => [wire.from, wire.to]),
  )

  useEffect(() => {
    const target = frame.current
    if (target === null) {
      return undefined
    }
    const observer = new ResizeObserver(() =>
      setRoom({ width: target.clientWidth, height: target.clientHeight }),
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const root = inner.current
    if (root === null) {
      return
    }
    const origin = root.getBoundingClientRect()
    const centre = (reference: string) => {
      const dot = root.querySelector(`.port-dot[data-port="${reference}"]`)
      if (dot === null) {
        return undefined
      }
      const bounds = dot.getBoundingClientRect()
      return {
        x: (bounds.left + bounds.width / 2 - origin.left) / scale,
        y: (bounds.top + bounds.height / 2 - origin.top) / scale,
      }
    }
    const colourOf = (reference: string) => {
      const type = portOf(reference)?.type
      return type === undefined ? "#a4a4a4" : PORT_COLOURS[type]
    }
    const drawn: Array<Drawn> = material.wires.flatMap((wire) => {
      const from = centre(wire.from)
      const to = centre(wire.to)
      return from === undefined || to === undefined
        ? []
        : [
            {
              key: `${wire.from}>${wire.to}`,
              d: curve(from, to),
              colour: colourOf(wire.from),
            },
          ]
    })
    if (gesture?.kind === "wire") {
      const from = centre(gesture.from)
      if (from !== undefined) {
        drawn.push({
          key: "pulling",
          d: curve(from, gesture),
          colour: colourOf(gesture.from),
        })
      }
    }
    setPaths(drawn)
  }, [scale, material, gesture, shown?.id])

  const pointerAt = (event: PointerEvent) => {
    const bounds = inner.current?.getBoundingClientRect()
    return bounds === undefined
      ? { x: 0, y: 0 }
      : {
          x: (event.clientX - bounds.left) / scale,
          y: (event.clientY - bounds.top) / scale,
        }
  }

  const grabNode = (
    event: PointerEvent<HTMLDivElement>,
    node: MaterialNode,
  ) => {
    if (event.target instanceof Element && event.target.closest("button")) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = pointerAt(event)
    setGesture({
      kind: "move",
      id: node.id,
      dx: point.x - node.x,
      dy: point.y - node.y,
      x: node.x,
      y: node.y,
    })
  }

  const grabPort = (
    event: PointerEvent<HTMLSpanElement>,
    reference: string,
    side: "in" | "out",
  ) => {
    event.stopPropagation()
    const point = pointerAt(event)
    if (side === "out") {
      event.currentTarget.setPointerCapture(event.pointerId)
      setGesture({ kind: "wire", from: reference, ...point })
      return
    }
    const wire = material.wires.findLast(
      (candidate) => candidate.to === reference,
    )
    if (wire === undefined) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    engine.setMaterial({
      ...material,
      wires: material.wires.filter((candidate) => candidate.to !== reference),
    })
    setGesture({ kind: "wire", from: wire.from, ...point })
  }

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture === undefined) {
      return
    }
    const point = pointerAt(event)
    setGesture(
      gesture.kind === "move"
        ? {
            ...gesture,
            x: Math.min(Math.max(point.x - gesture.dx, 0), DESIGN_WIDTH - 120),
            y: Math.min(Math.max(point.y - gesture.dy, 0), DESIGN_HEIGHT - 60),
          }
        : { ...gesture, ...point },
    )
  }

  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture === undefined) {
      return
    }
    setGesture(undefined)
    if (gesture.kind === "move") {
      const node = material.nodes.find(
        (candidate) => candidate.id === gesture.id,
      )
      const x = Math.round(gesture.x)
      const y = Math.round(gesture.y)
      if (node !== undefined && (node.x !== x || node.y !== y)) {
        engine.setMaterial(
          withNode(material, gesture.id, (shown) => ({ ...shown, x, y })),
        )
      }
      return
    }
    const target = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest("[data-port]")
    const to =
      target?.getAttribute("data-side") === "in"
        ? target.getAttribute("data-port")
        : null
    if (to === null || to === undefined) {
      return
    }
    const from = splitPort(gesture.from).node
    const into = splitPort(to).node
    if (from === into || feeds(material, into, from)) {
      return
    }
    engine.setMaterial({
      ...material,
      wires: [
        ...material.wires.filter((wire) => wire.to !== to),
        { from: gesture.from, to },
      ],
    })
  }

  const freeSpot = () => {
    const boxes = material.nodes.map((node) => {
      const element = inner.current?.querySelector<HTMLElement>(
        `[data-node="${node.id}"]`,
      )
      return {
        left: node.x - NEW_NODE_GAP,
        top: node.y - NEW_NODE_GAP,
        right: node.x + node.width + NEW_NODE_GAP,
        bottom: node.y + (element?.offsetHeight ?? 240) + NEW_NODE_GAP,
      }
    })
    const spots: Array<{ x: number; y: number }> = []
    for (let y = 30; y + NEW_NODE_HEIGHT <= DESIGN_HEIGHT; y += 20) {
      for (let x = 30; x + NEW_NODE_WIDTH <= DESIGN_WIDTH; x += 20) {
        const clear = boxes.every(
          (box) =>
            x + NEW_NODE_WIDTH <= box.left ||
            x >= box.right ||
            y + NEW_NODE_HEIGHT <= box.top ||
            y >= box.bottom,
        )
        if (clear) {
          spots.push({ x, y })
        }
      }
    }
    const centre = { x: DESIGN_WIDTH / 2, y: DESIGN_HEIGHT / 2 }
    const distance = (spot: { x: number; y: number }) =>
      Math.hypot(
        spot.x + NEW_NODE_WIDTH / 2 - centre.x,
        spot.y + NEW_NODE_HEIGHT / 2 - centre.y,
      )
    return spots.reduce<{ x: number; y: number } | undefined>(
      (best, spot) =>
        best === undefined || distance(spot) < distance(best) ? spot : best,
      undefined,
    )
  }

  const addNode = () => {
    const taken = new Set(material.nodes.map((node) => node.id))
    let count = 1
    while (taken.has(`node${count}`)) {
      count += 1
    }
    const id = `node${count}`
    const spot = freeSpot() ?? {
      x: 760 + (count % 6) * 28,
      y: 600 + (count % 6) * 28,
    }
    engine.setMaterial({
      ...material,
      nodes: [
        ...material.nodes,
        {
          id,
          title: "Node",
          dot: "#a4a4a4",
          x: spot.x,
          y: spot.y,
          width: NEW_NODE_WIDTH,
          code: NEW_NODE,
        },
      ],
    })
    setEditing(id)
  }

  const problem = engine.materialProblem
  const graphProblem =
    problem !== undefined &&
    problem.at !== FUNCTIONS &&
    !material.nodes.some((node) => node.id === problem.at)
      ? problem.message
      : undefined

  return (
    <div className="shader-editor" ref={frame}>
      <div className="graph" />
      <div
        ref={inner}
        className="graph-surface"
        data-gesture={gesture?.kind}
        style={{
          width: DESIGN_WIDTH,
          height: DESIGN_HEIGHT,
          transform: `scale(${scale})`,
        }}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={() => setGesture(undefined)}
      >
        <svg
          className="graph-wires"
          viewBox={`0 0 ${DESIGN_WIDTH} ${DESIGN_HEIGHT}`}
        >
          {paths.map((path) => (
            <path
              key={path.key}
              d={path.d}
              stroke={path.colour}
              strokeWidth={1.4}
              fill="none"
              opacity={path.key === "pulling" ? 1 : 0.85}
              strokeDasharray={path.key === "pulling" ? "5 4" : undefined}
            />
          ))}
        </svg>
        {material.nodes.map((node) => {
          const signature: Signature | undefined = signatures.get(node.id)
          const at =
            gesture?.kind === "move" && gesture.id === node.id ? gesture : node
          const extras = EXTRAS[node.id]
          return (
            <div
              key={node.id}
              className="node"
              data-node={node.id}
              style={{ left: at.x, top: at.y, width: node.width }}
              data-output={node.id === OUTPUT_NODE}
              data-problem={problem?.at === node.id}
              data-open={editing === node.id}
            >
              <div
                className="node-title"
                onPointerDown={(event) => grabNode(event, node)}
              >
                <span className="node-dot" style={{ background: node.dot }} />
                <span className="node-name">{node.title}</span>
                <button
                  type="button"
                  className="node-code"
                  data-open={editing === node.id}
                  title="Edit this node's GLSL"
                  onClick={() =>
                    setEditing(editing === node.id ? undefined : node.id)
                  }
                >
                  {"{ }"}
                </button>
              </div>
              <div className="node-body">
                {signature === undefined ? (
                  <div className="node-note" data-problem="true">
                    Its code is not one GLSL function yet.
                  </div>
                ) : null}
                {signature?.outputs.map((port) => (
                  <PortRow
                    key={`out-${port.name}`}
                    reference={`${node.id}.${port.name}`}
                    side="out"
                    type={port.type}
                    name={port.name}
                    connected={connected.has(`${node.id}.${port.name}`)}
                    onDown={grabPort}
                  />
                ))}
                {signature?.inputs.map((port) => (
                  <PortRow
                    key={`in-${port.name}`}
                    reference={`${node.id}.${port.name}`}
                    side="in"
                    type={port.type}
                    name={port.name}
                    connected={connected.has(`${node.id}.${port.name}`)}
                    onDown={grabPort}
                  />
                ))}
                {extras === undefined ? null : extras({ shown, url })}
              </div>
            </div>
          )
        })}
      </div>
      <div className="graph-toolbar">
        <div className="graph-caption">
          Window material{" "}
          <span>
            ·{" "}
            {engine.materialSaved
              ? materialFile(engine.project.id, engine.entry.id)
              : "built in"}
          </span>
          {graphProblem === undefined ? null : (
            <em className="graph-problem">{graphProblem}</em>
          )}
        </div>
        <div className="graph-actions">
          <button
            type="button"
            className="graph-button"
            data-open={editing === FUNCTIONS}
            onClick={() =>
              setEditing(editing === FUNCTIONS ? undefined : FUNCTIONS)
            }
          >
            Shared functions
          </button>
          <button type="button" className="graph-button" onClick={addNode}>
            Add node
          </button>
          {engine.materialSaved ? <ResetButton /> : null}
        </div>
      </div>
      {editing === undefined ? null : (
        <CodeDrawer
          key={editing}
          editing={editing}
          onOpen={setEditing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </div>
  )
}
