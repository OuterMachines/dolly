import { Vector3 } from "three"
import type { Anchors } from "@/stage/gizmos"
import { useEngine } from "@/studio/context"
import { Inspector } from "@/studio/Inspector"
import { Timeline } from "@/studio/Timeline"
import { Viewport } from "@/studio/Viewport"

interface Callout {
  readonly anchor: keyof Anchors
  readonly title: string
  readonly detail: string
  readonly dx: number
  readonly dy: number
  readonly accent: boolean
}

const Axes = () => {
  const engine = useEngine()
  const camera = engine.viewCamera
  const axis = (direction: Vector3) => {
    const view = direction.clone().transformDirection(camera.matrixWorldInverse)
    return { x: 22 + view.x * 16, y: 22 - view.y * 16 }
  }
  const ends = [
    { name: "x", colour: "#e5675c", point: axis(new Vector3(1, 0, 0)) },
    { name: "y", colour: "#7fc46b", point: axis(new Vector3(0, 1, 0)) },
    { name: "z", colour: "#69b1ff", point: axis(new Vector3(0, 0, 1)) },
  ]
  return (
    <svg className="axes" viewBox="0 0 44 44">
      {ends.map((end) => (
        <g key={end.name}>
          <line
            x1={22}
            y1={22}
            x2={end.point.x}
            y2={end.point.y}
            stroke={end.colour}
            strokeWidth={1.2}
          />
          <text
            x={end.point.x + (end.point.x - 22) * 0.25}
            y={end.point.y + (end.point.y - 22) * 0.25 + 3}
            fontSize={7}
            fill={end.colour}
            textAnchor="middle"
            fontFamily="var(--mono)"
          >
            {end.name}
          </text>
        </g>
      ))}
    </svg>
  )
}

const Callouts = () => {
  const engine = useEngine()
  const anchors = engine.gizmos.anchors
  const camera = engine.shot.camera
  const take = engine.take.take
  const callouts: ReadonlyArray<Callout> = [
    {
      anchor: "camera",
      title: "Film camera",
      detail: `${camera.focal.toFixed(1)} mm · ${Math.round(camera.distance).toLocaleString("en-US")} pt out`,
      dx: 140,
      dy: -60,
      accent: true,
    },
    {
      anchor: "light",
      title: "Key light",
      detail: "a Gaussian pool in the shader",
      dx: 140,
      dy: 46,
      accent: false,
    },
    {
      anchor: "surface",
      title: "Surface",
      detail: "shadow and falloff in-shader",
      dx: -40,
      dy: -64,
      accent: false,
    },
    {
      anchor: "tick",
      title: "Tick 1",
      detail: `${Math.round(engine.film.cameraAt(engine.film.points[0] ?? 0).distance)} pt off the glass`,
      dx: -150,
      dy: -36,
      accent: false,
    },
    {
      anchor: "frame",
      title: "Frame",
      detail: "what the lens sees",
      dx: 70,
      dy: -50,
      accent: false,
    },
    {
      anchor: "focus",
      title: "Focus",
      detail: "moves with the shot",
      dx: -120,
      dy: 40,
      accent: false,
    },
    {
      anchor: "window",
      title: "Window",
      detail: `the real Outer app · ${take.window.width} × ${take.window.height} pt`,
      dx: 70,
      dy: 64,
      accent: false,
    },
  ]
  const placed = callouts.map((callout) => ({
    callout,
    at: engine.project(anchors[callout.anchor]),
  }))
  return (
    <div className="overlay">
      <svg>
        {placed
          .filter((entry) => entry.at.visible)
          .map(({ callout, at }) => (
            <g key={callout.title}>
              <line
                x1={at.x}
                y1={at.y}
                x2={at.x + callout.dx}
                y2={at.y + callout.dy}
                stroke={callout.accent ? "var(--accent)" : "#77777e"}
                strokeWidth={0.8}
              />
              <circle
                cx={at.x}
                cy={at.y}
                r={2.5}
                fill={callout.accent ? "var(--accent)" : "#d8d8dc"}
              />
            </g>
          ))}
      </svg>
      {placed
        .filter((entry) => entry.at.visible)
        .map(({ callout, at }) => (
          <div
            key={callout.title}
            className="callout"
            style={{
              left: at.x + callout.dx + (callout.dx < 0 ? -8 : 8),
              top: at.y + callout.dy + 6,
              transform:
                callout.dx < 0
                  ? "translate(-100%, -100%)"
                  : "translate(0, -100%)",
              textAlign: callout.dx < 0 ? "right" : "left",
            }}
          >
            <div
              className="callout-title"
              data-tone={callout.accent ? "accent" : "plain"}
            >
              {callout.title}
            </div>
            <div className="callout-detail">{callout.detail}</div>
          </div>
        ))}
    </div>
  )
}

export const StagePage = () => {
  const engine = useEngine()
  return (
    <div className="layout-stage">
      <div className="panel">
        <div className="panel-label">
          Scene <span>· frame {engine.frame()}</span>
        </div>
        <Viewport mode="scene" />
        <Callouts />
        <Axes />
      </div>
      <Inspector />
      <Timeline />
    </div>
  )
}

export const LensPage = () => {
  const engine = useEngine()
  return (
    <div className="layout-stage">
      <div className="panel">
        <div className="panel-label">
          Through the lens{" "}
          <span>
            · {engine.shot.beat} · frame {engine.frame()}
          </span>
        </div>
        <Viewport mode="lens" />
      </div>
      <Inspector />
      <Timeline />
    </div>
  )
}
