import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { timecode } from "@/film/clock"
import { read } from "@/film/look"
import { waveformPeaks } from "@/film/score"
import { useEngine } from "@/studio/context"

const LEFT = 96
const RIGHT = 22
const LABEL_FONT = "11px Geist, system-ui, sans-serif"

const sentenceCase = (label: string) =>
  label.charAt(0).toUpperCase() + label.slice(1).toLowerCase()

const measure = document.createElement("canvas").getContext("2d")

const fitted = (label: string, room: number) => {
  if (measure === null) {
    return label
  }
  measure.font = LABEL_FONT
  if (measure.measureText(label).width <= room) {
    return label
  }
  for (let length = label.length - 1; length >= 3; length -= 1) {
    const shortened = `${label.slice(0, length).trimEnd()}…`
    if (measure.measureText(shortened).width <= room) {
      return shortened
    }
  }
  return ""
}

const useSize = () => {
  const element = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ width: 800, height: 250 })
  useEffect(() => {
    const target = element.current
    if (target === null) {
      return undefined
    }
    const observer = new ResizeObserver(() =>
      setSize({ width: target.clientWidth, height: target.clientHeight }),
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  return { element, size }
}

export const Timeline = () => {
  const engine = useEngine()
  const { element, size } = useSize()
  const film = engine.film
  const duration = film.duration
  const width = size.width
  const height = size.height
  const span = width - LEFT - RIGHT
  const x = (time: number) => LEFT + (time / duration) * span
  const hold = read(engine.look, "caret.hold")
  const afterglow = read(engine.look, "caret.afterglow")
  const score = engine.score
  const caret = film.caret

  const cursorRuns = useMemo(() => {
    const runs: Array<readonly [number, number]> = []
    if (caret === undefined) {
      return runs
    }
    let start = -1
    for (let step = 0; step <= duration * 100; step += 1) {
      const time = step / 100
      const lit = caret(time, { hold, afterglow }) > 0.5
      if (lit && start < 0) {
        start = time
      }
      if (!lit && start >= 0) {
        runs.push([start, time])
        start = -1
      }
    }
    return runs
  }, [caret, duration, hold, afterglow])

  const curve = useMemo(() => {
    const samples = Array.from(
      { length: 251 },
      (_, index) => (index / 250) * duration,
    )
    const values = samples.map((time) => film.curve.at(time))
    const low = Math.min(...values)
    const high = Math.max(...values)
    return samples.map(
      (time, index) =>
        [
          time,
          ((values[index] ?? low) - low) / Math.max(high - low, 1e-6),
        ] as const,
    )
  }, [film, duration])

  const peaks = useMemo(
    () => (score === undefined ? [] : waveformPeaks(score.buffer, 600)),
    [score],
  )

  const rows = {
    points: 44,
    cursor: 72,
    segments: caret === undefined ? 72 : 100,
    curve: caret === undefined ? 102 : 130,
    score: height - 54,
  }
  const labels: ReadonlyArray<readonly [string, number]> = [
    [caret === undefined ? "Events" : "Ticks", rows.points],
    ...(caret === undefined ? [] : [["Cursor", rows.cursor] as const]),
    [caret === undefined ? "Moments" : "Keys", rows.segments],
    [sentenceCase(film.curve.label), rows.curve],
    ...(engine.entry.score !== undefined
      ? [["Score", rows.score] as const]
      : []),
  ]
  const step = duration > 20 ? 4 : duration > 8 ? 2 : 1
  const seekTo = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    engine.seek(((event.clientX - bounds.left - LEFT) / span) * duration)
  }

  return (
    <div className="timeline" ref={element}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          seekTo(event)
        }}
        onPointerMove={(event) => {
          if (event.buttons === 1) {
            seekTo(event)
          }
        }}
      >
        {Array.from(
          { length: Math.floor(duration / step) + 1 },
          (_, index) => index * step,
        )
          .filter((second) => Math.abs(x(second) - x(engine.time)) > 32)
          .map((second) => (
            <text key={second} x={x(second)} y={16} textAnchor="middle">
              {second}s
            </text>
          ))}
        {film.beats.map((beat, index) => (
          <g key={`${beat.name}-${beat.at}`}>
            <line
              x1={x(beat.at)}
              x2={x(beat.at)}
              y1={26}
              y2={height - 26}
              stroke="rgb(235 235 235 / 5%)"
            />
            <text x={x(beat.at) + 5} y={height - 12} className="beat-label">
              {fitted(
                beat.name,
                (index + 1 < film.beats.length
                  ? x(film.beats[index + 1]?.at ?? duration)
                  : width - 4) -
                  x(beat.at) -
                  10,
              )}
            </text>
          </g>
        ))}
        {labels.map(([label, y]) => (
          <text key={label} x={20} y={y + 4} className="track-label">
            {label}
          </text>
        ))}
        {film.points.map((point) => (
          <circle
            key={point}
            cx={x(point)}
            cy={rows.points}
            r={3}
            fill="#ebebeb"
          />
        ))}
        {film.accents.map((accent) => (
          <circle
            key={accent}
            cx={x(accent)}
            cy={rows.points}
            r={3}
            fill="var(--accent)"
          />
        ))}
        {cursorRuns.map(([from, to]) => (
          <rect
            key={from}
            x={x(from)}
            y={rows.cursor - 6}
            width={Math.max(1.5, x(to) - x(from))}
            height={12}
            rx={1.5}
            fill="var(--accent)"
            opacity={0.85}
          />
        ))}
        {film.segments.map((segment, index) => {
          const end = film.segments[index + 1]?.at ?? duration
          return (
            <g key={`${segment.key}-${segment.at}`}>
              <rect
                x={x(segment.at) + 1}
                y={rows.segments - 8}
                width={Math.max(1, x(end) - x(segment.at) - 2)}
                height={16}
                rx={3}
                fill={
                  index % 2 === 0
                    ? "rgb(235 235 235 / 4%)"
                    : "rgb(235 235 235 / 7%)"
                }
              />
              <text
                x={x(segment.at) + 6}
                y={rows.segments + 4}
                className="segment-label"
              >
                {fitted(segment.key, x(end) - x(segment.at) - 10)}
              </text>
            </g>
          )
        })}
        <polyline
          fill="none"
          stroke="#cecece"
          strokeWidth={1.2}
          points={curve
            .map(
              ([time, value]) => `${x(time)},${rows.curve + 10 - value * 22}`,
            )
            .join(" ")}
        />
        {peaks.map((peak, index) => {
          const time = (index / peaks.length) * duration
          const extent = Math.min(1, peak * 2.2) * 26
          return (
            <line
              key={index}
              x1={x(time)}
              x2={x(time)}
              y1={rows.score - extent}
              y2={rows.score + extent}
              stroke="#a4a4a4"
              strokeWidth={Math.max(1, span / peaks.length)}
            />
          )
        })}
        <line
          x1={x(engine.time)}
          x2={x(engine.time)}
          y1={22}
          y2={height - 26}
          stroke="var(--accent)"
          strokeWidth={1.5}
        />
        <circle
          cx={x(engine.time)}
          cy={rows.points}
          r={4}
          fill="var(--accent)"
        />
        <text x={x(engine.time)} y={16} textAnchor="middle" className="now">
          {engine.time.toFixed(2)}s
        </text>
      </svg>
    </div>
  )
}

export const Transport = () => {
  const engine = useEngine()
  return (
    <div className="transport">
      <span className="transport-time">
        {timecode(engine.time, engine.film.fps)}
      </span>
      <button
        type="button"
        className="round-button"
        aria-label="Back a frame"
        onClick={() => engine.step(-1)}
      >
        ‹
      </button>
      <button
        type="button"
        className="play-button"
        onClick={() => engine.toggle()}
      >
        {engine.playing ? "Pause" : "Play"}
      </button>
      <button
        type="button"
        className="round-button"
        aria-label="On a frame"
        onClick={() => engine.step(1)}
      >
        ›
      </button>
    </div>
  )
}
