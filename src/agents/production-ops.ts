import { composition, compareLayouts, layoutSpec } from "../worlds/composition"
import { features, classify, views } from "./vision"
import { playtest } from "../worlds/playtest"
import { styleMemory } from "./style-memory"
import { materialPattern } from "./material-pattern"
import { landscapeSteps } from "../terrain/landscape"
import { z } from "zod"
import fs from "node:fs"
import path from "node:path"
import { call, type Op } from "./ops"
import { base, commit, libraryProps, quickCheck, renderWorld, stamp, outDir } from "./world-ops"
import { terrainState } from "./terrain-session"
import { get } from "../worlds/store"
import { navArea, sid, vec3, applyWorldEdits, type World } from "../worlds/schema"
import { bakeNav, walkSurface } from "../worlds/navigation"
import { inspectWorld } from "../worlds/inspection"
import { workshop } from "../worlds/workshop"
import { analyzePerformance } from "../worlds/performance"
import { compile } from "../worlds/kit"
import { dataUrlToBuffer } from "./browser"
import { decodePng } from "../terrain/png"
import { list } from "../../library"
import { build } from "../../model"
import { ready } from "../../quality"
import type { Entry } from "../../catalog"
const revision = z.number().int().positive()
const read = { id: sid, revision: revision.optional() }
const scan = z.object({
    ...read,
    area: navArea.optional(),
    goal: vec3.optional(),
    speed: z.number().min(0.5).max(20).default(5),
    from: vec3.optional(),
    to: vec3.optional(),
    limit: z.number().int().min(1).max(1000).default(24),
})
const steps = z.array(z.object({ op: z.string() }).passthrough()).max(32)
const quality = z.object({
    id: sid,
    expectedRevision: revision,
    apply: z.boolean().default(false),
    steps: steps.optional(),
    iterations: z.number().int().min(0).max(5).default(2),
    maxMove: z.number().min(0.01).max(5).default(0.5),
    maxFixes: z.number().int().min(1).max(50).default(8),
    render: z.boolean().default(true),
    referenceRevision: revision.optional(),
    repairExposure: z.boolean().default(false),
    maxTriangles: z.number().int().positive().optional(),
    maxDrawCalls: z.number().int().positive().optional(),
})
const landscape = z.object({
    id: sid,
    expectedRevision: revision,
    kind: z.enum(["coast", "river", "highlands"]),
    seed: z.number().int().min(0).default(1),
    size: z.number().min(64).max(512).default(128),
    dryRun: z.boolean().default(true),
})
async function tools(w: World) {
    const lib = await libraryProps(w),
        t = w.terrain ? terrainState(w) : undefined
    return { ...lib, walkable: t ? walkSurface(w, t) : undefined, height: t ? (x: number, z: number) => t.data.heightAt(x, z) : undefined }
}
async function inspect(w: World) {
    const opts = await tools(w)
    if (opts.missing.length) throw Error(opts.missing.slice(0, 3).join(", "))
    const issues = inspectWorld(w, opts, 100).issues
    const { estimate, suggestions } = analyzePerformance(w, compile(w, opts), opts)
    const { drawCalls, triangles } = estimate
    return { issues, drawCalls, triangles, suggestions: suggestions.slice(0, 3), errors: quickCheck(w).errors }
}
async function snapshot(w: World) {
    const bytes = dataUrlToBuffer(await renderWorld(w, { views, markers: false, cell: 320, cols: 2 }))
    const image = decodePng(bytes)
    const { data, channels } = image
    let min = Infinity,
        max = 0
    for (let i = 0; i < data.length; i += channels) {
        min = Math.min(min, data[i])
        max = Math.max(max, data[i])
    }
    if (max <= min) throw Error("Empty review render")
    fs.mkdirSync(outDir(), { recursive: true })
    const file = path.join(outDir(), "qa-" + w.id + "-" + stamp() + ".png")
    fs.writeFileSync(file, bytes)
    return { file, samples: features(image) }
}
async function loop(i: z.infer<typeof quality>) {
    const before = base(i.id, i.expectedRevision)
    let w = i.steps?.length ? workshop(before, i.steps, await tools(before)) : before
    let state = await inspect(w)
    const initial = state.issues.length,
        fixes: string[] = [],
        frames: string[] = []
    if (i.referenceRevision && !i.render) throw Error("Reference comparison needs render")
    const reference = i.referenceRevision ? await snapshot(get(i.id, i.referenceRevision)) : undefined
    let baseline = reference?.samples
    const visual: ReturnType<typeof classify>[][] = []
    async function check(candidate: World) {
        if (!i.render) return true
        const { file, samples } = await snapshot(candidate)
        frames.push(file)
        baseline ??= samples
        const result = samples.map((sample, j) => classify(sample, baseline![j]))
        visual.push(result)
        return result.every((s) => s.label === "reference")
    }
    if (i.repairExposure && !reference) throw Error("Exposure repair requires referenceRevision")
    let passed = await check(w)
    if (!passed && reference && i.repairExposure && i.iterations) {
        const original = get(i.id, i.referenceRevision)
        const candidate = structuredClone(w)
        candidate.environment.exposure = original.environment.exposure
        if (w.environment.exposure !== candidate.environment.exposure && (await check(candidate))) {
            fixes.push("environment:exposure")
            w = candidate
            passed = true
        }
    }
    for (let n = 0; n < i.iterations && fixes.length < i.maxFixes; n++) {
        const safe = state.issues
            .filter(
                (f) =>
                    f.fix &&
                    f.to &&
                    Math.abs(f.to[1] - f.at[1]) <= i.maxMove &&
                    !w.bodies?.[f.key.split(":")[1]] &&
                    !w.colliders.some((k) => k.for === f.key.split(":")[1]) &&
                    !fixes.includes(f.key)
            )
            .slice(0, i.maxFixes - fixes.length)
        if (!safe.length) break
        const candidate = applyWorldEdits(
            w,
            safe.map((f) => f.fix!)
        )
        const next = await inspect(candidate)
        if (
            next.errors > state.errors ||
            next.issues.length >= state.issues.length ||
            next.issues.some((f) => !state.issues.some((p) => p.code === f.code && p.key === f.key && p.other === f.other))
        )
            break
        if (!(await check(candidate))) break
        passed = true
        fixes.push(...safe.map((f) => f.key))
        state = next
        w = candidate
    }
    const { drawCalls, triangles, issues, errors, suggestions } = state
    const allowed = passed && triangles <= (i.maxTriangles ?? Infinity) && drawCalls <= (i.maxDrawCalls ?? Infinity) && errors <= quickCheck(before).errors
    const save = i.apply && allowed && w !== before
    return commit(before, w, !save, {
        saved: save,
        allowed,
        initial,
        fixes,
        remaining: issues.length,
        issues: issues.slice(0, 6),
        frames,
        visual,
        reference: reference?.file,
        drawCalls,
        triangles,
        suggestions,
    })
}
const embedding = z.object({
    query: z.string().min(1).max(100).optional(),
    like: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(20).default(5),
})
const concepts = [
    "seat chair stool sofa bank bench sitz stuhl",
    "light lamp lantern laterne licht leuchte",
    "pallet box crate cargo kiste box container",
    "vehicle scooter car truck auto roller",
    "plant tree bush baum pflanze palm",
    "structure building haus house wall",
    "maritime dock harbor harbour boat ship hafen schiff",
    "street road asphalt straße strasse",
    "food market fruit shop obst markt",
    "barrel drum fass",
    "metal steel eisen stahl",
    "wood timber holz",
]
function vector(s: string) {
    const words = s.toLowerCase().split(/[^\p{L}0-9]+/u)
    const v = Array(256).fill(0) as number[]
    for (const word of words) {
        if (!word) continue
        for (const [j, g] of concepts.entries()) if (g.split(" ").some((t) => word === t || (t.length >= 4 && word.includes(t)))) v[j] += 3
        let h = 0
        for (const c of word) h = (31 * h + c.charCodeAt(0)) >>> 0
        v[32 + (h % 224)]++
    }
    return v
}
const similarity = (a: number[], b: number[]) => a.reduce((s, n, j) => s + n * b[j], 0) / (Math.hypot(...a) * Math.hypot(...b) || 1)
const shapes = new Map<string, number[]>()
function shape(e: Entry) {
    const id = e.id + "." + e.revision,
        hit = shapes.get(id)
    if (hit) return hit
    const m = build(e.asset)
    try {
        const g = m.geometry
        g.computeBoundingBox()
        const { min, max } = g.boundingBox!,
            s = max.clone().sub(min),
            p = g.attributes.position
        const v = Array(64).fill(0) as number[]
        for (let j = 0; j < p.count; j += Math.max(1, Math.floor(p.count / 3000))) {
            const cell = (x: number, b: number, l: number) => Math.max(0, Math.min(3, Math.floor((4 * (x - b)) / (l || 1))))
            v[cell(p.getX(j), min.x, s.x) + 4 * cell(p.getY(j), min.y, s.y) + 16 * cell(p.getZ(j), min.z, s.z)]++
        }
        const len = Math.hypot(...v) || 1
        const result = [...v.map((x) => x / len), ...s.normalize().toArray()]
        shapes.set(id, result)
        return result
    } finally {
        m.geometry.dispose()
        m.material.dispose()
    }
}
async function search(i: z.infer<typeof embedding>) {
    if (!i.query && !i.like) throw Error("Specify query or like")
    const latest = new Map<string, Entry>()
    for (const e of list()) if ((latest.get(e.id)?.revision ?? 0) < e.revision) latest.set(e.id, e)
    const ref = i.like ? latest.get(i.like) : undefined
    if (i.like && !ref) throw Error("Unknown reference")
    await ready
    const label = (e: Entry) => e.asset.name + " " + e.asset.kind
    const q = vector(i.query ?? label(ref!)),
        v = ref ? shape(ref) : undefined
    const ranked = [...latest.values()]
        .filter((e) => e !== ref)
        .map((e) => ({ e, score: similarity(q, vector(label(e))) }))
        .sort((a, b) => b.score - a.score)
    if (v) for (const r of ranked.slice(0, 80)) r.score = 0.4 * r.score + 0.6 * similarity(v, shape(r.e))
    return ranked
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, i.limit)
        .map(({ e, score }) => [e.id, e.revision, e.asset.name, +score.toFixed(3)])
}
export const productionOps: Record<string, Op> = {
    style_memory: styleMemory,
    material_pattern: materialPattern,
    world_composition: {
        mcp: true,
        browser: true,
        input: z.object({ ...read, area: navArea.optional(), compare: layoutSpec.optional() }),
        description:
            "Inspect empty areas, repetition and landmarks. Supply compare {position,span,rows,floors,seed} to simulate four mixed districts and get a recommended world_macro step.",
        run: async (i: { id: string; revision?: number; area?: z.infer<typeof navArea>; compare?: z.infer<typeof layoutSpec> }) => {
            const w = get(i.id, i.revision),
                opts = await tools(w)
            if (opts.missing.length) throw Error(opts.missing.join(", "))
            return i.compare
                ? compareLayouts(w, i.compare, opts)
                : composition(w, i.area ?? w.navigation ?? { center: w.ground.center, size: w.ground.size, cell: 1 }, opts)
        },
    },
    world_gameplay: {
        mcp: true,
        browser: true,
        input: scan,
        description:
            "Layered navigation, spawn visibility, cover, choke points and heat. goal simulates spawn races at speed m/s. Optional from/to returns a route and eye visibility.",
        run: async (i: z.infer<typeof scan>) => {
            const w = get(i.id, i.revision)
            if (!!i.from !== !!i.to) throw Error("Specify both endpoints")
            const nav = bakeNav(
                w,
                i.area ?? w.navigation ?? { center: w.ground.center, size: w.ground.size, cell: Math.max(0.5, ...w.ground.size.map((x) => x / 360)) },
                await tools(w)
            )
            const route = i.from && i.to ? nav.route(i.from, i.to) : undefined
            const eye = ([x, y, z]: number[]): [number, number, number] => [x, y + w.settings.player.eye, z]
            return {
                revision: w.revision,
                ...nav.summary,
                simulation: i.goal ? playtest(w, nav, i.goal, i.speed) : undefined,
                route: route ? { ...route, path: route.path.slice(0, i.limit), total: route.path.length } : route,
                visible: i.from && i.to ? nav.sight(eye(i.from), eye(i.to)) : undefined,
            }
        },
    },
    world_quality: {
        mcp: true,
        input: quality,
        description:
            "Plan or apply workshop steps and bounded automatic support repairs. Compares four camera views with referenceRevision or the initial draft, rejects exposure/contrast regressions. repairExposure retries reference exposure, checks draw/triangle budgets. Preview by default. iterations:0 for planning only.",
        run: loop,
    },
    asset_embedding: {
        mcp: true,
        browser: true,
        input: embedding,
        description: "Local DE/EN feature vectors. Text query or visual shape match with like (library UUID). Returns [id,revision,name,score].",
        run: search,
    },
    world_landscape: {
        mcp: true,
        browser: true,
        input: landscape,
        description: "Generate a biome, erosion and a coast, river or highlands in a single terrain transaction. Defaults to dryRun.",
        run: (i: z.infer<typeof landscape>) => {
            const ops = landscapeSteps(i)
            return call("terrain_batch", { id: i.id, expectedRevision: i.expectedRevision, dryRun: i.dryRun, ops })
        },
    },
}
