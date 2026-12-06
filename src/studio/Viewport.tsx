import { useEffect, useRef } from "react"
import type { ViewMode } from "@/studio/engine"
import { useEngine } from "@/studio/context"

export const Viewport = ({ mode }: { readonly mode: ViewMode }) => {
  const engine = useEngine()
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = host.current
    if (element === null) {
      return undefined
    }
    engine.attach(element, mode)
    const observer = new ResizeObserver(() => engine.seek(engine.time))
    observer.observe(element)
    return () => {
      observer.disconnect()
      engine.detach(element)
    }
  }, [engine, mode])
  return <div className="viewport" data-mode={mode} ref={host} />
}
