/**
 * Entry point. /render is the headless render page used by the CLI, MCP and benchmark (preview, contact sheets and
 * scene previews); every other path mounts Forma Studio (src/editor/App.tsx).
 */
import { createRoot } from "react-dom/client"
import { preview, contactSheet, labeledSheet, visualDiff } from "./render"
import "@fontsource-variable/inter"
import "@fontsource/ibm-plex-mono/400.css"
import "./style.css"
import "./lab.css"
import { ready } from "./quality"
import { App } from "./src/editor/App"

if (location.pathname === "/render")
    ready.then(async () => {
        const { scenePreview } = await import("./src/scenes/preview")
        Object.assign(window, { preview, contactSheet, labeledSheet, visualDiff, scenePreview })
    })
else createRoot(document.getElementById("root")!).render(<App />)
