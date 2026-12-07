import { useMemo } from "react"
import { TARGET_LUFS, waveformPeaks } from "@/film/score"
import { useEngine } from "@/studio/context"

const WIDTH = 1600
const HEIGHT = 360

export const ScoreView = () => {
  const engine = useEngine()
  const score = engine.score
  const peaks = useMemo(
    () => (score === undefined ? [] : waveformPeaks(score.buffer, 1200)),
    [score],
  )
  const duration = engine.film.duration
  const voices = engine.entry.score?.voices ?? []
  const x = (time: number) => (time / duration) * WIDTH
  return (
    <div className="score">
      <div className="card score-card">
        <div className="score-wave">
          <svg
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            onPointerDown={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect()
              engine.seek(
                ((event.clientX - bounds.left) / bounds.width) * duration,
              )
            }}
          >
            {engine.film.beats.map((beat) => (
              <line
                key={`${beat.name}-${beat.at}`}
                x1={x(beat.at)}
                x2={x(beat.at)}
                y1={0}
                y2={HEIGHT}
                stroke="rgb(235 235 235 / 5%)"
              />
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
                  stroke="#a4a4a4"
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
          {engine.film.beats.map((beat) => (
            <span
              key={`${beat.name}-${beat.at}`}
              className="score-beat"
              style={{ left: `${(beat.at / duration) * 100}%` }}
            >
              {beat.name}
            </span>
          ))}
        </div>
      </div>
      {voices.length === 0 ? null : (
        <div className="card voices">
          {voices.map((voice) => (
            <div key={voice.name} className="voice">
              <b>{voice.name}</b>
              <span>{voice.detail}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export const ScoreCaption = () => {
  const engine = useEngine()
  const score = engine.score
  if (engine.entry.score === undefined) {
    return <>this film is silent</>
  }
  return (
    <>
      synthesised in an OfflineAudioContext ·{" "}
      {score === undefined
        ? "rendering"
        : `${score.loudness.toFixed(1)} LUFS (target ${TARGET_LUFS}), peak ${score.peak.toFixed(1)} dBFS`}
    </>
  )
}

export const PlayButton = () => {
  const engine = useEngine()
  return (
    <button
      type="button"
      className="play-button"
      onClick={() => engine.toggle()}
    >
      {engine.playing ? "Pause" : "Play"}
    </button>
  )
}
