import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { timecode } from "@/film/clock"
import { read } from "@/film/look"
import { waveformPeaks } from "@/film/score"
import { useEngine } from "@/studio/context"

const LEFT = 96
const RIGHT = 22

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
    points: 62,
    cursor: 92,
    segments: caret === undefined ? 92 : 122,
    curve: caret === undefined ? 124 : 154,
    score: height - 62,
  }
  const labels: ReadonlyArray<readonly [string, number]> = [
    [caret === undefined ? "EVENTS" : "TICKS", rows.points],
    ...(caret === undefined ? [] : [["CURSOR", rows.cursor] as const]),
    [caret === undefined ? "MOMENTS" : "KEYS", rows.segments],
    [film.curve.label, rows.curve],
    ...(film.scored ? [["SCORE", rows.score] as const] : []),
  ]
  const step = duration > 20 ? 4 : duration > 8 ? 2 : 1
  const seekTo = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    engine.seek(((event.clientX - bounds.left - LEFT) / span) * duration)
  }

  return (
    <div className="panel timeline" ref={element}>
      <div className="transport">
        <span>{timecode(engine.time, film.fps)}</span>
        <button type="button" onClick={() => engine.step(-1)}>
          ‹
        </button>
        <button type="button" onClick={() => engine.toggle()}>
          {engine.playing ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={() => engine.step(1)}>
          ›
        </button>
      </div>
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
        <text
          x={22}
          y={26}
          className="track-label"
          style={{ fill: "var(--ink)" }}
        >
          TIMELINE
        </text>
        {Array.from(
          { length: Math.floor(duration / step) + 1 },
          (_, index) => index * step,
        ).map((second) => (
          <text key={second} x={x(second)} y={26} textAnchor="middle">
            {second}s
          </text>
        ))}
        {film.beats.map((beat) => (
          <g key={`${beat.name}-${beat.at}`}>
            <line
              x1={x(beat.at)}
              x2={x(beat.at)}
              y1={40}
              y2={height - 26}
              stroke="#17171a"
            />
            <text x={x(beat.at) + 5} y={height - 12} className="beat-label">
              {beat.name}
            </text>
          </g>
        ))}
        {labels.map(([label, y]) => (
          <text key={label} x={22} y={y + 4} className="track-label">
            {label}
          </text>
        ))}
        {film.points.map((point) => (
          <circle
            key={point}
            cx={x(point)}
            cy={rows.points}
            r={3}
            fill="#e7e7ea"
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
                fill={index % 2 === 0 ? "#18181c" : "#1d1d22"}
              />
              <text
                x={x(segment.at) + 6}
                y={rows.segments + 4}
                style={{ fill: "var(--muted)" }}
              >
                {segment.key}
              </text>
            </g>
          )
        })}
        <polyline
          fill="none"
          stroke="#cfcfd4"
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
              stroke="#8f8b84"
              strokeWidth={Math.max(1, span / peaks.length)}
            />
          )
        })}
        <line
          x1={x(engine.time)}
          x2={x(engine.time)}
          y1={34}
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
        <text x={x(engine.time)} y={26} textAnchor="middle" className="now">
          {engine.time.toFixed(2)}s
        </text>
      </svg>
    </div>
  )
}
