import type { ComponentType } from "react"
import type { EditorId } from "@/studio/layout"
import { useEngine } from "@/studio/context"
import { DevelopView } from "@/studio/DevelopPage"
import { Inspector } from "@/studio/Inspector"
import { PlayButton, ScoreCaption, ScoreView } from "@/studio/ScorePage"
import { ShaderView } from "@/studio/ShaderPage"
import { LensView, SceneView } from "@/studio/StagePage"
import { Timeline, Transport } from "@/studio/Timeline"
import { TwinCaption, TwinView } from "@/studio/TwinPage"

export interface Editor {
  readonly name: string
  readonly flush: boolean
  readonly Body: ComponentType
  readonly Caption?: ComponentType
  readonly Tools?: ComponentType
}

const FrameCaption = () => <>frame {useEngine().frame()}</>

const LensCaption = () => {
  const engine = useEngine()
  return (
    <>
      {engine.shot.beat} · frame {engine.frame()}
    </>
  )
}

const ShaderCaption = () => <>the window&apos;s material</>

const DevelopCaption = () => <>the film pass after the lens</>

export const EDITORS: Readonly<Record<EditorId, Editor>> = {
  scene: {
    name: "Scene",
    flush: true,
    Body: SceneView,
    Caption: FrameCaption,
  },
  lens: { name: "Lens", flush: true, Body: LensView, Caption: LensCaption },
  camera: {
    name: "Film camera",
    flush: false,
    Body: Inspector,
    Caption: FrameCaption,
  },
  timeline: {
    name: "Timeline",
    flush: false,
    Body: Timeline,
    Tools: Transport,
  },
  twin: { name: "Twin", flush: false, Body: TwinView, Caption: TwinCaption },
  shader: {
    name: "Shader",
    flush: false,
    Body: ShaderView,
    Caption: ShaderCaption,
  },
  develop: {
    name: "Develop",
    flush: false,
    Body: DevelopView,
    Caption: DevelopCaption,
  },
  score: {
    name: "Score",
    flush: false,
    Body: ScoreView,
    Caption: ScoreCaption,
    Tools: PlayButton,
  },
}
