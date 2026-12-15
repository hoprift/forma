/**
 * Agent workflow ops (0.6.0): modelling with little context.
 *
 *   model       one call: load or script, semantic edits, check, render (visual diff or sheet), export, save.
 *               Works on the session draft and answers only deltas (changed parts, new/fixed issues, key metrics).
 *   session     status, history as script, references, selection, list, close
 *   components  built-in and saved reusable components: list, show, save (from a script or from session parts)
 *   context     picks references, components, generators, materials and the budget for a task description
 *   assets_visual_diff  changed image regions between two revisions or refs
 *   more        next part of an answer cut by the token budget
 */
import fs from "node:fs"
import path from "node:path"
import { z } from "zod"
import type { Op } from "./ops"
import { call } from "./ops"
import { schema, kinds, families, type Asset } from "../../catalog"
import { build, stats } from "../../model"
import { list, save } from "../../library"
import { glb } from "../../glb"
import { resolveRef, type Resolved } from "./refs"
import { aliasOf, readMeta, writeMeta, addTags, checkAlias } from "../library/store"
import { FormaError } from "../core/errors"
import { hashOf, memo, memoAsync, cacheStats } from "../core/cache"
import { classify, budgetFor } from "../core/budgets"
import { runScript, scriptDoc, RESERVED } from "./script"
import { BUILTINS, userComponents, readComponent, saveComponent, transformParts, type Part, type Vec3 } from "./components"
import { select, unitBox, basePoint } from "./semantic"
import { getSession, saveSession, setDraft, closeSession, listSessions, type Session, type Snapshot, type Issue } from "./session"
import { checkOne, partRuns } from "./efficiency-ops"
import { withRenderPage, dataUrlToBuffer, renderStats } from "./browser"
import { more } from "./budget"

const outDir = () => process.env.FORMA_OUTPUT ?? "output"
const approvedOf = (id: string) => readMeta(id).approvedRevision
const resolve = (r: string) => resolveRef(r, list(), approvedOf, aliasOf)
const r3 = (v: number) => +v.toFixed(3)
const slug = (s: string) => s.replace(/[^\w-]+/g, "_").slice(0, 48) || "model"
const VIEWS = ["angle", "back", "front", "side", "top"] as const

// ---------- Metrics and deltas ----------

/** Triangles, size and per-part hashes of a recipe, cached by recipe hash. */
export function snapshot(a: Asset): Snapshot {
    return memo("snapshot", hashOf(a), () => {
        const m = build(a)
        try {
            const s = stats(m)
            const parts: Record<string, string> = {}
            ;(a.parts ?? []).forEach((p, i) => (parts[p.id ?? "p" + i] = hashOf(p)))
            parts["#recipe"] = hashOf({ ...a, parts: undefined, groups: undefined })
            return { hash: hashOf(a), tris: s.triangles, size: s.size.map(r3), parts, groups: (a.groups ?? []).map((g) => g.id + ":" + g.name) }
        } finally {
            m.geometry.dispose()
            m.material.dispose()
        }
    })
}
/** "w-tyre w-hub w-spokes" -> "w-{tyre,hub,spokes}": instance parts collapse under their instance ID. */
export function compactIds(ids: string[]) {
    const by = new Map<string, string[]>()
    const order: string[] = []
    for (const id of ids) {
        const k = id.indexOf("-")
        const head = k > 0 ? id.slice(0, k) : id
        if (!by.has(head)) {
            by.set(head, [])
            order.push(head)
        }
        by.get(head)!.push(k > 0 ? id.slice(k + 1) : "")
    }
    return order.map((h) => {
        const tails = by.get(h)!
        if (tails.length === 1) return tails[0] ? h + "-" + tails[0] : h
        return h + "-{" + tails.map((t) => t || "·").join(",") + "}"
    })
}
export function delta(prev: Snapshot | undefined, now: Snapshot) {
    const out: Record<string, unknown> = { tris: prev ? [now.tris, now.tris - prev.tris] : now.tris }
    if (!prev || now.size.some((v, i) => v !== prev.size[i])) out.size = now.size
    if (prev) {
        const ids = Object.keys(now.parts).filter((k) => k !== "#recipe")
        const before = Object.keys(prev.parts).filter((k) => k !== "#recipe")
        const added = ids.filter((k) => !(k in prev.parts))
        const removed = before.filter((k) => !(k in now.parts))
        const changed = ids.filter((k) => k in prev.parts && prev.parts[k] !== now.parts[k])
        const parts: Record<string, string[]> = {}
        if (added.length) parts["+"] = compactIds(added)
        if (removed.length) parts["-"] = compactIds(removed)
        if (changed.length) parts["~"] = compactIds(changed)
        if (Object.keys(parts).length) out.parts = parts
        if (prev.parts["#recipe"] !== now.parts["#recipe"]) out.recipe = "changed"
        const g0 = new Set(prev.groups),
            g1 = new Set(now.groups)
        const gAdd = now.groups.filter((g) => !g0.has(g)).map((g) => g.split(":")[0])
        const gDel = prev.groups.filter((g) => !g1.has(g)).map((g) => g.split(":")[0])
        if (gAdd.length || gDel.length) out.groups = { ...(gAdd.length ? { "+": gAdd } : {}), ...(gDel.length ? { "-": gDel } : {}) }
    }
    return out
}
/** Compact structure of a model for the first answer after loading: groups by name, loose parts as runs. */
export function structure(a: Asset) {
    const groups = new Map<string, string[]>()
    for (const g of a.groups ?? []) if (!g.parent) groups.set(g.name, [...(groups.get(g.name) ?? []), g.id])
    const loose = (a.parts ?? []).filter((p) => !p.group)
    return {
        name: a.name,
        kind: a.kind,
        ...(groups.size ? { groups: Object.fromEntries([...groups].map(([n, ids]) => [n, ids.length > 1 ? ids : ids[0]])) } : {}),
        ...(loose.length ? { parts: partRuns(loose) } : {}),
        colors: a.colors,
    }
}

