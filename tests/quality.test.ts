import assert from "node:assert/strict"
import test from "node:test"
import * as T from "three"
import { preset, type Asset } from "../catalog"
import { build } from "../model"
import { geometryAudit, summarize, type MeshLike } from "../src/quality/checks"
import { auditAsset, roundTrip } from "../src/quality/audit"
import { qualityReportHtml } from "../src/quality/report"
import { buildQualityReport, reportName } from "../src/quality/reportData"
import { budgetFor, classify, usage, DEFAULT_BUDGETS } from "../src/core/budgets"
import {
    RUNTIME_THRESHOLDS,
    barPosition,
    coverage,
    judgeTransitions,
    lodForDistance,
    maskFromRGBA,
    maskIoU,
    orbitRadiusForPivotDistance,
    reduction,
    thresholdError,
} from "../src/quality/lodMath"

/** Non-indexed triangle soup of boxes, like build() produces. shapes = first triangle of each box. */
function boxes(list: { size: [number, number, number]; at: [number, number, number] }[]): MeshLike {
    const parts = list.map(({ size, at }) => new T.BoxGeometry(...size).toNonIndexed().translate(...at))
    const pos: number[] = [],
        nrm: number[] = [],
        shapes: number[] = []
    for (const g of parts) {
        shapes.push(pos.length / 9)
        pos.push(...(g.attributes.position.array as Float32Array))
        nrm.push(...(g.attributes.normal.array as Float32Array))
        g.dispose()
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3))
    geo.setAttribute("normal", new T.Float32BufferAttribute(nrm, 3))
    return { geometry: geo, userData: { shapes } }
}
const find = (r: ReturnType<typeof geometryAudit>, id: string) => {
    const f = r.findings.find((x) => x.id === id)
    assert.ok(f, "finding " + id)
    return f
}

test("audit: floating part is a heuristic warning naming the part", () => {
    const a: Asset = {
        ...preset("assembly"),
        parts: [
            { type: "box", at: [0, 0.5, 0], id: "ground" },
            { type: "box", at: [3, 3, 0], id: "flyer" },
        ],
    }
    const m = build(a)
    const r = geometryAudit(m)
    const f = find(r, "floating")
    assert.equal(f.severity, "warning")
    assert.equal(f.heuristic, true)
    assert.deepEqual(f.parts, ["flyer"])
    m.geometry.dispose()
})

test("audit: grounded touching parts are not floating", () => {
    const a: Asset = {
        ...preset("assembly"),
        parts: [
            { type: "box", at: [0, 0.5, 0], id: "a" },
            { type: "box", at: [0, 1.5, 0], id: "b" },
        ],
    }
    const m = build(a)
    assert.equal(find(geometryAudit(m), "floating").severity, "passed")
    m.geometry.dispose()
})

test("audit: duplicate faces are an exact warning with triangle samples", () => {
    const geo = new T.BufferGeometry()
    const tri = [0, 0, 0, 1, 0, 0, 0, 1, 0]
    geo.setAttribute("position", new T.Float32BufferAttribute([...tri, ...tri], 3))
    geo.computeVertexNormals()
    const r = geometryAudit({ geometry: geo, userData: {} })
    const f = find(r, "duplicates")
    assert.equal(f.severity, "warning")
    assert.equal(f.heuristic, false)
    assert.deepEqual(f.triangles, [1])
})

test("audit: coplanar same-facing overlap is heuristic z-fighting", () => {
    // Small box sits inside the large one with its top face on the same plane.
    const r = geometryAudit(
        boxes([
            { size: [2, 1, 2], at: [0, 0.5, 0] },
            { size: [0.5, 1, 0.5], at: [0, 0.5, 0] },
        ])
    )
    const z = find(r, "zfighting")
    assert.equal(z.severity, "warning")
    assert.equal(z.heuristic, true)
    assert.ok((z.triangles?.length ?? 0) > 0)
})

test("audit: touching opposite faces are interior info, not z-fighting", () => {
    // Second box touches the +x face of the first with a smaller, off-centre -x face (off-centre so no centroid lands on a diagonal).
    const r = geometryAudit(
        boxes([
            { size: [1, 1, 1], at: [0, 0.5, 0] },
            { size: [1, 0.6, 0.6], at: [1, 0.45, 0.12] },
        ])
    )
    assert.equal(find(r, "zfighting").severity, "passed")
    const i = find(r, "interior")
    assert.equal(i.severity, "info")
    assert.equal(i.heuristic, true)
    assert.equal(find(r, "duplicates").severity, "passed")
})

