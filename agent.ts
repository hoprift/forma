import { dispatch } from "./src/agents/telemetry"
import fs from "node:fs"
import { z } from "zod"
import { families, kinds, preset, schema, adjustable, type Asset, component } from "./catalog"
import { audit, optimized, dna } from "./quality"
import { match, styles } from "./tools3d"
import { list, save } from "./library"
import { glb } from "./glb"
import { aliasIndex, expandAlias } from "./src/library/store"
export const tools = {
    search: "Search names, IDs and categories. Empty query lists the catalog.",
    describe: "Return editable recipe and meaning of count for an ID.",
    validate: "Measure geometry with optional overrides and triangle budget.",
    variant: "Save a new asset. Use id assembly with patch.parts or components (saved IDs with positions).",
    export: "Write a self-contained GLB to output/.",
    preview: "Render PNG from angle, front, side or top.",
}
export const args = z.object({
    components: z
        .array(z.object({ id: z.string(), at: z.tuple([z.number(), z.number(), z.number()]) }))
        .min(1)
        .max(48)
        .optional(),
    id: z.string().optional(),
    patch: schema.partial().omit({ kind: true }).optional(),
    view: z.enum(["angle", "front", "side", "top"]).optional(),
    lod: z.number().int().min(0).max(2).optional(),
    budget: z.number().int().positive().optional(),
})
export async function render(a: Asset, view: string, lod = 0) {
    const { chromium } = await import("playwright")
    const { createServer } = await import("vite")
    const server = await createServer({
        logLevel: "silent",
        configFile: false,
        server: { host: "127.0.0.1", port: 0, hmr: false },
        cacheDir: "node_modules/.preview-cache",
    })
    try {
        await server.listen()
        const browser = await chromium.launch({ channel: process.platform === "win32" ? "msedge" : undefined, args: ["--enable-unsafe-swiftshader"] })
        try {
            const page = await browser.newPage()
            await page.goto(server.resolvedUrls!.local[0] + "render")
            await page.waitForFunction(() => typeof (window as any).preview === "function")
            const data: string = await page.evaluate(([asset, v, l]) => (window as any).preview(asset, v, 640, l), [a, view, lod])
            return Buffer.from(data.split(",")[1], "base64")
        } finally {
            await browser.close()
        }
    } finally {
        await server.close()
    }
}
export async function run(op: string, input: z.input<typeof args>) {
    return dispatch(tools, op, () => runAssetTool(op, input))
}

async function runAssetTool(op: string, input: z.input<typeof args>) {
    const { id: given = "", patch, lod = 0, view = "angle", budget } = args.parse(input)
    const saved = list()
    const catalog = [...kinds.map((k) => ({ id: k, asset: preset(k) })), ...saved.filter((e, i) => saved.findIndex((other) => other.id === e.id) === i)]
    // Aliases: searchable, and accepted wherever an asset ID is expected. Results name the alias only when one exists.
    const aliases = new Map([...aliasIndex()].map(([alias, uuid]) => [uuid, alias]))
    if (op === "search")
        return catalog
            .filter(({ id: key, asset }) => aliases.get(key) === given.trim() || match(asset, given, key + " " + (aliases.get(key) ?? "") + " " + families[asset.kind][1]))
            .map(({ id, asset }) => ({ id, ...(aliases.has(id) ? { alias: aliases.get(id) } : {}), name: asset.name, category: families[asset.kind][1] }))

    const id = expandAlias(given)
    const found = catalog.find((c) => c.id === id)
    if (!found) throw Error("Unknown asset ID. Use search.")
    const parts = input.components?.map(({ id: ref, at }) => {
        const id = expandAlias(ref)
        const source = saved.find((e) => e.id === id)
        if (!source) throw Error("Unknown component ID")
        return { ...component(source), at }
    })
    const a = schema.parse({
        ...found.asset,
        ...(patch?.style ? { colors: styles[patch.style] } : {}),
        ...patch,
        ...(parts ? { parts, componentIds: parts.map((p) => p.origin) } : {}),
    })
    if (op === "describe")
        return {
            asset: a,
            dna: dna(a),
            usedBy: catalog.filter((c) => c.asset.componentIds?.some((ref) => ref.startsWith(id + "@"))).map((c) => c.id),
            count: adjustable[a.kind] ?? "unused",
        }
    const m = await optimized(a, lod),
        s = audit(m, budget)
    m.geometry.dispose()
    m.material.dispose()
    if (op === "validate") return { ...s, lod, budget: budget ?? 5000 }
    if (budget && s.triangles > budget) throw Error("Triangle budget exceeded")
    if (op === "variant") return save(a)
    if (op !== "export" && op !== "preview") throw Error("Unknown operation")
    fs.mkdirSync("output", { recursive: true })
    const file = "output/" + id + "-" + crypto.randomUUID() + (op === "preview" ? "-" + view + ".png" : ".glb")
    fs.writeFileSync(file, op === "preview" ? await render(a, view, lod) : Buffer.from(await glb(a, lod)))
    return { file, ...s }
}
