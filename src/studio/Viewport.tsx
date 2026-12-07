import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import type { View, ViewMode } from "@/studio/engine"
import { useEngine } from "@/studio/context"

export const SlotContext = createContext("studio")

const ViewContext = createContext<View | undefined>(undefined)

export const useView = () => {
  const view = useContext(ViewContext)
  if (view === undefined) {
    throw new Error("This overlay sits outside a viewport")
  }
  return view
}

export const Viewport = ({
  mode,
  children,
}: {
  readonly mode: ViewMode
  readonly children?: ReactNode
}) => {
  const engine = useEngine()
  const slot = `${useContext(SlotContext)}:${mode}`
  const host = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View | undefined>(undefined)
  useEffect(() => {
    const element = host.current
    if (element === null) {
      return undefined
    }
    const made = engine.attach(element, mode, slot)
    setView(made)
    const observer = new ResizeObserver(() => engine.redraw(made))
    observer.observe(element)
    return () => {
      observer.disconnect()
      engine.detach(made)
      setView(undefined)
    }
  }, [engine, mode, slot])
  return (
    <div className="viewport" data-mode={mode}>
      <div className="viewport-canvas" ref={host} />
      {view === undefined ? null : (
        <ViewContext value={view}>{children}</ViewContext>
      )}
    </div>
  )
}
