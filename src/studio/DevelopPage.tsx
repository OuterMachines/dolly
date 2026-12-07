import { useEffect, useRef, type ReactNode } from "react"
import { read } from "@/film/look"
import { useEngine } from "@/studio/context"
import { Scrub } from "@/studio/Inspector"

const Plot = ({
  title,
  detail,
  children,
}: {
  readonly title: string
  readonly detail: ReactNode
  readonly children: ReactNode
}) => (
  <div className="card">
    <div className="panel-label">
      {title} <span>· {detail}</span>
    </div>
    {children}
  </div>
)

const polyline = (values: ReadonlyArray<readonly [number, number]>) =>
  values.map(([x, y]) => `${x},${y}`).join(" ")

const CocPlot = () => {
  const engine = useEngine()
  const focus = engine.shot.camera.focus
  const blur = read(engine.look, "lens.blur")
  const maxBlur = read(engine.look, "lens.maxBlur")
  const low = Math.log(focus / 4)
  const high = Math.log(focus * 4)
  const x = (depth: number) =>
    20 + ((Math.log(depth) - low) / (high - low)) * 420
  const y = (coc: number) => 220 - (coc / 0.1) * 200
  const curve = Array.from({ length: 201 }, (_, index) => {
    const depth = Math.exp(low + (index / 200) * (high - low))
    return [
      x(depth),
      y(Math.min(blur * Math.abs(1 - focus / depth), maxBlur)),
    ] as const
  })
  return (
    <svg viewBox="0 0 460 240">
      <line
        x1={20}
        x2={440}
        y1={y(maxBlur)}
        y2={y(maxBlur)}
        stroke="rgb(235 235 235 / 13%)"
        strokeDasharray="4 4"
      />
      <line
        x1={x(focus)}
        x2={x(focus)}
        y1={10}
        y2={220}
        stroke="var(--accent)"
        strokeWidth={1}
      />
      <polyline
        points={polyline(curve)}
        fill="none"
        stroke="#ebebeb"
        strokeWidth={1.5}
      />
      <text x={x(focus) + 6} y={20} style={{ fill: "var(--accent)" }}>
        focus {Math.round(focus)} pt
      </text>
      <text x={24} y={y(maxBlur) - 6}>
        max {(maxBlur * 100).toFixed(1)}% of frame
      </text>
      <text x={20} y={236}>
        {Math.round(focus / 4)} pt
      </text>
      <text x={440} y={236} textAnchor="end">
        {Math.round(focus * 4)} pt
      </text>
    </svg>
  )
}

const Spiral = () => {
  const engine = useEngine()
  const samples = read(engine.look, "lens.samples")
  const points = Array.from({ length: samples }, (_, index) => {
    const radius = Math.sqrt((index + 0.5) / samples) * 100
    const angle = index * 2.39996323
    return [
      120 + Math.cos(angle) * radius,
      120 + Math.sin(angle) * radius,
    ] as const
  })
  return (
    <svg viewBox="0 0 240 240">
      <circle
        cx={120}
        cy={120}
        r={102}
        fill="none"
        stroke="rgb(235 235 235 / 7%)"
      />
      {points.map(([px, py], index) => (
        <circle
          key={index}
          cx={px}
          cy={py}
          r={1.6}
          fill={index === 0 ? "var(--accent)" : "#cecece"}
        />
      ))}
    </svg>
  )
}

const Shoulder = () => {
  const engine = useEngine()
  const knee = read(engine.look, "film.shoulder")
  const exposure = read(engine.look, "film.exposure")
  const curve = Array.from({ length: 201 }, (_, index) => {
    const input = (index / 200) * 4
    const value =
      input <= knee
        ? input
        : knee + (1 - knee) * (1 - Math.exp(-(input - knee) / (1 - knee)))
    return [20 + (input / 4) * 420, 220 - value * 200] as const
  })
  return (
    <svg viewBox="0 0 460 240">
      <line
        x1={20}
        x2={440}
        y1={20}
        y2={20}
        stroke="rgb(235 235 235 / 13%)"
        strokeDasharray="4 4"
      />
      <line
        x1={20 + (knee / 4) * 420}
        x2={20 + (knee / 4) * 420}
        y1={20}
        y2={220}
        stroke="var(--accent)"
      />
      <polyline
        points={polyline(curve)}
        fill="none"
        stroke="#ebebeb"
        strokeWidth={1.5}
      />
      <text x={26 + (knee / 4) * 420} y={214} style={{ fill: "var(--accent)" }}>
        knee {knee.toFixed(2)}
      </text>
      <text x={440} y={236} textAnchor="end">
        4.0 linear · exposure ×{exposure.toFixed(2)} first
      </text>
    </svg>
  )
}