test("audit: NaN geometry is an error and stops further checks", () => {
    const geo = new T.BufferGeometry()
    geo.setAttribute("position", new T.Float32BufferAttribute([0, 0, 0, 1, NaN, 0, 0, 1, 0], 3))
    const r = geometryAudit({ geometry: geo, userData: {} })
    assert.equal(r.stats, undefined)
    const f = find(r, "finite")
    assert.equal(f.severity, "error")
    assert.equal(f.value, 1)
    assert.equal(summarize(r.findings).status, "error")
})

test("budgets: central budgets, overrides and usage", () => {
    assert.equal(classify({ kind: "stall", name: "Market Stall" }), "Architecture")
    assert.equal(classify({ kind: "assembly", name: "Sole Scooter" }), "Vehicles")
    assert.equal(classify({ kind: "assembly", name: "Box", size: [0.5, 0.5, 0.5] }), "Small Props")
    assert.equal(classify({ kind: "assembly", name: "Box", size: [0.5, 0.5, 0.5], explicit: "Hero Assets" }), "Hero Assets")
    const b = budgetFor("Small Props")
    assert.deepEqual(b, DEFAULT_BUDGETS["Small Props"])
    assert.ok(b.triangles[0] > b.triangles[1] && b.triangles[1] > b.triangles[2])
    const o = budgetFor("Small Props", { triangles: [100, 60, 20] })
    assert.deepEqual(o.triangles, [100, 60, 20])
    assert.equal(o.drawCalls, b.drawCalls)
    const u = usage([120, 30, 20], o)
    assert.deepEqual(
        u.map((x) => [x.lod, x.budget, x.ratio, x.within]),
        [
            [0, 100, 1.2, false],
            [1, 60, 0.5, true],
            [2, 20, 1, true],
        ]
    )
})

