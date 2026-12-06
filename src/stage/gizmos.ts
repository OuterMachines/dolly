import {
  BufferGeometry,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineLoop,
  LineSegments,
  Points,
  PointsMaterial,
  Vector3,
  type PerspectiveCamera,
} from "three"
import type { Film, Shot } from "@/film/shot"
import type { Vec3 } from "@/film/math"

const ACCENT = new Color(0.16, 0.42, 1).multiplyScalar(0.55)
const WARM = new Color(0.95, 0.86, 0.62).multiplyScalar(0.45)
const QUIET = new Color(0.5, 0.5, 0.52).multiplyScalar(0.25)
const GRID = new Color(0.4, 0.4, 0.42).multiplyScalar(0.045)

const geometryOf = (points: ReadonlyArray<Vector3>) =>
  new BufferGeometry().setFromPoints([...points])

const circle = (centre: Vector3, radius: number, segments = 96) =>
  Array.from({ length: segments }, (_, index) => {
    const angle = (index / segments) * Math.PI * 2
    return new Vector3(
      centre.x + Math.cos(angle) * radius,
      centre.y + Math.sin(angle) * radius,
      centre.z,
    )
  })

const vector = (point: Vec3) => new Vector3(point[0], point[1], point[2])

const replace = (line: Line, points: ReadonlyArray<Vector3>) => {
  line.geometry.dispose()
  line.geometry = geometryOf(points)
  line.computeLineDistances()
}

export interface Anchors {
  readonly camera: Vector3
  readonly light: Vector3
  readonly surface: Vector3
  readonly tick: Vector3
  readonly frame: Vector3
  readonly focus: Vector3
  readonly window: Vector3
}

export class Gizmos {
  readonly group = new Group()
  private readonly frustum = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({ color: ACCENT }),
  )
  private readonly frame = new LineLoop(
    new BufferGeometry(),
    new LineDashedMaterial({ color: ACCENT, dashSize: 14, gapSize: 10 }),
  )
  private readonly focusRing = new LineLoop(
    new BufferGeometry(),
    new LineDashedMaterial({ color: WARM, dashSize: 10, gapSize: 8 }),
  )
  private readonly lightRing = new LineLoop(
    new BufferGeometry(),
    new LineBasicMaterial({ color: WARM }),
  )
  private readonly lightDrop = new Line(
    new BufferGeometry(),
    new LineDashedMaterial({ color: WARM, dashSize: 8, gapSize: 8 }),
  )
  private readonly target = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({ color: WARM }),
  )
  private readonly path = new Points(
    new BufferGeometry(),
    new PointsMaterial({ color: QUIET, size: 2, sizeAttenuation: false }),
  )
  private readonly ticks = new Points(
    new BufferGeometry(),
    new PointsMaterial({ color: WARM, size: 5, sizeAttenuation: false }),
  )
  private pathOf: Film | undefined
  anchors: Anchors = {
    camera: new Vector3(),
    light: new Vector3(),
    surface: new Vector3(),
    tick: new Vector3(),
    frame: new Vector3(),
    focus: new Vector3(),
    window: new Vector3(),
  }

  constructor() {
    const grid: Array<Vector3> = []
    const extent = 6000
    for (let line = -extent; line <= extent; line += 200) {
      grid.push(new Vector3(line, -extent, 0.5), new Vector3(line, extent, 0.5))
      grid.push(new Vector3(-extent, line, 0.5), new Vector3(extent, line, 0.5))
    }
    const floor = new LineSegments(
      geometryOf(grid),
      new LineBasicMaterial({ color: GRID }),
    )
    this.group.add(
      floor,
      this.frustum,
      this.frame,
      this.focusRing,
      this.lightRing,
      this.lightDrop,
      this.target,
      this.path,
      this.ticks,
    )
  }

  update(
    shot: Shot,
    film: Film,
    filmCamera: PerspectiveCamera,
    light: Vec3,
    lift: number,
  ) {
    if (this.pathOf !== film) {
      this.pathOf = film
      const samples = Array.from({ length: 25 * 24 }, (_, index) =>
        vector(film.cameraAt(index / 24).position),
      )
      this.path.geometry.dispose()
      this.path.geometry = geometryOf(samples)
      this.ticks.geometry.dispose()
      this.ticks.geometry = geometryOf(
        film.points.map((tick) => vector(film.cameraAt(tick).position)),
      )
    }

    const position = filmCamera.position.clone()
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([x, y]) => {
      const direction = new Vector3(x, y, 0.5)
        .unproject(filmCamera)
        .sub(position)
        .normalize()
      const travel = (lift - position.z) / direction.z
      return position
        .clone()
        .add(
          direction.multiplyScalar(travel > 0 ? travel : shot.camera.distance),
        )
    })
    const body = corners.map((corner) =>
      position.clone().lerp(corner, Math.min(0.06, 60 / shot.camera.distance)),
    )
    const frustumPoints = corners.flatMap((corner, index) => [
      position,
      corner,
      body[index] ?? position,
      body[(index + 1) % 4] ?? position,
    ])
    this.frustum.geometry.dispose()
    this.frustum.geometry = geometryOf(frustumPoints)
    replace(this.frame, corners)

    const target = vector(shot.camera.target)
    const ringRadius = Math.max(4, shot.camera.distance * 0.16)
    replace(this.focusRing, circle(target, ringRadius))
    const cross = ringRadius * 0.12
    this.target.geometry.dispose()
    this.target.geometry = geometryOf(
      [0, 1, 2].flatMap((spoke) => {
        const angle = (spoke / 3) * Math.PI
        const offset = new Vector3(
          Math.cos(angle) * cross,
          Math.sin(angle) * cross,
          0,
        )
        return [target.clone().add(offset), target.clone().sub(offset)]
      }),
    )

    const lightPoint = vector(light)
    replace(
      this.lightRing,
      circle(lightPoint, Math.max(40, lightPoint.z * 0.035)),
    )
    replace(this.lightDrop, [
      lightPoint,
      new Vector3(lightPoint.x, lightPoint.y, lift),
    ])

    const tickOne = vector(film.cameraAt(film.points[0] ?? 0).position)
    this.anchors = {
      camera: position,
      light: lightPoint,
      surface: new Vector3(-film.width * 0.44, film.height * 0.34, 0),
      tick: tickOne,
      frame: corners[1]?.clone().lerp(corners[2] ?? position, 0.35) ?? target,
      focus: target
        .clone()
        .add(new Vector3(-ringRadius * 0.7, -ringRadius * 0.7, 0)),
      window: new Vector3(film.width * 0.18, -film.height * 0.5, lift),
    }
  }
}