const Vignette = () => {
  const engine = useEngine()
  const strength = read(engine.look, "film.vignette")
  const smooth = (from: number, to: number, value: number) => {
    const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
    return t * t * (3 - 2 * t)
  }
  const curve = Array.from({ length: 101 }, (_, index) => {
    const radius = (index / 100) * 1.02
    return [
      20 + (index / 100) * 420,
      220 - (1 - strength * 0.5 * smooth(0.25, 1.05, radius)) * 200,
    ] as const
  })
  return (
    <svg viewBox="0 0 460 240">
      <polyline
        points={polyline(curve)}
        fill="none"
        stroke="#ebebeb"
        strokeWidth={1.5}
      />
      <text x={20} y={236}>
        centre
      </text>
      <text x={440} y={236} textAnchor="end">
        corner
      </text>
    </svg>
  )
}

const Grain = () => {
  const engine = useEngine()
  const canvas = useRef<HTMLCanvasElement>(null)
  const grain = read(engine.look, "film.grain")
  const frame = engine.frame()
  useEffect(() => {
    const target = canvas.current
    const context = target?.getContext("2d")
    if (target === null || context === null || context === undefined) {
      return
    }
    const image = context.createImageData(target.width, target.height)
    for (let index = 0; index < target.width * target.height; index += 1) {
      const seed = Math.sin(index * 12.9898 + frame * 78.233) * 43758.5453
      const noise = seed - Math.floor(seed) - 0.5
      const base = 0.18 + ((index % target.width) / target.width) * 0.5
      const value = Math.round(
        255 *
          Math.min(
            1,
            Math.max(
              0,
              base + noise * grain * 2 * (0.25 + 0.75 * Math.sqrt(base)),
            ),
          ),
      )
      image.data.set([value, value, value, 255], index * 4)
    }
    context.putImageData(image, 0, 0)
  }, [grain, frame])
  return (
    <canvas
      ref={canvas}
      width={420}
      height={200}
      style={{
        width: "100%",
        height: "100%",
        imageRendering: "pixelated",
        borderRadius: 6,
      }}
    />
  )
}

export const DevelopView = () => (
  <div className="develop">
    <Plot
      title="Circle of confusion"
      detail={
        <>
          blur <Scrub name="lens.blur" /> · |1 − focus / depth|
        </>
      }
    >
      <CocPlot />
    </Plot>
    <Plot
      title="Gather"
      detail={
        <>
          <Scrub name="lens.samples" /> taps on a golden-angle spiral
        </>
      }
    >
      <Spiral />
    </Plot>
    <Plot
      title="Bloom"
      detail={
        <>
          over <Scrub name="film.threshold" />, six dual-filter levels, ×{" "}
          <Scrub name="film.bloom" />
        </>
      }
    >
      <div className="node-note" style={{ fontSize: 13, lineHeight: 1.7 }}>
        The depth of field result is exposed, everything above the threshold is
        kept, halved six times and summed back up, so the caret and the bubbles
        carry a little light into the glass around them.
      </div>
    </Plot>
    <Plot
      title="Shoulder"
      detail={
        <>
          exposure <Scrub name="film.exposure" /> · knee{" "}
          <Scrub name="film.shoulder" />
        </>
      }
    >
      <Shoulder />
    </Plot>
    <Plot
      title="Vignette"
      detail={
        <>
          <Scrub name="film.vignette" />
        </>
      }
    >
      <Vignette />
    </Plot>
    <Plot
      title="Grain"
      detail={
        <>
          <Scrub name="film.grain" /> · seeded by the frame, so a render is the
          same every time
        </>
      }
    >
      <Grain />
    </Plot>
  </div>
)
