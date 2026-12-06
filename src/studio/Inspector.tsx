import { useRef, useState, type PointerEvent, type ReactNode } from "react"
import { frameCount, verticalFov } from "@/film/clock"
import { lookParam, read, withValue, type LookKey } from "@/film/look"
import { TARGET_LUFS } from "@/film/score"
import { useEngine } from "@/studio/context"

const number = (value: number, digits: number) =>
  value
    .toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
    .replace("-", "−")

const digitsOf = (step: number) =>
  Math.max(0, Math.ceil(-Math.log10(step) - 1e-9))

export const Scrub = ({
  name,
  format,
}: {
  readonly name: LookKey
  readonly format?: (value: number) => string
}) => {
  const engine = useEngine()
  const param = lookParam(name)
  const value = read(engine.look, name)
  const [editing, setEditing] = useState(false)
  const origin = useRef<{ x: number; value: number } | undefined>(undefined)
  const commit = (next: number) => {
    const bounded = Math.min(
      param.max,
      Math.max(param.min, Math.round(next / param.step) * param.step),
    )
    engine.setLook(withValue(engine.look, name, bounded))
  }
  const down = (event: PointerEvent<HTMLSpanElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    origin.current = { x: event.clientX, value }
  }
  const move = (event: PointerEvent<HTMLSpanElement>) => {
    const start = origin.current
    if (start !== undefined) {
      const fine = event.shiftKey ? 0.1 : 1
      commit(start.value + (event.clientX - start.x) * param.step * fine)
    }
  }
  const up = () => {
    origin.current = undefined
  }
  if (editing) {
    return (
      <span className="scrub">
        <input
          autoFocus
          defaultValue={String(value)}
          onBlur={(event) => {
            const parsed = Number(event.currentTarget.value)
            if (Number.isFinite(parsed)) {
              commit(parsed)
            }
            setEditing(false)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") {
              event.currentTarget.blur()
            }
          }}
        />
      </span>
    )
  }
  return (
    <span
      className="scrub row-value"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onDoubleClick={() => setEditing(true)}
      title={`${param.label}: drag, shift-drag for fine, double-click to type`}
    >
      {format === undefined
        ? `${number(value, digitsOf(param.step))}${param.unit === "" ? "" : ` ${param.unit}`}`
        : format(value)}
    </span>
  )
}

const Row = ({
  label,
  children,
}: {
  readonly label: string
  readonly children: ReactNode
}) => (
  <div className="row">
    <span className="row-label">{label}</span>
    {children}
  </div>
)

const Driven = ({ children }: { readonly children: ReactNode }) => (
  <span className="row-value">
    <span className="driven">ƒ</span>
    {children}
  </span>
)

export const Inspector = () => {
  const engine = useEngine()
  const shot = engine.shot
  const camera = shot.camera
  const blur = read(engine.look, "lens.blur")
  const inFocus =
    blur > 0 ? 100 / (engine.film.output.height * blur * camera.aperture) : 100
  const score = engine.score
  return (
    <div className="panel inspector">
      <div className="inspector-head">
        Film camera <span>· frame {engine.frame()}</span>
      </div>
      <div className="section">
        <h3>Lens</h3>
        <Row label="Focal length">
          <Driven>{number(camera.focal, 1)} mm</Driven>
        </Row>
        <Row label="Field of view">
          <Driven>{number(verticalFov(camera.focal), 1)}°</Driven>
        </Row>
        <Row label="Distance">
          <Driven>{number(camera.distance, 0)} pt</Driven>
        </Row>
        <Row label="Elevation">
          <Driven>{number(camera.elevation, 1)}°</Driven>
        </Row>
        <Row label="Azimuth">
          <Driven>{number(camera.azimuth, 1)}°</Driven>
        </Row>
        <Row label="Roll">
          <Driven>{number(camera.roll, 1)}°</Driven>
        </Row>
      </div>
      <div className="section">
        <h3>Depth of field</h3>
        <Row label="Focus distance">
          <Driven>{number(camera.focus, 0)} pt</Driven>
        </Row>
        <Row label="Blur">
          <Scrub name="lens.blur" />
        </Row>
        <Row label="Aperture">
          <Driven>× {number(camera.aperture, 2)}</Driven>
        </Row>
        <Row label="In focus">
          <span className="row-value">± {number(inFocus, 1)}%</span>
        </Row>
        <Row label="Max blur">
          <Scrub
            name="lens.maxBlur"
            format={(value) => `${number(value * 100, 1)}% of frame`}
          />
        </Row>
        <Row label="Samples">
          <Scrub
            name="lens.samples"
            format={(value) => `${value} · golden-angle spiral`}
          />
        </Row>
      </div>
      <div className="section">
        <h3>Film</h3>
        <Row label="Exposure">
          <Scrub name="film.exposure" />
        </Row>
        <Row label="Stop">
          <Driven>{number(Math.log2(camera.exposure), 2)} EV</Driven>
        </Row>
        <Row label="Bloom">
          <Scrub name="film.bloom" />
        </Row>
        <Row label="Shoulder">
          <Scrub
            name="film.shoulder"
            format={(value) => `knee ${number(value, 2)}`}
          />
        </Row>
        <Row label="Vignette">
          <Scrub name="film.vignette" />
        </Row>
        <Row label="Grain">
          <Scrub name="film.grain" />
        </Row>
        <Row label="Output">
          <span className="row-value">
            {engine.film.output.width} × {engine.film.output.height} ·{" "}
            {engine.film.fps} fps
          </span>
        </Row>
      </div>
      <div className="section">
        <h3>Scene</h3>
        <Row label="Window">
          <span className="row-value">
            Outer desktop app · take {engine.take.name}
          </span>
        </Row>
        <Row label="Frames">
          <span className="row-value">
            {engine.take.clip === undefined
              ? `${engine.take.take.keys.length} keys`
              : `${engine.take.clip.frames} recorded`}{" "}
            · {frameCount(engine.film.duration, engine.film.fps)} filmed
          </span>
        </Row>
        <Row label="Score">
          <span className="row-value">
            {engine.film.scored
              ? `synthesised · ${score === undefined ? TARGET_LUFS : number(score.loudness, 1)} LUFS`
              : "silent loop"}
          </span>
        </Row>
      </div>
      <div className="inspector-foot">
        <span className="driven">ƒ</span>driven by <code>shotAt(t)</code> in
        timeline.ts.
        <br />
        No keyframes anywhere in the film.
      </div>
    </div>
  )
}
