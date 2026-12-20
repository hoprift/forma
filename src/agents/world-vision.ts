import { z } from "zod"
import fs from "node:fs"
import path from "node:path"
import { libraryProps, renderWorld, outDir } from "./world-ops"
import { terrainState } from "./terrain-session"
import { get } from "../worlds/store"
import { applyWorldEdits, sid, type World } from "../worlds/schema"
import { inspectWorld, type Finding } from "../worlds/inspection"
import { features, classify } from "./vision"
import { decodePng } from "../terrain/png"
import { dataUrlToBuffer } from "./browser"

const options = z.strictObject({
    id: sid,
    revision: z.number().int().positive().optional(),
    draft: z.boolean().default(false),
    limit: z.number().int().min(1).max(64).default(16),
})

// Repair a copy only, and only when a second inspection removes findings
// without introducing other issues. Never move an entire linked hierarchy.
export function supportDraft(world: World, issues: Finding[], inspect: (w: World) => Finding[]) {
    const edits = issues.flatMap((issue) =>
        issue.fix && (issue.code === "FLOATING" || issue.code === "SUNKEN") ? [issue.fix] : []
    )
    if (!edits.length) return
    const draft = applyWorldEdits(world, edits)
    const after = inspect(draft)
    if (
        after.length >= issues.length ||
        after.some((a) => !issues.some((b) => a.key === b.key && a.code === b.code && a.other === b.other))
    )
        return
    return { draft, edits, remaining: after.length }
}

async function evidence(world: World, portrait: boolean, file: string) {
    const views = portrait ? ["eye"] : ["iso_se", "top", "eye", "collision"]
    const png = await renderWorld(world, { views, cols: portrait ? 1 : 2, cell: portrait ? 288 : 384, markers: false, portrait })
    const bytes = dataUrlToBuffer(png)
    fs.writeFileSync(file, bytes)
    const image = decodePng(bytes)
    const metrics = features(image, views, portrait ? 1 : 2).map((sample) => ({
        ...sample,
        flags: [
            ...(sample.mean < 0.12 ? ["DARK"] : []),
            ...(sample.mean > 0.93 ? ["CLIPPED"] : []),
            ...(sample.contrast < 0.04 || sample.edges < 0.001 ? ["LOW_DETAIL"] : []),
        ],
    }))
    return { file, width: image.width, height: image.height, metrics }
}
export async function inspectViews(w: World, limit: number, draft: boolean) {
    const terrain = w.terrain ? terrainState(w) : undefined
    const lib = await libraryProps(w)
    if (lib.missing.length) throw Error(lib.missing.join(", "))
    const inspect = (world: World) =>
        inspectWorld(
            world,
            {
                boundsOf: lib.boundsOf,
                geometryOf: lib.geometryOf,
                height: terrain ? (x, z) => terrain.data.heightAt(x, z) : undefined,
            },
            limit + 1,
            0.005
        ).issues
    const issues = inspect(w)
    const counts = new Map<string, number>()
    for (const p of w.props) if (p.ref) counts.set(p.ref.asset, (counts.get(p.ref.asset) ?? 0) + 1)
    const repeated = [...counts].filter(([, n]) => n >= 5 && n >= w.props.length * 0.5).slice(0, 8)
    const candidate = draft && issues.length <= limit ? supportDraft(w, issues, inspect) : undefined
    fs.mkdirSync(outDir(), { recursive: true })
    const dir = fs.mkdtempSync(path.join(outDir(), "vision-"))
    const images = [
        await evidence(w, false, path.join(dir, "desktop.png")),
        await evidence(w, true, path.join(dir, "portrait.png")),
    ]
    if (candidate) {
        const preview = await evidence(candidate.draft, false, path.join(dir, "candidate.png"))
        preview.metrics.forEach((m, i) => {
            const quality = classify(m, images[0].metrics[i])
            if (quality.label !== "reference") m.flags.push(quality.label)
        })
        images.push(preview)
    }
    return {
        id: w.id,
        revision: w.revision,
        issues: issues.slice(0, limit),
        truncated: issues.length > limit,
        repeated,
        images,
        candidate: candidate && { edits: candidate.edits, remaining: candidate.remaining, expectedRevision: w.revision },
        review: "Compare world scale, repetition, empty space, materials, lighting, spawn framing and portrait readability. Check suggested edits against intended placement. HUD is not part of a world render.",
    }
}
export const visionOps = {
    world_vision: {
        mcp: true,
        description:
            "Inspect rendered Studio images and geometry. Returns desktop, portrait and optionally a rechecked support correction as MCP images. Never saves a revision.",
        input: options,
        run: (i: z.infer<typeof options>) => inspectViews(get(i.id, i.revision), i.limit, i.draft),
    },
}