test("report: JSON shape from auditAsset and HTML escaping", async () => {
    const a: Asset = { ...preset("bench"), name: 'Bench <script>alert("x")</script> & co' }
    const audit = await auditAsset(a, { budget: { triangles: [50, 30, 10] } })
    assert.equal(audit.lods.length, 3)
    assert.equal(audit.usage[0].budget, 50)
    assert.equal(audit.usage[0].within, audit.lods[0].triangles <= 50)
    const budgetFindings = audit.findings.filter((f) => f.id.startsWith("budget"))
    assert.deepEqual(budgetFindings.map((f) => f.id).sort(), ["budget", "budget-lod1", "budget-lod2"])
    const at = "2026-12-15T10:00:00.000Z"
    const report = buildQualityReport({ audit, asset: a, unsaved: false, checkedAt: at })
    assert.deepEqual(Object.keys(report).sort(), [
        "approvedRevision",
        "assetId",
        "assetType",
        "budget",
        "checkedAt",
        "dimensions",
        "findings",
        "format",
        "lods",
        "manualReview",
        "name",
        "revision",
        "roundTrip",
        "source",
        "summary",
        "unsavedEdits",
        "usage",
        "version",
    ])
    assert.equal(report.format, "forma.quality-report")
    assert.equal(report.assetId, "bench")
    assert.equal(report.revision, null)
    assert.equal(report.source, "Forma preset")
    assert.equal(report.manualReview, null)
    assert.deepEqual(report.dimensions, audit.lods[0].size)
    assert.equal(report.lods[1].reduction > 0, true)
    // Saved revision with stored review.
    const saved = buildQualityReport({
        audit,
        asset: a,
        entry: { id: "11111111-1111-4111-8111-111111111111", revision: 3, asset: a },
        meta: {
            format: "forma.meta",
            version: 1,
            id: "11111111-1111-4111-8111-111111111111",
            etag: 1,
            tags: [],
            collections: [],
            favorite: false,
            status: "In Review",
            source: "sole-streets.js",
            visualReview: { revision: 3, verdict: "pass", at },
            approvedRevision: 2,
        },
        unsaved: true,
        checkedAt: at,
    })
    assert.equal(saved.revision, 3)
    assert.equal(saved.source, "sole-streets.js")
    assert.equal(saved.manualReview?.verdict, "pass")
    assert.equal(saved.approvedRevision, 2)
    assert.equal(saved.unsavedEdits, true)
    const html = qualityReportHtml(report, { 'x"><img src=y>': "data:image/png;base64,AAAA" })
    assert.ok(!html.includes("<script>alert"))
    assert.ok(html.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; co"))
    assert.ok(!html.includes('x"><img'))
    assert.ok(html.includes("Manual visual approval"))
    assert.ok(html.includes("Technical quality"))
    assert.match(reportName(a.name, at), /^report-Bench_script_alert_x_script_co-2026-12-15T10-00-00$/)
})

test("round trip: GLB export reloads with identical triangles for several presets", async () => {
    for (const kind of ["bench", "lamp", "crate", "stall", "fountain"] as const) {
        const r = await roundTrip(preset(kind))
        assert.equal(r.ok, true, kind + ": " + JSON.stringify(r))
        assert.equal(r.triangles, r.expected)
        assert.ok(r.bytes > 0)
    }
    const lod2 = await roundTrip(preset("bench"), 2)
    assert.equal(lod2.ok, true)
})

test("lod: choice by distance follows runtime.js batchLevels", () => {
    const t = RUNTIME_THRESHOLDS
    assert.deepEqual(t, { near: 24, far: 65, cutoff: 210 })
    assert.deepEqual(
        [0, 5, 23.9, 24, 40, 64.99, 65, 150, 210, 210.01].map((d) => lodForDistance(d, t)),
        [0, 0, 0, 1, 1, 1, 2, 2, 2, -1]
    )
    assert.equal(lodForDistance(30, { near: 40, far: 80, cutoff: 100 }), 0)
    assert.equal(thresholdError(t), undefined)
    assert.ok(thresholdError({ near: 70, far: 65, cutoff: 210 }))
    assert.ok(thresholdError({ near: 24, far: 65, cutoff: 50 }))
    assert.ok(thresholdError({ near: 0, far: 65, cutoff: 210 }))
})

test("lod: IoU on synthetic masks", () => {
    const a = new Uint8Array(100),
        b = new Uint8Array(100)
    // a: 10x10 grid, left 5 columns; b: left 4 columns.
    for (let y = 0; y < 10; y++)
        for (let x = 0; x < 10; x++) {
            a[y * 10 + x] = x < 5 ? 1 : 0
            b[y * 10 + x] = x < 4 ? 1 : 0
        }
    assert.equal(maskIoU(a, a), 1)
    assert.equal(maskIoU(a, b), 40 / 50)
    assert.equal(maskIoU(new Uint8Array(4), new Uint8Array(4)), 1)
    assert.equal(maskIoU(Uint8Array.of(1, 0), Uint8Array.of(0, 1)), 0)
    assert.throws(() => maskIoU(new Uint8Array(2), new Uint8Array(3)))
    const rgba = Uint8Array.of(255, 255, 255, 255, 0, 0, 0, 255, 128, 0, 0, 255)
    assert.deepEqual([...maskFromRGBA(rgba, 3)], [1, 0, 1])
    assert.equal(coverage(a), 50)
})

test("lod: transition verdicts, reduction and camera placement", () => {
    const v = judgeTransitions(
        [
            { from: 0, to: 1, distance: 24, azimuth: 0, iou: 0.97, pixels: [100, 98] },
            { from: 0, to: 1, distance: 24, azimuth: 90, iou: 0.95, pixels: [100, 96] },
            { from: 1, to: 2, distance: 65, azimuth: 0, iou: 0.8, pixels: [30, 25] },
            { from: 1, to: 2, distance: 65, azimuth: 90, iou: 0.9, pixels: [30, 28] },
        ],
        0.85
    )
    assert.equal(v.length, 2)
    assert.equal(v[0].noticeable, false)
    assert.equal(v[0].min, 0.95)
    assert.ok(Math.abs(v[0].mean - 0.96) < 1e-9)
    assert.equal(v[1].noticeable, true)
    assert.equal(v[1].min, 0.8)
    assert.equal(reduction(1000, 540), 0.45999999999999996)
    assert.equal(reduction(0, 0), 0)
    // Camera ends exactly d metres from the pivot (origin).
    const target: [number, number, number] = [0, 1.2, 0]
    const dir = new T.Vector3(0.6, 0.3, 0.8).normalize().toArray() as [number, number, number]
    for (const d of [5, 24, 65, 150]) {
        const r = orbitRadiusForPivotDistance(target, dir, d)
        const p = new T.Vector3(...target).addScaledVector(new T.Vector3(...dir), r)
        assert.ok(Math.abs(p.length() - d) < 1e-9, "distance " + d)
    }
    assert.equal(barPosition(0, 100), 0)
    assert.equal(barPosition(100, 100), 1)
    assert.equal(barPosition(25, 100), 0.5)
    assert.equal(barPosition(400, 100), 1)
})
