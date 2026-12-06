import "@fontsource-variable/geist/index.css"
import "@fontsource-variable/geist-mono/index.css"
import "@/studio/studio.css"
import { createRoot } from "react-dom/client"
import { Studio } from "@/studio/Studio"

const root = document.getElementById("root")
if (root !== null) {
  createRoot(root).render(<Studio />)
}
