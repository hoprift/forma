/**
 * All node types of the generator system and a compact catalog for the editor and for agents.
 */
import type { NodeDef, Socket } from "./kit"
import { basicNodes } from "./defs/basic"
import { buildingNodes } from "./defs/building"
import { vehicleNodes } from "./defs/vehicle"
import { vegetationNodes } from "./defs/vegetation"
import { infrastructureNodes } from "./defs/infrastructure"
import {terrainNodes} from "./defs/terrain"
import { detailNodes } from "./defs/details"

export const NODES: Record<string, NodeDef> = Object.assign(Object.create(null), basicNodes, buildingNodes, vehicleNodes, vegetationNodes, infrastructureNodes, detailNodes, terrainNodes)
export const CATEGORY_ORDER = ["input", "math", "primitive", "geometry", "points", "component", "building", "vehicle", "vegetation", "infrastructure", "detail", "output"] as const
export const CATEGORY_LABELS: Record<string, string> = {
    input: "Eingaben",
    math: "Mathe",
    primitive: "Grundkörper",
    geometry: "Geometrie",
    points: "Punkte",
    component: "Komponenten",
    building: "Gebäude",
    vehicle: "Fahrzeuge",
    vegetation: "Vegetation",
    infrastructure: "Straße & Infrastruktur",
    detail: "Details",
    output: "Ausgabe",
}

/** "name:type=default" — the token-efficient signature agents read. */
export function socketSig(name: string, s: Socket) {
    const t = s.t === "enum" ? (s.opts ?? []).join("|") : s.t + (s.multi ? "[]" : "")
    const d = s.d === undefined || s.d === "" ? "" : "=" + (Array.isArray(s.d) ? s.d.join(",") : String(s.d))
    return name + ":" + t + d
}
export type CatalogEntry = {
    type: string
    cat: string
    label: string
    doc: string
    in: Record<string, Socket>
    out: Record<string, string>
    fresh?: boolean
    open?: boolean
}
export function catalog(): CatalogEntry[] {
    return Object.entries(NODES)
        .sort((a, b) => CATEGORY_ORDER.indexOf(a[1].cat) - CATEGORY_ORDER.indexOf(b[1].cat))
        .map(([type, d]) => ({ type, cat: d.cat, label: d.label, doc: d.doc, in: d.in, out: d.out, ...(d.fresh ? { fresh: true } : {}), ...(d.open ? { open: true } : {}) }))
}
/** One line per node type: "type(in...) -> out: doc". */
export function compactCatalog(cat?: string) {
    return catalog()
        .filter((e) => !cat || e.cat === cat)
        .map((e) => `${e.type}(${Object.entries(e.in).map(([k, s]) => socketSig(k, s)).join(" ")}) -> ${Object.entries(e.out).map(([k, t]) => k + ":" + t).join(" ")}: ${e.doc}`)
}
