const SENSOR_HEIGHT_MM = 20.25

export const timeOfFrame = (frame: number, fps: number) => frame / fps

export const frameCount = (duration: number, fps: number) =>
  Math.round(duration * fps)

export const frameOfTime = (time: number, fps: number, duration: number) =>
  Math.min(
    frameCount(duration, fps) - 1,
    Math.max(0, Math.floor(time * fps + 1e-6)),
  )

export const verticalFov = (focalMm: number) =>
  (2 * Math.atan(SENSOR_HEIGHT_MM / 2 / focalMm) * 180) / Math.PI

export const timecode = (time: number, fps: number) => {
  const seconds = Math.floor(time)
  const frames = Math.floor((time - seconds) * fps + 1e-6)
  return `${String(seconds).padStart(2, "0")}:${String(frames).padStart(2, "0")}`
}