async function checkDraft(a: Asset, budget?: { triangles?: [number, number, number] }) {
    return memoAsync("check", hashOf(a, budget ?? null), () => checkOne({ ref: "draft", id: "draft", asset: a, preset: true } as Resolved, budget))
}
/** new: findings that appeared; changed: same finding, other detail (e.g. 1 -> 2 floating parts); fixed: gone; open: unchanged count. */
export function issueDelta(prev: Issue[] | undefined, now: Issue[]) {
    const key = (x: Issue) => x[0] + "|" + x[1]
    const was = new Map((prev ?? []).map((x) => [key(x), x]))
    const is = new Set(now.map(key))
    const added = now.filter((x) => !was.has(key(x)))
    const changed = now.filter((x) => was.has(key(x)) && was.get(key(x))![2] !== x[2])
    const fixed = (prev ?? []).filter((x) => !is.has(key(x))).map((x) => x[0])
    const open = now.length - added.length - changed.length
    return { ...(added.length ? { new: added } : {}), ...(changed.length ? { changed } : {}), ...(fixed.length ? { fixed } : {}), ...(open ? { open } : {}) }
}

async function renderDiff(before: Asset, after: Asset, views: string[], top: number) {
    const key = hashOf(before, after, views, top)
    return memoAsync(
        "vdiff",
        key,
        async () => {
            const r = await withRenderPage((page) =>
                page.evaluate(
                    ([b, a, v, t]) => (window as unknown as { visualDiff: (...x: unknown[]) => { views: unknown[]; png: string | null } }).visualDiff(b, a, v, 256, t),
                    [before, after, views, top] as const
                )
            )
            let file: string | undefined
            if (r.png) {
                fs.mkdirSync(outDir(), { recursive: true })
                file = path.join(outDir(), "vdiff-" + key + ".png").replaceAll("\\", "/")
                fs.writeFileSync(file, dataUrlToBuffer(r.png))
            }
            const views2 = (r.views as { view: string; ratio: number }[]).filter((x) => x.ratio > 0.002).map((x) => [x.view, x.ratio] as [string, number])
            return { ...(file ? { file } : {}), changed: views2, ...(views2.length ? {} : { same: true }) }
        },
        true
    )
}
async function renderSheet(rows: { asset: Asset; label: string; reference?: boolean }[], views: string[]) {
    const key = hashOf(rows, views)
    const file = path.join(outDir(), "sheet-" + key + ".png").replaceAll("\\", "/")
    if (fs.existsSync(file)) {
        cacheStats.hits++
        return file
    }
    cacheStats.misses++
    const png = await withRenderPage((page) =>
        page.evaluate(
            ([items, v]) => (window as unknown as { labeledSheet: (...a: unknown[]) => string }).labeledSheet(items, v, 224, false),
            [rows.map((r) => ({ ...r, lod: 0 })), views] as const
        )
    )
    fs.mkdirSync(outDir(), { recursive: true })
    fs.writeFileSync(file, dataUrlToBuffer(png))
    return file
}

