import { createContext, useContext, useSyncExternalStore } from "react"
import type { Engine } from "@/studio/engine"

export const EngineContext = createContext<Engine | undefined>(undefined)

export const useEngine = () => {
  const engine = useContext(EngineContext)
  if (engine === undefined) {
    throw new Error("The studio engine is not ready")
  }
  useSyncExternalStore(engine.subscribe, engine.snapshot)
  return engine
}
