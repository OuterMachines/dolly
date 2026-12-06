import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { read } from "@/film/look"
import { findKey, takeImageUrl, type TakeKey } from "@/film/take"
import { MESSAGE } from "@/film/timeline"
import { useEngine } from "@/studio/context"
import { Scrub } from "@/studio/Inspector"
import { Viewport } from "@/studio/Viewport"

const DESIGN_WIDTH = 1960
const DESIGN_HEIGHT = 1040

interface Wire {
  readonly from: string
  readonly to: string
  readonly colour: string
}

const WIRES: ReadonlyArray<Wire> = [
  { from: "twin.color", to: "paint.source", colour: "#b9b37a" },
  { from: "twin.color", to: "mix.smooth", colour: "#b9b37a" },
  { from: "blink.level", to: "paint.blink", colour: "#9a9aa2" },
  { from: "typing.reveal", to: "paint.typing", colour: "#9a9aa2" },
  { from: "display.cell", to: "paint.cell", colour: "#7f86c9" },
  { from: "display.fraction", to: "mask.fraction", colour: "#7f86c9" },
  { from: "display.footprint", to: "detail.footprint", colour: "#7f86c9" },
  { from: "paint.color", to: "mask.color", colour: "#b9b37a" },
  { from: "mask.lit", to: "mix.mask", colour: "#b9b37a" },
  { from: "detail.fac", to: "mix.factor", colour: "#9a9aa2" },
  { from: "mix.result", to: "glass.color", colour: "#b9b37a" },
  { from: "pool.pool", to: "glass.pool", colour: "#9a9aa2" },
  { from: "fresnel.fac", to: "glass.fresnel", colour: "#9a9aa2" },
  { from: "glass.emission", to: "output.surface", colour: "#7fc49a" },
]

const Port = ({
  id,
  side,
  children,
}: {
  readonly id: string
  readonly side: "in" | "out"
  readonly children: ReactNode
}) => (
  <div className="port" data-side={side} data-port={id}>
    {children}
  </div>
)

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

const Node = ({
  title,
  dot,
  x,
  y,
  width,
  output,
  children,
}: {
  readonly title: string
  readonly dot: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly output?: boolean
  readonly children: ReactNode
}) => (
  <div
    className="node"
    style={{ left: x, top: y, width }}
    data-output={output === true}
  >
    <div className="node-title">
      <span className="node-dot" style={{ background: dot }} />
      {title}
    </div>
    <div className="node-body">{children}</div>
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
    context.fillStyle = "#050506"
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
      <text x={8} y={12} fill="#77777e" fontSize={9} fontFamily="var(--mono)">
        tick
      </text>
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="#e5675c"
        strokeWidth={1.6}
      />
      <text x={70} y={88} fill="#77777e" fontSize={9} fontFamily="var(--mono)">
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
        stroke="#cfcfd4"
        strokeWidth={1.4}
      />
    </svg>
  )
}