// ---------- Context ----------

const DE: Record<string, string> = {
    wagen: "cart",
    karren: "cart",
    handwagen: "cart",
    fahrrad: "bike",
    rad: "wheel",
    roller: "scooter",
    bank: "bench",
    parkbank: "bench",
    lampe: "lamp",
    laterne: "lamp",
    kiste: "crate",
    tisch: "table",
    stuhl: "chair",
    haus: "house",
    hütte: "hut",
    marktstand: "stall",
    stand: "stall",
    zaun: "fence",
    brunnen: "fountain",
    schirm: "umbrella",
    sonnenschirm: "umbrella",
    baum: "tree",
    topf: "pot",
    kübel: "pot",
    leitplanke: "rail",
    tribüne: "stand",
    kiosk: "kiosk",
    schild: "sign",
    regal: "shelf",
    boot: "boat",
    markt: "market",
    küste: "coast",
    strand: "beach",
    holz: "wood",
    metall: "metal",
    griff: "handle",
    dach: "roof",
    fenster: "window",
    geländer: "railing",
    räder: "wheel",
    rädern: "wheel",
    reifen: "wheel",
    brett: "planks",
    bretter: "planks",
    beine: "legs",
    pfosten: "post",
    schrauben: "bolts",
}
const STOP = new Set(
    "mit und oder für fur den der die das dem des ein eine einem einen einer am an im in auf aus zu zum zur von vom als wie with and or for the a an of on in to from at by new neu neue neuer neues".split(" ")
)
const SURFACES: [RegExp, string][] = [
    [/metal|metall|steel|stahl|iron|eisen|chrome|alu/, "Metal"],
    [/wood|holz|timber|oak|eiche|plank|brett/, "Grain"],
    [/gloss|polish|lack|shiny|glänz|ceramic|keramik/, "Polished"],
]
const STYLES: [RegExp, string][] = [
    [/riviera|beach|strand|coast|küste|harbou?r|hafen|sea|meer/, "Riviera"],
    [/alpine|alpen|mountain|berg|snow|schnee|ski/, "Alpine"],
    [/safari|desert|wüste|savann|sand/, "Safari"],
    [/neon|night|nacht|cyber|club/, "Neon"],
]
/** Quality references from AGENTS.md: small props compare with the v2 references, larger ones with the originals. */
const QUALITY_SMALL = ["97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed@2", "e41b94f0-2ce3-4325-8015-3a781d64c895@2", "86a048e8-2173-46e8-b1f9-38fbe833a7dd@2"]
const QUALITY_LARGE = ["stall", "bench", "lamp"]
const norm = (s: string) => s.toLowerCase().normalize("NFC")
/** Task words plus English forms: German nouns, plural stems and compounds ("Holzwagen" -> wood, cart). */
export function taskWords(task: string) {
    const raw = norm(task)
        .split(/[^a-z0-9äöüß]+/)
        .filter((w) => w.length > 1 && !STOP.has(w))
    const keys = Object.keys(DE).sort((a, b) => b.length - a.length)
    const english = (w: string) => {
        const out = [DE[w], w.endsWith("en") || w.endsWith("er") ? DE[w.slice(0, -2)] : undefined, w.endsWith("n") || w.endsWith("e") ? DE[w.slice(0, -1)] : undefined]
        if (!out.some(Boolean) && w.length > 6)
            for (const k of keys)
                if (k.length > 3 && w !== k && (w.endsWith(k) || w.startsWith(k))) {
                    out.push(DE[k])
                    const restWord = w.endsWith(k) ? w.slice(0, -k.length) : w.slice(k.length)
                    if (DE[restWord]) out.push(DE[restWord])
                    break
                }
        return out.filter(Boolean) as string[]
    }
    return [...new Set(raw.flatMap((w) => [w, ...english(w), w.endsWith("s") && w.length > 3 ? w.slice(0, -1) : undefined].filter(Boolean) as string[]))]
}
export function contextFor(task: string, limit = 5, size?: number[]) {
    const ws = taskWords(task)
    const hit = (text: string) => ws.some((w) => w.length > 2 && new RegExp("\\b" + w.replace(/[^\wäöüß]/g, "") + "s?\\b").test(norm(text)))
    const components = Object.entries(BUILTINS)
        .filter(([name, b]) => hit(name + " " + b.tags))
        .map(([, b]) => b.doc)
    const user = [...userComponents().values()].filter((c) => hit(c.name + " " + (c.tags ?? []).join(" ") + " " + (c.description ?? ""))).map((c) => c.name)
    const generators = kinds.filter((k) => k !== "assembly" && k !== "promenade" && hit(k + " " + families[k][0] + " " + families[k][1]))
    const text = norm(task)
    const surface = SURFACES.find(([re]) => re.test(text))?.[1]
    const style = STYLES.find(([re]) => re.test(text))?.[1]
    const type = classify({ kind: "assembly", name: ws.join(" "), size })
    const budget = budgetFor(type)
    return { words: ws, components, user, generators, surface, style, type, budget: budget.triangles, quality: type === "Small Props" || type === "Vehicles" ? QUALITY_SMALL : QUALITY_LARGE, limit }
}

