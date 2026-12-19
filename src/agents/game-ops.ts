/**
 * Game Bridge ops (MCP incl. ultra, CLI, Studio). Compact answers: counts, revisions and at most a few file or element
 * names; never manifests, recipes or mesh data. Details: docs/GAME-BRIDGE.md.
 */
import { z } from "zod"
import type { Op } from "./ops"
import { FormaError } from "../core/errors"
import * as store from "../worlds/store"
import { activateProject, mapOf, openProject, registerProject } from "../game/projects"
import { assetDeps, diffMap, listBackups, listProjects, mapStatus, projectStatus, readLog, rollbackMap, syncMap, upgradeAssets, validateMap } from "../game/bridge"
import { readWatch, setWatch } from "../game/live"
import { call } from "./ops"

const project = z.string().max(64).optional().describe("Project ID from game_list; default: the active project")
const map = z.string().max(64)
const first = <T>(a: T[], n = 8): (T | string)[] => (a.length > n ? [...a.slice(0, n), "+" + (a.length - n)] : a)

export const gameOps: Record<string, Op> = {
    game_register: {
        description:
            "Register a game project (its forma.config.json lists maps, pinned worlds and packs). path: relative to Forma or absolute, may use ${VAR} or ${VAR:-default}; env: variable that overrides the path on other machines. activate:true makes it the active project. Only id+activate switches the active project.",
        input: z.object({ id: z.string().max(64), path: z.string().max(400).optional(), name: z.string().max(80).optional(), env: z.string().max(64).optional(), activate: z.boolean().optional() }),
        mcp: true,
        browser: true,
        run: (i: { id: string; path?: string; name?: string; env?: string; activate?: boolean }) => {
            if (!i.path) {
                activateProject(i.id)
                return { active: i.id }
            }
            return registerProject({ ...i, path: i.path })
        },
    },
    game_list: {
        description: "Registered game projects: id, connected, number of maps and of maps connected to Forma worlds, active project.",
        input: z.object({}),
        mcp: true,
        browser: true,
        run: () => listProjects(),
    },
    game_status: {
        description:
            "Per map: world, head (newest Forma revision), pinned (forma.config.json), exported (pack), assets / outdated / missing, pack ok|stale|modified|missing, lastSync, state ok|update-available|needs-sync|broken. map: one map only.",
        input: z.object({ project, map: map.optional() }),
        mcp: true,
        browser: true,
        run: (i: { project?: string; map?: string }) => {
            if (!i.map) return projectStatus(i.project)
            const p = openProject(i.project)
            return mapStatus(p, mapOf(p, i.map))
        },
    },
    game_dependencies: {
        description:
            "Library assets of a map's world (pinned revision) as rows [name, id, pinned, latest, approved, instances, state]; state outdated = a newer approved (else newer) revision exists. asset: instead list every map of every registered project that uses this asset.",
        input: z.object({ project, map: map.optional(), asset: z.string().max(80).optional(), head: z.boolean().optional().describe("Use the newest world revision instead of the pinned one") }),
        mcp: true,
        browser: true,
        run: async (i: { project?: string; map?: string; asset?: string; head?: boolean }) => {
            if (i.asset) {
                const users: { project: string; map: string; pinned?: number; instances: number }[] = []
                for (const pr of (await call("game_list", {}) as ReturnType<typeof listProjects>).projects) {
                    if (!pr.connected) continue
                    const p = openProject(pr.id)
                    for (const m of p.config.maps) {
                        if (!m.world || !store.latestRevision(m.world.id)) continue
                        const d = assetDeps(store.get(m.world.id, m.world.revision)).filter((x) => x.id === i.asset)
                        for (const x of d) users.push({ project: pr.id, map: m.id, pinned: x.pinned, instances: x.instances })
                    }
                }
                return { asset: i.asset, users }
            }
            if (!i.map) throw new FormaError("INVALID", "Give map, or asset for a reverse lookup")
            const p = openProject(i.project)
            const m = mapOf(p, i.map)
            if (!m.world) throw new FormaError("INVALID", "Map " + i.map + " has no Forma world")
            const rev = i.head ? store.latestRevision(m.world.id)! : m.world.revision
            const deps = assetDeps(store.get(m.world.id, rev))
            return {
                map: m.id,
                world: m.world.id + "@" + rev,
                columns: ["name", "id", "pinned", "latest", "approved", "instances", "state"],
                assets: deps.map((d) => [d.name ?? null, d.id, d.pinned ?? null, d.latest ?? null, d.approved ?? null, d.instances, d.state]),
                outdated: deps.filter((d) => d.state === "outdated").length,
                missing: deps.filter((d) => d.state === "missing").length,
            }
        },
    },
    game_diff: {
        description:
            "What a sync would change: element IDs added/removed/changed per collection between the pinned and the target revision (default head), changed asset pins, outdated assets, and files of the pack that would be rewritten (files:false skips building the pack).",
        input: z.object({ project, map, to: z.number().int().positive().optional(), files: z.boolean().optional() }),
        mcp: true,
        browser: true,
        run: (i: { project?: string; map: string; to?: number; files?: boolean }) => diffMap(i.project, i.map, { to: i.to, files: i.files }),
    },
    game_sync: {
        description:
            'Export a world revision into the game incrementally and pin it: only changed files are written, the result is validated in a temporary folder and swapped in; the previous pack is kept for game_rollback. revision: number or "head" (default). assets:true first moves outdated asset pins to their approved revisions (new world revision). dryRun lists the files. force replaces pack files changed outside Forma. expectedPinned guards against concurrent syncs.',
        input: z.object({
            project,
            map,
            revision: z.union([z.number().int().positive(), z.literal("head")]).optional(),
            assets: z.boolean().optional(),
            dryRun: z.boolean().optional(),
            force: z.boolean().optional(),
            expectedPinned: z.number().int().positive().optional(),
        }),
        mcp: true,
        browser: true,
        run: async (i: { project?: string; map: string; revision?: number | "head"; assets?: boolean; dryRun?: boolean; force?: boolean; expectedPinned?: number }) => {
            let upgraded: Record<string, unknown> | undefined
            if (i.assets) {
                upgraded = upgradeAssets(i.project, i.map, i.dryRun)
                if (i.dryRun) return upgraded
            }
            const r = await syncMap(i.project, i.map, { revision: upgraded ? (upgraded.revision as number) : i.revision, dryRun: i.dryRun, force: i.force, expectedPinned: i.expectedPinned })
            return upgraded?.upgraded ? { ...r, assetsUpgraded: upgraded.upgraded } : r
        },
    },
    game_validate: {
        description: "Validate the packs of a project (or one map): hashes, extra files, world.json equals the pinned revision, pin = exported revision, target, pack version, runtime exception targets, assets exist. reexport:true also rebuilds and compares bytes.",
        input: z.object({ project, map: map.optional(), reexport: z.boolean().optional() }),
        mcp: true,
        browser: true,
        run: async (i: { project?: string; map?: string; reexport?: boolean }) => {
            const p = openProject(i.project)
            const maps = i.map ? [mapOf(p, i.map)] : p.config.maps
            const res = []
            for (const m of maps) res.push(await validateMap(p, m, i.reexport))
            return { project: p.entry.id, ok: res.every((r) => r.ok), maps: res }
        },
    },
    game_preview: {
        description: "Preview of a map: renders the pinned (or head) world revision to a PNG in output/ (file path only) and returns the game's dev URL from forma.config.json (dev.url).",
        input: z.object({ project, map, head: z.boolean().optional(), views: z.array(z.string().max(16)).max(6).optional() }),
        mcp: true,
        run: async (i: { project?: string; map: string; head?: boolean; views?: string[] }) => {
            const p = openProject(i.project)
            const m = mapOf(p, i.map)
            if (!m.world) throw new FormaError("INVALID", "Map " + i.map + " has no Forma world")
            const revision = i.head ? store.latestRevision(m.world.id)! : m.world.revision
            const r = (await call("world_preview", { id: m.world.id, revision, views: i.views ?? ["top", "iso_se"] })) as { file: string }
            return { map: m.id, world: m.world.id + "@" + revision, file: r.file, ...(p.config.dev?.url ? { dev: p.config.dev.url } : {}) }
        },
    },
    game_rollback: {
        description: "Restore an earlier pack of a map from the sync backups (default: the newest) and pin its revision. The current pack is backed up first, so a rollback can be rolled back. list:true lists backups and the sync log.",
        input: z.object({ project, map, backup: z.string().max(80).optional(), list: z.boolean().optional() }),
        mcp: true,
        browser: true,
        run: async (i: { project?: string; map: string; backup?: string; list?: boolean }) => {
            if (i.list) {
                const p = openProject(i.project)
                const m = mapOf(p, i.map)
                return { map: m.id, backups: listBackups(p.entry.id, m.id).slice(-10), log: readLog(p.entry.id).filter((e) => e.map === m.id).slice(-5).map((e) => ({ at: e.at, action: e.action, from: e.from, to: e.to, changed: first(e.changed, 4) })) }
            }
            return rollbackMap(i.project, i.map, { backup: i.backup })
        },
    },
    game_watch: {
        description:
            "Live Sync for local development: on:true watches a map; every new world revision or asset revision is exported to output/live/ and announced to games in dev mode (Server-Sent Events on the Studio dev server or `npm run live`). Never changes pinned revisions or committed packs. Without on: list watched maps.",
        input: z.object({ project, map: map.optional(), on: z.boolean().optional() }),
        mcp: true,
        browser: true,
        run: (i: { project?: string; map?: string; on?: boolean }) => {
            if (i.on === undefined || !i.map) return { watch: readWatch() }
            return { watch: setWatch(openProject(i.project).entry.id, i.map, i.on) }
        },
    },
}