export const ShaderPage = () => {
  const engine = useEngine()
  const frame = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)
  const [paths, setPaths] = useState<
    ReadonlyArray<{ readonly d: string; readonly colour: string }>
  >([])
  const take = engine.take
  const shown = findKey(take.take, engine.shot.screen.to) ?? take.take.keys[0]
  const url = shown === undefined ? "" : takeImageUrl(take.name, shown)

  useEffect(() => {
    const target = frame.current
    if (target === null) {
      return undefined
    }
    const observer = new ResizeObserver(() =>
      setScale(
        Math.min(
          target.clientWidth / DESIGN_WIDTH,
          target.clientHeight / DESIGN_HEIGHT,
        ),
      ),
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
    const centre = (id: string) => {
      const port = root.querySelector(`[data-port="${id}"]`)
      if (port === null) {
        return undefined
      }
      const bounds = port.getBoundingClientRect()
      const side = port.getAttribute("data-side")
      return {
        x:
          ((side === "out" ? bounds.right + 17 : bounds.left - 17) -
            origin.left) /
          scale,
        y: (bounds.top + bounds.height / 2 - origin.top) / scale,
      }
    }
    setPaths(
      WIRES.flatMap((wire) => {
        const from = centre(wire.from)
        const to = centre(wire.to)
        if (from === undefined || to === undefined) {
          return []
        }
        const bend = Math.max(60, Math.abs(to.x - from.x) * 0.5)
        return [
          {
            d: `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`,
            colour: wire.colour,
          },
        ]
      }),
    )
  }, [scale, shown?.id])

  const caret = shown?.marks["caret"]
  const frameSize = take.take.window
  return (
    <div className="layout-full panel" ref={frame}>
      <div className="graph" />
      <div
        ref={inner}
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: DESIGN_WIDTH,
          height: DESIGN_HEIGHT,
          transform: `scale(${scale})`,
          transformOrigin: "0 0",
        }}
      >
        <div
          className="graph-group"
          style={{ left: 350, top: 20, width: 690, height: 990 }}
        >
          <span>PER DISPLAY PIXEL</span>
        </div>
        <svg
          className="graph-wires"
          viewBox={`0 0 ${DESIGN_WIDTH} ${DESIGN_HEIGHT}`}
        >
          {paths.map((path) => (
            <path
              key={path.d}
              d={path.d}
              stroke={path.colour}
              strokeWidth={1.3}
              fill="none"
              opacity={0.85}
            />
          ))}
        </svg>
        <Node title="Twin frame" dot="#e3a14a" x={40} y={50} width={280}>
          <Port id="twin.color" side="out">
            Color
          </Port>
          <Port id="twin.alpha" side="out">
            Alpha
          </Port>
          {url === "" ? null : (
            <img className="node-preview" src={url} alt="" />
          )}
          <Param label="Image">{shown?.image ?? "none"}</Param>
          <Param label="Source">Real app · {take.take.keys.length} keys</Param>
          <Param label="Mip bias">
            <Scrub name="display.mipBias" />
          </Param>
        </Node>
        <Node title="Cursor blink" dot="#e5675c" x={40} y={560} width={280}>
          <Port id="blink.level" side="out">
            Level
          </Port>
          <BlinkPlot />
          <div className="node-note">
            On the tick&apos;s own frame, held <Scrub name="caret.hold" />, then
            out with a <Scrub name="caret.afterglow" /> afterglow. Driven by{" "}
            <code>cursorLevel(t)</code>.
          </div>
        </Node>
        <Node title="Typing" dot="#7fc49a" x={40} y={860} width={280}>
          <Port id="typing.reveal" side="out">
            Reveal
          </Port>
          <Param label="Text">{MESSAGE}</Param>
          <Param label="Under">key blank, right of the caret</Param>
        </Node>
        <Node title="Display pixels" dot="#69b1ff" x={390} y={50} width={250}>
          <Port id="display.cell" side="out">
            Cell
          </Port>
          <Port id="display.fraction" side="out">
            Fraction
          </Port>
          <Port id="display.footprint" side="out">
            Footprint
          </Port>
          <Param label="Density">
            <Scrub name="display.density" />
          </Param>
          <div className="node-note">
            <code>
              floor(uv ·{" "}
              {Math.round(
                frameSize.width * read(engine.look, "display.density"),
              )}
              ×
              {Math.round(
                frameSize.height * read(engine.look, "display.density"),
              )}
              ) + 0.5
            </code>
          </div>
          <Port id="display.uv" side="in">
            UV
          </Port>
        </Node>
        <Node
          title="Paint out cursor"
          dot="#9a9aa2"
          x={390}
          y={420}
          width={250}
        >
          <Port id="paint.color" side="out">
            Color
          </Port>
          <Param label="Box">
            {caret === undefined
              ? "none"
              : `${caret.x.toFixed(1)}, ${caret.y.toFixed(1)} pt`}
          </Param>
          <div className="node-note">
            The twin draws the caret lit in every key; the shader paints it out
            from the blank key and draws its own, <Scrub name="caret.width" />{" "}
            wide.
          </div>
          <Port id="paint.source" side="in">
            Color
          </Port>
          <Port id="paint.cell" side="in">
            Cell
          </Port>
          <Port id="paint.blink" side="in">
            Blink
          </Port>
          <Port id="paint.typing" side="in">
            Typing
          </Port>
        </Node>
        <Node title="Subpixel mask" dot="#e3a14a" x={690} y={50} width={320}>
          <Port id="mask.lit" side="out">
            Lit
          </Port>
          {shown === undefined ? null : (
            <SubpixelPreview keyed={shown} url={url} />
          )}
          <Param label="Stripes">R · G · B</Param>
          <Param label="Gap">
            <Scrub name="display.gap" />
          </Param>
          <Param label="Rows">
            <Scrub name="display.rowTop" /> – <Scrub name="display.rowBottom" />
          </Param>
          <Param label="Gain">
            ÷ fill ≈{" "}
            {(
              1 /
              (((1 - 2 * read(engine.look, "display.gap")) / 3) *
                (read(engine.look, "display.rowBottom") -
                  read(engine.look, "display.rowTop")))
            ).toFixed(1)}
            ×
          </Param>
          <Param label="Glass glow">
            <Scrub name="display.glow" />
          </Param>
          <Port id="mask.color" side="in">
            Color
          </Port>
          <Port id="mask.fraction" side="in">
            Fraction
          </Port>
        </Node>
        <Node title="Detail" dot="#69b1ff" x={690} y={720} width={300}>
          <Port id="detail.fac" side="out">
            Fac
          </Port>
          <div className="node-note">
            <code>
              1 − smoothstep(
              <Scrub name="display.detailFrom" />,{" "}
              <Scrub name="display.detailTo" />, fwidth(px))
            </code>
            <br />
            The mask fades out as a display pixel shrinks under a few on screen,
            so the pull back never shimmers.
          </div>
          <Port id="detail.footprint" side="in">
            Footprint
          </Port>
        </Node>
        <Node title="Mix" dot="#9a9aa2" x={1090} y={330} width={230}>
          <Port id="mix.result" side="out">
            Result
          </Port>
          <Param label="Blend">Mix</Param>
          <Port id="mix.factor" side="in">
            Factor
          </Port>
          <Port id="mix.smooth" side="in">
            Smooth
          </Port>
          <Port id="mix.mask" side="in">
            Mask
          </Port>
        </Node>
        <Node title="Light pool" dot="#e5675c" x={1090} y={600} width={280}>
          <Port id="pool.pool" side="out">
            Pool
          </Port>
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
        </Node>
        <Node title="Glass" dot="#7fc49a" x={1400} y={330} width={250}>
          <Port id="glass.emission" side="out">
            Emission
          </Port>
          <Param label="Sheen">
            <Scrub name="glass.sheen" />
          </Param>
          <Param label="Rim">
            <Scrub name="glass.rimWidth" /> · <Scrub name="glass.rim" />
          </Param>
          <Param label="Corner">
            <Scrub name="glass.corner" />
          </Param>
          <Port id="glass.color" side="in">
            Color
          </Port>
          <Port id="glass.pool" side="in">
            Pool
          </Port>
          <Port id="glass.fresnel" side="in">
            Fresnel
          </Port>
        </Node>
        <Node title="Fresnel" dot="#e5675c" x={1400} y={760} width={270}>
          <Port id="fresnel.fac" side="out">
            Fac
          </Port>
          <FresnelPlot />
          <div className="node-note">
            <code>
              pow(1 − N·V, <Scrub name="glass.fresnel" />)
            </code>{" "}
            · the sheen as the glass turns edge-on
          </div>
        </Node>
        <Node title="Output" dot="#69b1ff" x={1680} y={330} width={260} output>
          <Port id="output.surface" side="in">
            Surface
          </Port>
          <Port id="output.depth" side="in">
            Depth → Alpha
          </Port>
          <div
            style={{
              position: "relative",
              width: 228,
              height: 128,
              margin: "8px 0",
            }}
          >
            <Viewport mode="output" />
          </div>
          <div className="node-note">
            Linear light, half float. Each pixel&apos;s distance from the lens
            rides in alpha, for the depth of field.
          </div>
        </Node>
      </div>
      <div className="panel-label" style={{ top: "auto", bottom: 16 }}>
        Material <span>· window_fragment · src/stage/shaders.ts</span>
      </div>
    </div>
  )
}