// ---------- Ops ----------

const ref = z.string().min(1).max(80)
const sessionArg = z.string().max(32).optional().describe("Session id, default main")
type ModelInput = {
    s?: string
    from?: string
    script?: string
    undo?: number
    check?: boolean
    budget?: number
    render?: "diff" | "sheet" | "none"
    views?: string[]
    refs?: string[]
    top?: number
    export?: "glb" | "runtime"
    save?: boolean | { alias?: string; tags?: string[]; expectedRevision?: number; asNew?: boolean }
    dryRun?: boolean
    full?: boolean
}

export const workflowOps: Record<string, Op> = {
    model: {
        description:
            "Session modelling in one call, answers only deltas. Steps in order: from (ref or 'new') | undo n | script (Forma Script: create with " +
            "primitives/components, edit with scale/move/align/replace/... on named parts and groups) | budget (tris) | check | render diff|sheet | " +
            "save {alias,tags,expectedRevision,asNew} | export glb|runtime. Language: help {op:'script'}.",
        input: z.object({
            s: sessionArg,
            from: ref.optional().describe("Load a preset, UUID or alias (@rev) as draft, or 'new'"),
            undo: z.number().int().min(1).max(20).optional(),
            script: z.string().max(12000).optional(),
            budget: z.number().int().positive().optional().describe("Max LOD0 triangles; the step is rejected above it"),
            check: z.boolean().optional().describe("Audit geometry, grounding, budgets, LODs, GLB round trip; answers new and fixed issues"),
            render: z.enum(["diff", "sheet", "none"]).optional(),
            views: z.array(z.enum(VIEWS)).min(1).max(5).optional(),
            refs: z.array(ref).max(6).optional().describe("Reference rows for render=sheet (also remembered in the session)"),
            top: z.number().int().min(1).max(5).optional().describe("diff: how many most-changed views to show (default 2)"),
            save: z
                .union([
                    z.boolean(),
                    z.object({
                        alias: z.string().max(48).optional(),
                        tags: z.array(z.string().max(32)).max(8).optional(),
                        expectedRevision: z.number().int().nonnegative().optional(),
                        asNew: z.boolean().optional().describe("Save as a new asset even if the draft came from one"),
                    }),
                ])
                .optional(),
            export: z.enum(["glb", "runtime"]).optional(),
            dryRun: z.boolean().optional().describe("Run everything but keep the session and library unchanged"),
            full: z.boolean().optional().describe("Add the full recipe"),
        }),
        mcp: true,
        browser: true,
        run: async (i: ModelInput) => {
            const s = getSession(i.s)
            const before = s.draft
            const prevSnap = s.last
            const work: Session = { ...s, history: [...s.history], undo: [...s.undo], selection: [...s.selection], refs: [...s.refs] }
            const out: Record<string, unknown> = { s: s.id }
            let loaded = false
            if (i.from) {
                if (i.from === "new") {
                    work.draft = undefined
                    work.base = undefined
                } else {
                    const r = resolve(i.from)
                    setDraft(work, r.asset)
                    work.base = r.preset ? undefined : { id: r.id, revision: r.revision! }
                }
                work.history = i.from === "new" ? [] : ["// from " + i.from]
                work.selection = []
                work.issues = undefined
                loaded = true
            }
            if (i.undo) {
                for (let k = 0; k < i.undo; k++) {
                    const prev = work.undo.pop()
                    if (!prev) throw new FormaError("INVALID", "Nothing to undo")
                    work.draft = prev
                }
                work.history.push("// undo " + i.undo)
            }
            if (i.script) {
                const r = runScript(work.draft, i.script, { selection: work.selection })
                const next = schema.parse(r.asset)
                setDraft(work, next)
                work.history.push(...r.log)
                if (r.selection) work.selection = r.selection
                if (r.created.length) out.created = r.created
                if (r.selection) out.selection = r.selection
            }
            if (!work.draft) throw new FormaError("INVALID", "The session has no model. Give from (a ref or 'new' with a script) or script.")
            const draft = schema.parse(work.draft)
            if (draft.kind === "assembly" && !draft.parts?.length) throw new FormaError("INVALID", "The model has no parts")
            const snap = snapshot(draft)
            if (i.budget && snap.tris > i.budget) throw new FormaError("BUDGET", snap.tris + " triangles exceed budget " + i.budget + "; the step was not applied", { tris: snap.tris })
            work.step++
            out.step = work.step
            Object.assign(out, delta(loaded ? undefined : prevSnap, snap))
            if (loaded) out.model = structure(draft)
            if (i.check) {
                const c = await checkDraft(draft)
                out.status = c.status
                const d = issueDelta(loaded ? undefined : work.issues, c.issues as Issue[])
                if (Object.keys(d).length) out.issues = d
                out.lods = c.lods
                work.issues = c.issues as Issue[]
            }
            if (i.refs) work.refs = i.refs
            const mode = i.render ?? "none"
            if (mode === "diff") {
                if (!before || loaded) out.render = { note: "no earlier state in this session; use render sheet" }
                else out.render = await renderDiff(before, draft, i.views ?? ["angle", "back", "front", "top"], i.top ?? 2)
            } else if (mode === "sheet") {
                const rows = [
                    ...work.refs.map((r) => {
                        const x = resolve(r)
                        return { asset: x.asset, label: x.asset.name + (x.revision ? " · v" + x.revision : ""), reference: true }
                    }),
                    { asset: draft, label: draft.name + " · draft step " + work.step + " · " + snap.tris + " tris" },
                ]
                out.render = { file: await renderSheet(rows, i.views ?? ["angle", "front", "side"]) }
            }
            if (i.save && !i.dryRun) {
                const opt = typeof i.save === "object" ? i.save : {}
                if (opt.alias) checkAlias(opt.alias, work.base?.id ?? "")
                const latest = work.base && !opt.asNew ? list().filter((e) => e.id === work.base!.id).reduce((n, e) => Math.max(n, e.revision), 0) : 0
                if (opt.expectedRevision !== undefined && opt.expectedRevision !== latest)
                    throw new FormaError("CONFLICT", "Latest revision is " + latest + ", expected " + opt.expectedRevision, { latest })
                if (work.base && !opt.asNew && latest !== work.base.revision)
                    throw new FormaError("CONFLICT", "Asset moved on to revision " + latest + " since the session loaded " + work.base.revision + ". Load it again or save asNew.", {
                        latest,
                    })
                const e = work.base && !opt.asNew ? save(draft, work.base.id, latest) : save(draft)
                if (opt.alias) writeMeta(e.id, { alias: opt.alias })
                if (opt.tags?.length) addTags([e.id], opt.tags)
                work.base = { id: e.id, revision: e.revision }
                work.history.push("// saved " + e.id + "@" + e.revision)
                out.saved = opt.alias ? [e.id, e.revision, opt.alias] : [e.id, e.revision]
            }
            if (i.export && !i.dryRun) {
                if (i.export === "glb") {
                    const dir = path.join(outDir(), slug(draft.name) + "-" + snap.hash.slice(0, 8))
                    fs.mkdirSync(dir, { recursive: true })
                    for (let lod = 0; lod < 3; lod++) {
                        const f = path.join(dir, "lod" + lod + ".glb")
                        // Same recipe hash, same file: an unchanged model is never exported twice.
                        if (!fs.existsSync(f)) fs.writeFileSync(f, Buffer.from(await glb(draft, lod)))
                    }
                    out.export = dir.replaceAll("\\", "/")
                } else {
                    if (!work.base) throw new FormaError("INVALID", "export runtime needs a saved asset: add save")
                    const r = (await call("runtime_export", { assets: [work.base.id + "@" + work.base.revision], dir: slug(draft.name) })) as { dir?: string }
                    out.export = r.dir
                }
            }
            if (i.full) out.asset = draft
            work.last = snap
            if (!i.dryRun) {
                Object.assign(s, work)
                saveSession(s)
            } else out.dryRun = true
            return out
        },
    },
    session: {
        description:
            "Agent session state. action status (default): model summary, selection, references, recent history; script: the history as Forma Script; " +
            "list; close; select {sel}; refs {refs}.",
        input: z.object({
            s: sessionArg,
            action: z.enum(["status", "script", "list", "close", "select", "refs"]).optional(),
            sel: z.string().max(200).optional(),
            refs: z.array(ref).max(6).optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: { s?: string; action?: string; sel?: string; refs?: string[] }) => {
            const action = i.action ?? "status"
            if (action === "list") return { sessions: listSessions() }
            if (action === "close") {
                closeSession(i.s)
                return { closed: i.s ?? "main" }
            }
            const s = getSession(i.s)
            if (action === "script") return { s: s.id, script: s.history.join("\n") }
            if (action === "select") {
                if (!s.draft) throw new FormaError("INVALID", "No model in the session")
                s.selection = i.sel ? select(s.draft, i.sel, s.selection).map((u) => u.id) : []
                saveSession(s)
                return { s: s.id, selection: s.selection }
            }
            if (action === "refs") {
                s.refs = i.refs ?? []
                for (const r of s.refs) resolve(r)
                saveSession(s)
                return { s: s.id, refs: s.refs }
            }
            const snap = s.draft ? snapshot(s.draft) : undefined
            return {
                s: s.id,
                step: s.step,
                ...(s.draft ? { model: structure(s.draft), tris: snap!.tris, size: snap!.size } : { model: null }),
                ...(s.base ? { base: [s.base.id, s.base.revision] } : {}),
                selection: s.selection,
                refs: s.refs,
                recent: s.history.slice(-6),
                undo: s.undo.length,
                ...(s.issues?.length ? { issues: s.issues } : {}),
                cache: { ...cacheStats, renders: renderStats.starts },
            }
        },
    },
    components: {
        description:
            "Reusable components. list: built-in and saved signatures. show {name}. save {name, script with $params + params defaults | sel: parts " +
            "of the session model, description, tags, expectedVersion}: new immutable version. Use them in scripts by name.",
        input: z.object({
            action: z.enum(["list", "show", "save"]).optional(),
            name: z.string().regex(/^[a-z][a-z0-9_]{1,31}$/).optional(),
            version: z.number().int().positive().optional(),
            script: z.string().max(8000).optional(),
            params: z.record(z.string(), z.union([z.number(), z.string().max(32)])).optional(),
            s: sessionArg,
            sel: z.string().max(200).optional().describe("Selector of session parts to turn into a component"),
            description: z.string().max(200).optional(),
            tags: z.array(z.string().max(32)).max(16).optional(),
            expectedVersion: z.number().int().nonnegative().optional(),
            dryRun: z.boolean().optional(),
        }),
        mcp: true,
        browser: true,
        run: (i: {
            action?: string
            name?: string
            version?: number
            script?: string
            params?: Record<string, number | string>
            s?: string
            sel?: string
            description?: string
            tags?: string[]
            expectedVersion?: number
            dryRun?: boolean
        }) => {
            const action = i.action ?? "list"
            if (action === "list") {
                const user = [...userComponents().values()].map((c) => [c.name, c.version, Object.entries(c.params ?? {}).map(([k, v]) => k + "=" + v).join(","), c.description ?? ""])
                return { builtin: Object.values(BUILTINS).map((b) => b.doc), ...(user.length ? { user } : {}) }
            }
            if (!i.name) throw new FormaError("INVALID", "name is required for " + action)
            if (action === "show") return BUILTINS[i.name] ? { name: i.name, builtin: BUILTINS[i.name].doc } : readComponent(i.name, i.version)
            const reserved = new Set([...RESERVED])
            let def: Parameters<typeof saveComponent>[0]
            if (i.sel) {
                const s = getSession(i.s)
                if (!s.draft) throw new FormaError("INVALID", "No model in the session")
                const units = select(s.draft, i.sel, s.selection)
                const ids = new Set(units.flatMap((u) => u.parts))
                const box = units.reduce((b, u) => b.union(unitBox(s.draft!, u)), unitBox(s.draft, units[0]))
                const o = basePoint(box)
                const chosen = (s.draft.parts ?? []).filter((p) => ids.has(p.id!))
                const keepGroups = new Set(chosen.map((p) => p.group).filter(Boolean) as string[])
                const parts = transformParts(chosen, { translate: [-o[0], -o[1], -o[2]] as Vec3 }).map((p) => {
                    const q = { ...p } as Part
                    if (q.group && !keepGroups.has(q.group)) delete q.group
                    return q
                })
                // Groups below the selected instances travel along; the selected instance groups become the component itself.
                const topLevel = new Set(units.filter((u) => u.kind === "group").map((u) => u.id))
                const groups = (s.draft.groups ?? []).filter((g) => keepGroups.has(g.id) && !topLevel.has(g.id)).map((g) => ({ ...g, ...(g.parent && topLevel.has(g.parent) ? { parent: undefined } : {}) }))
                for (const p of parts) if (p.group && topLevel.has(p.group)) delete p.group
                def = { name: i.name, parts: parts as Record<string, unknown>[], ...(groups.length ? { groups: groups.map((g) => JSON.parse(JSON.stringify(g))) } : {}), source: "session " + s.id + " " + i.sel }
            } else if (i.script) {
                // Compile once with the defaults so a broken component is rejected at save time, not at first use.
                runScript(undefined, i.script, { params: i.params ?? {}, depth: 1 })
                def = { name: i.name, script: i.script, params: i.params, source: "script" }
            } else throw new FormaError("INVALID", "save needs script or sel")
            if (i.description) def.description = i.description
            if (i.tags) def.tags = i.tags
            if (i.dryRun) return { dryRun: true, name: i.name, parts: def.parts?.length }
            const saved = saveComponent(def, i.expectedVersion, reserved)
            return { name: saved.name, version: saved.version, ...(saved.parts ? { parts: saved.parts.length } : {}) }
        },
    },
    context: {
        description:
            "Pick what a modelling task needs from its description: similar assets to start from, matching components and generators, surface, " +
            "style, palette, asset type with triangle budget and the quality references to compare with.",
        input: z.object({
            task: z.string().min(2).max(300),
            size: z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]).optional(),
            limit: z.number().int().min(1).max(10).optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { task: string; size?: number[]; limit?: number }) => {
            const c = contextFor(i.task, i.limit ?? 4, i.size)
            // English words first: library names are English. Hits without any similarity are noise and dropped.
            const query = [...c.words.filter((w) => /^[a-z0-9]+$/.test(w)), ...c.words].join(" ").slice(0, 80)
            const ranked = (await call("assets_similar", { query, ...(i.size ? { size: i.size } : {}), limit: c.limit * 2 })) as unknown[][]
            const refs = ranked.filter((r) => Number(r[2]) > 0).slice(0, c.limit)
            const best = refs.find((r) => typeof r[0] === "string" && !kinds.includes(r[0] as never))
            const palette = best ? resolve(String(best[0])).asset.colors : undefined
            return {
                ...(refs.length ? { refs } : { refs: [], note: "no similar asset; start from components or a generator" }),
                ...(c.components.length ? { components: c.components } : {}),
                ...(c.user.length ? { user: c.user } : {}),
                ...(c.generators.length ? { generators: c.generators } : {}),
                ...(c.surface ? { surface: c.surface } : {}),
                ...(c.style ? { style: c.style } : {}),
                ...(palette ? { palette } : {}),
                type: c.type,
                budget: c.budget,
                quality: c.quality,
            }
        },
    },
    assets_visual_diff: {
        description: "Changed image regions between two refs (e.g. id@1 and id@2): share of changed pixels per view and one PNG of the most changed views.",
        input: z.object({ a: ref, b: ref, views: z.array(z.enum(VIEWS)).min(1).max(5).optional(), top: z.number().int().min(1).max(5).optional() }),
        mcp: true,
        run: async (i: { a: string; b: string; views?: string[]; top?: number }) => renderDiff(resolve(i.a).asset, resolve(i.b).asset, i.views ?? ["angle", "back", "front", "top"], i.top ?? 2),
    },
    more: {
        description: "Next part of an answer that was cut by the token budget: {h} from the answer's more field.",
        input: z.object({ h: z.string().max(16), max: z.number().int().min(32).max(100000).optional() }),
        mcp: true,
        run: (i: { h: string; max?: number }) => more(i.h, i.max),
    },
}
export { scriptDoc }
