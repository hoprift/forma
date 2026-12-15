/**
 * Asset-level audit: LOD statistics, budget usage, geometry findings and GLB round trip.
 * Shared by the Quality workspace, the report export, CLI and MCP.
 */
import * as T from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import type { Asset } from "../../catalog"
import { build } from "../../model"
import { level, ready, dispose } from "../../quality"
import { glb } from "../../glb"
import { geometryAudit, measure, summarize, type Finding, type GeometryStats } from "./checks"
import { budgetFor, classify, usage, type AssetType, type Budget, type BudgetOverride } from "../core/budgets"

export type RoundTrip = { ok: boolean; bytes: number; triangles: number; expected: number; sizeDelta: number; error?: string }
/** Export to binary glTF, load it back and compare triangle count and bounds. */
export async function roundTrip(a: Asset, lod = 0): Promise<RoundTrip> {
    await ready
    const ref = lod ? level(build(a), lod) : build(a)
    const expected = measure(ref)
    dispose(ref)
    try {
        const data = await glb(a, lod)
        const gltf = await new GLTFLoader().parseAsync(data, "")
        let tris = 0
        const box = new T.Box3()
        gltf.scene.updateMatrixWorld(true)
        gltf.scene.traverse((o) => {
            const mesh = o as T.Mesh
            if (!mesh.isMesh) return
            const g = mesh.geometry
            tris += (g.index ? g.index.count : g.attributes.position.count) / 3
            box.expandByObject(mesh)
            g.dispose()
            ;(mesh.material as T.Material).dispose()
        })
        const size = box.getSize(new T.Vector3()).toArray()
        const sizeDelta = Math.max(...size.map((v, i) => Math.abs(v - expected.size[i])))
        return { ok: tris === expected.triangles && sizeDelta < 0.01, bytes: data.byteLength, triangles: tris, expected: expected.triangles, sizeDelta: +sizeDelta.toFixed(5) }
    } catch (e) {
        return { ok: false, bytes: 0, triangles: 0, expected: expected.triangles, sizeDelta: Infinity, error: String(e) }
    }
}

export type AssetAudit = {
    assetType: AssetType
    budget: Budget
    lods: (GeometryStats & { reduction: number })[]
    usage: ReturnType<typeof usage>
    findings: Finding[]
    lodFindings: Finding[][]
    roundTrip?: RoundTrip
    summary: ReturnType<typeof summarize>
}
export async function auditAsset(
    a: Asset,
    opts: { assetType?: string; budget?: BudgetOverride; roundTrip?: boolean; lods?: number[] } = {}
): Promise<AssetAudit> {
    await ready
    const base = build(a)
    try {
        const s0 = measure(base)
        const assetType = classify({ kind: a.kind, name: a.name, size: s0.size, explicit: opts.assetType })
        const budget = budgetFor(assetType, opts.budget)
        const wanted = opts.lods ?? [0, 1, 2]
        const lods: AssetAudit["lods"] = []
        const lodFindings: Finding[][] = []
        let findings: Finding[] = []
        for (const lod of wanted) {
            const m = lod ? level(base, lod) : base
            const r = geometryAudit(m, { budget, lod })
            if (r.stats) lods.push({ ...r.stats, reduction: lod ? +(1 - r.stats.triangles / s0.triangles).toFixed(3) : 0 })
            if (lod === 0) findings = r.findings
            lodFindings.push(r.findings)
            if (lod) dispose(m)
        }
        const rt = opts.roundTrip === false ? undefined : await roundTrip(a, 0)
        if (rt)
            findings.push({
                id: "gltf",
                title: "GLB round trip",
                severity: rt.ok ? "passed" : "error",
                detail: rt.ok
                    ? rt.triangles + " triangles, " + (rt.bytes / 1024).toFixed(1) + " KiB, bounds within 0.01 m"
                    : rt.error ?? "Reloaded " + rt.triangles + " of " + rt.expected + " triangles, bounds delta " + rt.sizeDelta + " m",
                heuristic: false,
            })
        // Budget findings of the simplified levels are folded into the main list.
        for (const [i, list] of lodFindings.entries()) {
            if (!i) continue
            const b = list.find((f) => f.id === "budget")
            if (b) findings.push({ ...b, id: "budget-lod" + wanted[i] })
        }
        return {
            assetType,
            budget,
            lods,
            usage: usage(
                lods.map((l) => l.triangles),
                budget
            ),
            findings,
            lodFindings,
            roundTrip: rt,
            summary: summarize(findings),
        }
    } finally {
        dispose(base)
    }
}
