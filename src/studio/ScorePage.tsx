import { useMemo } from "react"
import { VOICES, TARGET_LUFS, waveformPeaks } from "@/film/score"
import { useEngine } from "@/studio/context"

const WIDTH = 1600
const HEIGHT = 360

export const ScorePage = () => {
  const engine = useEngine()
  const score = engine.score
  const peaks = useMemo(
    () => (score === undefined ? [] : waveformPeaks(score.buffer, 1200)),
    [score],
  )
  const duration = engine.film.duration
  const x = (time: number) => (time / duration) * WIDTH
  return (
    <div className="score">
      <div className="panel">
        <div className="panel-label">
          The score{" "}
          <span>
            · synthesised in an OfflineAudioContext ·{" "}
            {score === undefined
              ? "rendering"
              : `${score.loudness.toFixed(1)} LUFS (target ${TARGET_LUFS}), peak ${score.peak.toFixed(1)} dBFS`}
          </span>
        </div>
        <div className="transport">
          <button type="button" onClick={() => engine.toggle()}>
            {engine.playing ? "Pause" : "Play"}
          </button>
        </div>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          style={{ width: "100%", height: "calc(100% - 10px)" }}
          onPointerDown={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect()
            engine.seek(
              ((event.clientX - bounds.left) / bounds.width) * duration,
            )
          }}
        >
          {engine.film.beats.map((beat) => (
            <g key={beat.name}>
              <line
                x1={x(beat.at)}
                x2={x(beat.at)}
                y1={0}
                y2={HEIGHT}
                stroke="#18181b"
              />
              <text x={x(beat.at) + 6} y={HEIGHT - 8}>
                {beat.name}
              </text>
            </g>
          ))}
          {peaks.map((peak, index) => {
            const extent = Math.min(1, peak) * (HEIGHT / 2 - 24)
            const at = (index / peaks.length) * WIDTH
            return (
              <line
                key={index}
                x1={at}
                x2={at}
                y1={HEIGHT / 2 - extent}
                y2={HEIGHT / 2 + extent}
                stroke="#8f8b84"
                strokeWidth={1.2}
              />
            )
          })}
          <line
            x1={x(engine.time)}
            x2={x(engine.time)}
            y1={0}
            y2={HEIGHT}
            stroke="var(--accent)"
            strokeWidth={2}
          />
        </svg>
      </div>
      <div className="panel" style={{ paddingTop: 22 }}>
        <div className="voices">
          {VOICES.map((voice) => (
            <div key={voice.name} className="voice">
              <b>{voice.name}</b>
              <span>{voice.detail}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
