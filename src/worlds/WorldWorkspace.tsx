/**
 * World workspace (Alt+7): level editor for playable worlds (forma.world).
 *   left    world list, templates, outliner (buildings > storeys > rooms, blockout, kit, props, markers, colliders)
 *   centre  toolbar (select/move/rotate, blockout, rooms, buildings, kit modules, furniture, markers, colliders,
 *           player reference), viewport, status bar with live validation
 *   right   inspector of the selection or world settings, storeys, issues
 * The document lives in a History<World> (undo/redo); unsaved edits survive workspace switches and reloads (draft).
 * Scale: 1 unit = 1 m; the grid, the gizmo and placements snap to world.settings.grid.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import {
    Box,
    Building2,
    ChevronDown,
    ChevronRight,
    CircleCheck,
    Copy,
    DoorOpen,
    Download,
    Eye,
    EyeOff,
    FilePlus,
    Focus,
    Footprints,
    Import,
    Gamepad2,
    Grid3x3,
    House,
    Layers,
    Magnet,
    MapPin,
    MousePointer2,
    Move,
    PersonStanding,
    Redo2,
    RefreshCw,
    RotateCw,
    Scaling,
    Save,
    Scan,
    Shield,
    Sofa,
    Sun,
    Trash,
    TriangleAlert,
    Undo2,
} from "lucide-react"
import type { WorkspaceProps } from "../editor/workspace"
import { api, ApiError } from "../library/client"
import { History } from "../core/history"
import { ENVIRONMENTS } from "../scenes/engine"
import "../scenes/scenes.css"
import "./worlds.css"
import {
    applyWorldEdits,
    BLOCK_SHAPES,
    BUILDING_TYPES,
    DEFAULT_MATERIALS,
    emptyWorld,
    FURNITURE,
    MARKER_KINDS,
    MODULE_KINDS,
    mm,
    nextId,
    parseWorld,
    ROOM_FUNCTIONS,
    SIDES,
    snapTo,
    type Collection,
    type Furniture,
    type MarkerKind,
    type ModuleKind,
    type Room,
    type Side,
    type Vec3,
    type World,
    type WorldEdit,
} from "./schema"
import { addBuilding, addRoom, furnish, GENERATE_TEMPLATES, TYPE_PRESETS } from "./generate"
import { FURNITURE_DEFS } from "./furniture"
import { snapModule } from "./sockets"
import { roomAt, validateWorld, type Validation } from "./analyze"
import { worldPack, packZip } from "./export"
import { settle } from "../terrain/edits"
import { Mountain, PersonStanding as WalkIcon, Map as MapIcon } from "lucide-react"
import { TerrainPanel, Minimap, type TerrainHandlers } from "../terrain/TerrainPanel"
import { DEFAULT_TERRAIN_VIEW } from "../terrain/scene"
import { fetchBlobs, uploadBlobs, installBrowserEnv, primeGenerators } from "../terrain/client"
import terrainSource from "../../forma-terrain.js?raw"
import worldSource from "../../forma-world.js?raw"
import { WorldView, type Hover, type PerfStats, type Sel, type ViewState } from "./view"
import { EnvironmentPanel, type PreviewLevel } from "./EnvironmentPanel"
import { WorkshopPanel } from "./WorkshopPanel"
import { implicitFloor } from "./play"
import { Check, fmt, IB, Num, Row, Section, Select, Vec, ColorField } from "./controls"
import { ImportPanel } from "./ImportPanel"
import { GamesPanel } from "./GamesPanel"
import { eulerDegrees, gizmoEdits, reparentPatch, rotationPatch, scaleField, TRANSFORM_COLLECTIONS } from "./transform-edit"
import { decompose, scaleVec, SHEAR_TOLERANCE, TransformResolver, type ScaleField } from "./transform"
import { LIGHT_KINDS } from "./schema"

type Tool = "terrain" | "select" | "rotate" | "scale" | "block" | "room" | "building" | "module" | "prop" | "marker" | "collider" | "player" | "point"
type Saved = { id: string; revision: number }
type Summary = { id: string; name: string; revision: number; rooms: number; buildings: number; props: number }
const DRAFT_KEY = "forma.worldDraft"
let memory: { world: World; saved: Saved | null; sel: Sel } | undefined

const MATERIALS = Object.keys(DEFAULT_MATERIALS)

// ---------- Workspace ----------
export function WorldWorkspace(props: WorkspaceProps) {
    const history = useMemo(() => new History<World>(memory?.world ?? emptyWorld("Untitled world")), [])
    const world = useSyncExternalStore(
        (fn) => history.subscribe(fn),
        () => history.current
    )
    const [saved, setSaved] = useState<Saved | null>(memory?.saved ?? null)
    const [savedJson, setSavedJson] = useState<string>(() => (memory?.saved ? "" : JSON.stringify(history.current)))
    const [sel, setSel] = useState<Sel>(memory?.sel)
    const [tool, setTool] = useState<Tool>("select")
    const [workshopOpen,setWorkshopOpen]=useState(false)
    const picker=useRef<((v:Vec3)=>void)|undefined>(undefined)
    const pick=(fn?:(v:Vec3)=>void)=>{picker.current=fn;setTool(fn?"point":"select")}
    const [blockShape, setBlockShape] = useState<(typeof BLOCK_SHAPES)[number]>("box")
    const [blockSize, setBlockSize] = useState<Vec3>([2, 2, 2])
    const [roomSize, setRoomSize] = useState<[number, number]>([5, 4])
    const [roomFn, setRoomFn] = useState<(typeof ROOM_FUNCTIONS)[number]>("living")
    const [buildingType, setBuildingType] = useState<(typeof BUILDING_TYPES)[number]>("house")
    const [moduleKind, setModuleKind] = useState<ModuleKind>("wall")
    const [libraryProp, setLibraryProp] = useState("")
    const [kit, setKit] = useState<Furniture>("table")
    const [markerKind, setMarkerKind] = useState<MarkerKind>("spawn")
    const [view, setView] = useState<ViewState>({ collision: false, player: false, markers: true, hidden: [], snap: true, covers: true })
    const [worlds, setWorlds] = useState<Summary[] | null>(null)
    const [storeError, setStoreError] = useState<string>()
    const [template, setTemplate] = useState<"empty" | (typeof GENERATE_TEMPLATES)[number]>("house")
    const [busy, setBusy] = useState(false)
    const [draft, setDraft] = useState<{ world: World; saved: Saved | null } | null>(null)
    const hostRef = useRef<HTMLDivElement>(null)
    const viewRef = useRef<WorldView | null>(null)
    const notify = props.notify
    const handlers = useRef<TerrainHandlers>({})
    const [tv, setTv] = useState(DEFAULT_TERRAIN_VIEW)
    const [perf, setPerf] = useState(false)
    const [stats, setStats] = useState<PerfStats>()
    const [walking, setWalking] = useState(false)
    const [drive,setDrive]=useState(false)
    const [playing,setPlaying]=useState<"play"|"pause">()
    const [importOpen, setImportOpen] = useState(false)
    const [gamesOpen, setGamesOpen] = useState(false)
    const [environmentOpen, setEnvironmentOpen] = useState(false)
    const [quality, setQuality] = useState<PreviewLevel>("medium")
    const [dynamicSea, setDynamicSea] = useState(false)
    const toggleEnvironment = () => {
        setGamesOpen(false)
        setImportOpen(false)
        setEnvironmentOpen(!environmentOpen)
    }
    useEffect(() => {
        if (gamesOpen || importOpen || tool === "terrain") setEnvironmentOpen(false)
    }, [gamesOpen, importOpen, tool])
    const [top, setTop] = useState(false)
    const [loaded, setLoaded] = useState<World>()
    const ready = !world.terrain || loaded === world
    const [hover, setHover] = useState<Hover>()
    const probe = useRef<Hover | undefined>(undefined)
    const terrainMode = tool === "terrain"
    useEffect(() => {
        installBrowserEnv(
            () => props.library.entries.map((e) => e.id),
            (m) => notify(m, "error")
        )
    }, [props.library.entries, notify])
    useEffect(() => {
        if (!props.active) {
            viewRef.current?.setWalk(false)
            return
        }
        if (!terrainMode && !perf && !playing) return
        const timer = setInterval(() => {
            if (terrainMode) setHover(probe.current)
            if (perf || playing) setStats(viewRef.current?.perf)
        }, 180)
        return () => clearInterval(timer)
    }, [terrainMode, perf, props.active,playing])
    useEffect(() => viewRef.current?.setTerrainView(tv), [tv])
    useEffect(() => {
        if (!terrainMode) handlers.current = {}
    }, [terrainMode])
    const toolRef = useRef<Tool>(tool)
    toolRef.current = tool
    const dirty = savedJson !== JSON.stringify(world)
    const levels = useMemo(() => [...new Set(world.rooms.map((r) => r.level))].sort((a, b) => a - b), [world.rooms])

    const initialMemory = useRef(memory)
    useEffect(() => {
        memory = { world, saved, sel }
    }, [world, saved, sel])
    // Draft in localStorage (debounced).
    useEffect(() => {
        const t = setTimeout(() => {
            try {
                if (dirty) {
                    const snapshot = JSON.stringify({ world, saved })
                    if (world.terrain) {
                        void uploadBlobs(world.terrain)
                            .then(() => {
                                if (history.current === world) localStorage.setItem(DRAFT_KEY, snapshot)
                            })
                            .catch((e) => notify("Draft: " + String(e), "error"))
                    } else localStorage.setItem(DRAFT_KEY, snapshot)
                } else localStorage.removeItem(DRAFT_KEY)
            } catch {
                /* quota */
            }
        }, 800)
        return () => clearTimeout(t)
    }, [world, saved, dirty])
    useEffect(() => {
        if (initialMemory.current) return
        try {
            const raw = localStorage.getItem(DRAFT_KEY)
            if (raw) setDraft(JSON.parse(raw))
        } catch {
            /* ignore */
        }
    }, [])

    const refreshList = useCallback(() => {
        api<{ worlds: Summary[] }>("world_list")
            .then((r) => (setWorlds(r.worlds), setStoreError(undefined)))
            .catch((e) => setStoreError(String((e as Error).message)))
    }, [])
    useEffect(refreshList, [refreshList])

    // ---------- Document ----------
    const commitWorld = useCallback(
        (next: World) => {
            try {
                history.set(parseWorld(next))
            } catch (e) {
                notify(String((e as Error).message), "error")
            }
        },
        [history, notify]
    )
    const edit = useCallback(
        (edits: WorldEdit[]) => {
            try {
                const next = applyWorldEdits(history.current, edits)
                const state = viewRef.current?.terrain.state
                if (edits.some(e => e.op !== "set_environment") && next.terrain && state && ready && [...next.props, ...next.blocks, ...next.markers, ...next.buildings].some((el) => el.ground)) {
                    state.update(next)
                    history.set(settle(next, state).world)
                } else history.set(next)
                return true
            } catch (e) {
                notify(String((e as Error).message), "error")
                return false
            }
        },
        [history, notify, ready]
    )
    const loadDoc = (w: World, s: Saved | null) => {
        history.reset(w)
        setSaved(s)
        setSavedJson(s ? JSON.stringify(w) : "")
        setSel(undefined)
        viewRef.current?.frame()
    }
    const openWorld = async (id: string, revision?: number) => {
        if (dirty && !confirm("Discard unsaved changes of " + world.name + "?")) return
        try {
            const r = await api<{ world: World }>("world_get", { id, revision })
            loadDoc(r.world, { id, revision: r.world.revision })
            setTimeout(() => viewRef.current?.frame(), 0)
        } catch (e) {
            notify(String((e as Error).message), "error")
        }
    }
    const createNew = async () => {
        if (dirty && !confirm("Discard unsaved changes of " + world.name + "?")) return
        const base = template === "empty" ? "New world" : template[0].toUpperCase() + template.slice(1)
        const taken = new Set((worlds ?? []).map((x) => x.name))
        let name = base
        for (let n = 2; taken.has(name); n++) name = base + " " + n
        setBusy(true)
        try {
            const r = await api<{ id: string; revision: number }>("world_create", { name, template, params: { seed: Math.floor(Math.random() * 1000) } })
            refreshList()
            const g = await api<{ world: World }>("world_get", { id: r.id })
            loadDoc(g.world, { id: r.id, revision: r.revision })
            setTimeout(() => viewRef.current?.frame(), 0)
        } catch (e) {
            if (e instanceof ApiError && e.code === "OFFLINE") {
                loadDoc(emptyWorld(name), null)
                notify("Local storage unavailable: created an unsaved world", "error")
            } else notify(String((e as Error).message), "error")
        } finally {
            setBusy(false)
        }
    }
    const save = useCallback(async () => {
        setBusy(true)
        try {
            const snapshot = history.current
            if (snapshot.terrain) {
                if (!ready) throw Error("Terrain data is still loading")
                await uploadBlobs(snapshot.terrain)
            }
            const r = await api<{ id: string; revision: number; check: { errors: number; warnings: number } }>("world_save", {
                world: snapshot,
                expectedRevision: saved?.id === snapshot.id ? saved.revision : 0,
            })
            const w = { ...snapshot, revision: r.revision }
            if (history.current === snapshot) history.reset(w)
            setSaved({ id: r.id, revision: r.revision })
            setSavedJson(JSON.stringify(w))
            localStorage.removeItem(DRAFT_KEY)
            refreshList()
            notify("Saved " + w.name + " r" + r.revision + (r.check.errors ? " · " + r.check.errors + " errors" : ""))
        } catch (e) {
            notify(e instanceof ApiError && e.code === "CONFLICT" ? "Conflict: a newer revision exists. Reopen the world to continue." : String((e as Error).message), "error")
        } finally {
            setBusy(false)
        }
    }, [history, saved, notify, refreshList, ready])
    const exportZip = async () => {
        setBusy(true)
        try {
            const approvals = (id: string) => props.metaOf(id)?.approvedRevision
            const viewEl = viewRef.current?.renderer.domElement
            if (!ready) throw Error("Terrain data is still loading")
            const pack = await worldPack(world, {
                terrain: world.terrain ? viewRef.current?.terrain.state : undefined,
                runtime: { "forma-terrain.js": terrainSource, "forma-world.js": worldSource },
                entries: props.library.entries,
                approved: approvals,
                preview: viewEl?.toDataURL("image/png"),
            })
            props.download(new Blob([packZip(pack.files) as BlobPart], { type: "application/zip" }), world.name.replace(/[^\w-]+/g, "_") + "-r" + world.revision + ".zip")
        } catch (e) {
            notify(String((e as Error).message), "error")
        } finally {
            setBusy(false)
        }
    }

    // ---------- Viewport ----------
    useEffect(() => {
        const host = hostRef.current
        if (!host) return
        const v = new WorldView(host, {
            stroke: (...a) => handlers.current.stroke?.(...a),
            point: (...a) => handlers.current.point?.(...a),
            brushWheel: (...a) => handlers.current.wheel?.(...a),
            probe: (h) => {
                probe.current = h
            },
            walkEnded: () => {setWalking(false);setPlaying(undefined)},
            pick: (s) => setSel(s),
            place: (p, n) => placeAt(p, n),
            moved: (d, yaw, scale) => moveSelection(d, yaw, scale),
        })
        viewRef.current = v
        return () => {
            v.dispose()
            viewRef.current = null
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])
    useEffect(() => viewRef.current?.setActive(props.active), [props.active])
    useEffect(() => {
        const v = viewRef.current
        if (!v) return
        let live = true
        async function renderWorld(viewport: WorldView) {
            if (world.terrain) {
                const missing = await fetchBlobs(world.terrain)
                if (!live) return
                if (missing.length) throw Error("Missing terrain tiles: " + missing.length)
                await primeGenerators(world.terrain, viewport.terrain.state).catch(() => 0)
            }
            if (!live) return
            viewport.setWorld(world, { entries: props.library.entries, approved: (id) => props.metaOf(id)?.approvedRevision })
            viewport.setSelection(sel)
            setLoaded(world)
        }
        void renderWorld(v).catch((e) => {
            if (live) notify(String(e), "error")
        })
        return () => {
            live = false
        }
    }, [world, props.library.entries]) // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => viewRef.current?.setView(view), [view, world.settings.grid])
    useEffect(() => viewRef.current?.setSelection(sel), [sel, world])
    useEffect(() => {
        const v = viewRef.current
        if (!v) return
        v.setTool(tool === "rotate" ? "rotate" : tool === "scale" ? "scale" : "translate")
        const size: Vec3 | undefined =
            tool === "point" ? [.16,.16,.16] : tool === "block"
                ? blockSize
                : tool === "room"
                  ? [roomSize[0], 2.8, roomSize[1]]
                  : tool === "building"
                    ? [TYPE_PRESETS[buildingType].size[0], 3 * TYPE_PRESETS[buildingType].storeys, TYPE_PRESETS[buildingType].size[1]]
                    : tool === "module"
                      ? moduleSize(moduleKind)
                      : tool === "prop"
                        ? FURNITURE_DEFS[kit].size
                        : tool === "marker"
                          ? [0.6, 1.8, 0.6]
                          : tool === "collider"
                            ? [1, 1, 1]
                            : tool === "player"
                              ? [0.6, 1.8, 0.6]
                              : undefined
        v.setGhost(size)
    }, [tool, blockSize, roomSize, buildingType, moduleKind, kit])

    // Live validation (debounced).
    const [check, setCheck] = useState<Validation>()
    useEffect(() => {
        const t = setTimeout(() => {
            try {
                setCheck(validateWorld(world))
            } catch {
                setCheck(undefined)
            }
        }, 250)
        return () => clearTimeout(t)
    }, [world])

    // ---------- Placement ----------
    const placeRef = useRef<(p: Vec3, n: Vec3) => void>(() => {})
    const placeAt = (p: Vec3, n: Vec3) => placeRef.current(p, n)
    placeRef.current = (p, n) => {
        const w = history.current
        const g = w.settings.grid
        const s = (v: number) => (view.snap ? snapTo(v, g) : mm(v))
        // Points on vertical faces drop to the floor below.
        const y = n[1] > 0.5 ? mm(p[1]) : 0
        const t = toolRef.current
        if(t==="point"){picker.current?.([s(p[0]),mm(p[1]),s(p[2])]);pick();return}
        if (t === "player") {
            viewRef.current?.setPlayer([p[0], y, p[2]])
            setView((v) => ({ ...v, player: true }))
            return
        }
        if (t === "block") {
            const id = nextId(w, "k")
            if (edit([{ op: "add", coll: "blocks", item: { id, shape: blockShape, position: [s(p[0]), y, s(p[2])], size: blockSize } }])) setSel({ coll: "blocks", id })
        } else if (t === "module") {
            const id = nextId(w, "m")
            const m = { id, kind: moduleKind, position: [s(p[0]), y, s(p[2])] as Vec3, yaw: 0, size: moduleSize(moduleKind) }
            const snapped = view.snap ? snapModule(w, m).position : m.position
            if (edit([{ op: "add", coll: "modules", item: { ...m, position: snapped } }])) setSel({ coll: "modules", id })
        } else if (t === "room") {
            try {
                const r = addRoom(w, { center: [s(p[0]), s(p[2])], size: roomSize, fn: roomFn, y: w.terrain ? y + 0.15 : y < 0.1 ? 0.15 : y })
                commitWorld(r.world)
                setSel({ coll: "rooms", id: r.created.rooms[0] })
                if (r.notes.length) notify(r.notes.join(" · "))
            } catch (e) {
                notify(String((e as Error).message), "error")
            }
        } else if (t === "building") {
            try {
                const r = addBuilding(w, { type: buildingType, y: w.terrain ? y + 0.15 : undefined, center: [s(p[0]), s(p[2])], furnish: true, seed: Math.floor(Math.random() * 1000) })
                commitWorld(r.world)
                setSel({ coll: "buildings", id: r.created.buildings[0] })
                if (r.notes.length) notify(r.notes.join(" · "))
            } catch (e) {
                notify(String((e as Error).message), "error")
            }
        } else if (t === "prop") {
            const id = nextId(w, "p")
            const room = roomAt(w, [p[0], y, p[2]])
            const r = w.rooms.find((x) => x.id === room)
            if (
                edit([
                    {
                        op: "add",
                        coll: "props",
                        item: { id, ...(libraryProp ? { ref: JSON.parse(libraryProp) } : { kit }), position: [s(p[0]), y, s(p[2])], ...(r ? { room: r.id, level: r.level } : {}) },
                    },
                ])
            )
                setSel({ coll: "props", id })
        } else if (t === "marker") {
            const id = nextId(w, markerKind === "spawn" ? "spawn" : markerKind === "checkpoint" ? "cp" : markerKind)
            if (edit([{ op: "add", coll: "markers", item: { id, kind: markerKind, position: [s(p[0]), y, s(p[2])], ...(markerKind === "trigger" ? { size: [3, 2.5, 3] } : {}) } }]))
                setSel({ coll: "markers", id })
        } else if (t === "collider") {
            const id = nextId(w, "c")
            if (edit([{ op: "add", coll: "colliders", item: { id, shape: "box", position: [s(p[0]), mm(y + 0.5), s(p[2])], size: [1, 1, 1] } }])) setSel({ coll: "colliders", id })
        }
    }

    // ---------- Moving ----------
    const moveRef = useRef<(d: Vec3, yaw: number, scale?: Vec3) => void>(() => {})
    const moveSelection = (d: Vec3, yaw: number, scale?: Vec3) => moveRef.current(d, yaw, scale)
    moveRef.current = (d, yaw, scale) => {
        if (!sel) return
        const w = history.current
        const add = (p: Vec3): Vec3 => [mm(p[0] + d[0]), mm(p[1] + d[1]), mm(p[2] + d[2])]
        const edits: WorldEdit[] = []
        const moveRoom = (r: Room) => {
            edits.push({ op: "update", coll: "rooms", id: r.id, patch: { min: [mm(r.min[0] + d[0]), mm(r.min[1] + d[2])], y: mm(r.y + d[1]) } })
            for (const p of w.props) if (p.room === r.id) edits.push({ op: "update", coll: "props", id: p.id, patch: { position: add(p.position) } })
            for (const m of w.markers) if (m.room === r.id) edits.push({ op: "update", coll: "markers", id: m.id, patch: { position: add(m.position) } })
        }
        if (sel.coll === "rooms") moveRoom(w.rooms.find((r) => r.id === sel.id)!)
        else if (sel.coll === "buildings") {
            const b = w.buildings.find((x) => x.id === sel.id)!
            edits.push({ op: "update", coll: "buildings", id: b.id, patch: { min: [mm(b.min[0] + d[0]), mm(b.min[1] + d[2])], y: mm(b.y + d[1]) } })
            for (const r of w.rooms) if (r.building === b.id) moveRoom(r)
            for (const m of w.modules) if (m.building === b.id) edits.push({ op: "update", coll: "modules", id: m.id, patch: { position: add(m.position) } })
        } else if ((TRANSFORM_COLLECTIONS as readonly string[]).includes(sel.coll)) {
            // World-space gizmo change -> the element's own fields (parents, quaternions, per-axis scale).
            edits.push(...gizmoEdits(w, sel.coll, sel.id, { delta: d, yaw, scale }))
        }
        edit(edits)
    }

    const remove = useCallback(() => {
        if (!sel) return
        if (edit([{ op: "remove", coll: sel.coll, id: sel.id }])) setSel(undefined)
    }, [sel, edit])
    const duplicate = useCallback(() => {
        if (!sel || sel.coll === "rooms" || sel.coll === "buildings" || sel.coll === "connections") return
        const w = history.current
        const el = (w[sel.coll] as { id: string; position: Vec3 }[]).find((x) => x.id === sel.id)
        if (!el) return
        const id = nextId(w, sel.id.replace(/\d+$/, "") || "x")
        const g = w.settings.grid
        if (edit([{ op: "add", coll: sel.coll, item: { ...el, id, position: [mm(el.position[0] + Math.max(g, 1)), el.position[1], el.position[2]] } }])) setSel({ coll: sel.coll, id })
    }, [sel, edit, history])

    // ---------- Keyboard ----------
    useEffect(() => {
        if (!props.active) return
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement
            if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return
            if (viewRef.current?.walking || (terrainMode && handlers.current.key?.(e))) return
            const k = e.key.toLowerCase()
            if ((e.ctrlKey || e.metaKey) && k === "z") (e.preventDefault(), e.shiftKey ? history.redo() : history.undo())
            else if ((e.ctrlKey || e.metaKey) && k === "y") (e.preventDefault(), history.redo())
            else if ((e.ctrlKey || e.metaKey) && k === "s") (e.preventDefault(), void save())
            else if ((e.ctrlKey || e.metaKey) && k === "d") (e.preventDefault(), duplicate())
            else if (e.ctrlKey || e.metaKey || e.altKey) return
            else if (k === "delete" || k === "backspace") remove()
            else if (k === "escape") (setTool("select"), setSel(undefined), setEnvironmentOpen(false))
            else if (k === "w") setTool("select")
            else if (k === "e") setTool("rotate")
            else if (k === "s") setTool("scale")
            else if (k === "b") setTool("block")
            else if (k === "r") setTool("room")
            else if (k === "c") setView((v) => ({ ...v, collision: !v.collision }))
            else if (k === "p") setView((v) => ({ ...v, player: !v.player }))
            else if (k === "g") setView((v) => ({ ...v, snap: !v.snap }))
            else if (k === "f") viewRef.current?.frameSelection()
            else return
        }
        window.addEventListener("keydown", onKey)
        return () => window.removeEventListener("keydown", onKey)
    }, [props.active, history, save, duplicate, remove, terrainMode])

    // ---------- Inspector ----------
    const upd = (coll: Collection, id: string, patch: Record<string, unknown>) => edit([{ op: "update", coll, id, patch }])
    const inspector = () => {
        if (!sel) return worldSettings()
        const el = (world[sel.coll] as { id: string }[]).find((x) => x.id === sel.id)
        if (!el) return worldSettings()
        const linked = el as { ground?: { offset: number; align: boolean }; room?: string }
        const link = linked.ground
        const head = (
            <>
                <h3 className="sc-insp-title">
                    {sel.coll.replace(/s$/, "")} <span className="sc-meta">{sel.id}</span>
                </h3>
                {world.terrain && ready && !linked.room && ["props", "blocks", "markers", "buildings"].includes(sel.coll) && (
                    <>
                        <Row label="Terrain">
                            <Check label="Follow ground" value={!!link} onChange={(v) => upd(sel.coll, el.id, { ground: v ? { offset: 0, align: false } : undefined })} />
                        </Row>
                        {link && (
                            <Row label="Offset (m)">
                                <Num value={link.offset} step={0.05} onChange={(offset) => upd(sel.coll, el.id, { ground: { ...link, offset } })} />
                                {sel.coll === "props" && <Check label="Tilt" value={link.align} onChange={(align) => upd(sel.coll, el.id, { ground: { ...link, align } })} />}
                            </Row>
                        )}
                    </>
                )}
            </>
        )
        const actions = (
            <div className="sc-actions">
                <button type="button" className="sc-btn" onClick={() => viewRef.current?.frameSelection()}>
                    <Focus size={13} /> Frame
                </button>
                {!["rooms", "buildings", "connections"].includes(sel.coll) && (
                    <button type="button" className="sc-btn" onClick={duplicate}>
                        <Copy size={13} /> Duplicate
                    </button>
                )}
                <button type="button" className="sc-btn is-danger" onClick={remove}>
                    <Trash size={13} /> Delete
                </button>
            </div>
        )
        if (sel.coll === "rooms") {
            const r = el as Room
            return (
                <>
                    {head}
                    <Row label="Name">
                        <input
                            className="sc-input"
                            value={r.name ?? ""}
                            placeholder={r.fn}
                            onChange={(e) => upd("rooms", r.id, { name: e.target.value || undefined })}
                            onKeyDown={(e) => e.stopPropagation()}
                        />
                    </Row>
                    <Row label="Function">
                        <Select value={r.fn} options={ROOM_FUNCTIONS} onChange={(fn) => upd("rooms", r.id, { fn })} />
                    </Row>
                    <Row label="Min x/z">
                        <Vec value={r.min} labels="XZ" step={world.settings.grid} onChange={(v) => upd("rooms", r.id, { min: v })} />
                    </Row>
                    <Row label="Size">
                        <Vec value={r.size} labels="XZ" step={world.settings.grid} onChange={(v) => upd("rooms", r.id, { size: v })} />
                    </Row>
                    <Row label="Floor y / h">
                        <div className="sc-vec">
                            <Num label="Y" value={r.y} onChange={(y) => upd("rooms", r.id, { y })} />
                            <Num label="H" value={r.height} min={1} onChange={(height) => upd("rooms", r.id, { height })} />
                            <Num label="L" value={r.level} step={1} digits={0} onChange={(level) => upd("rooms", r.id, { level: Math.round(level) })} />
                        </div>
                    </Row>
                    <Row label="Floor">
                        <Select value={r.floor} options={MATERIALS} onChange={(floor) => upd("rooms", r.id, { floor })} />
                    </Row>
                    <Row label="Walls">
                        <Select value={r.wall} options={MATERIALS} onChange={(wall) => upd("rooms", r.id, { wall })} />
                    </Row>
                    <Row label="Slabs">
                        <Check label="Floor" value={r.floorSlab} onChange={(floorSlab) => upd("rooms", r.id, { floorSlab })} />
                        <Check label="Ceiling" value={r.ceiling} onChange={(ceiling) => upd("rooms", r.id, { ceiling })} />
                    </Row>
                    <Row label="Open sides">
                        {SIDES.map((s) => (
                            <Check key={s} label={s} value={r.open.includes(s)} onChange={(on) => upd("rooms", r.id, { open: on ? [...r.open, s] : r.open.filter((x) => x !== s) })} />
                        ))}
                    </Row>
                    <Section title={"Openings (" + r.openings.length + ")"}>
                        {r.openings.map((o) => (
                            <div key={o.id} className="wd-opening">
                                <span className="sc-meta">{o.id}</span>
                                <Select
                                    value={o.kind}
                                    options={["door", "window", "arch"] as const}
                                    onChange={(kind) => edit([{ op: "update_opening", room: r.id, id: o.id, patch: { kind, sill: kind === "window" ? 0.9 : 0 } }])}
                                />
                                <Select value={o.side} options={SIDES} onChange={(side) => edit([{ op: "update_opening", room: r.id, id: o.id, patch: { side } }])} />
                                <Num label="at" value={o.at} step={0.1} onChange={(at) => edit([{ op: "update_opening", room: r.id, id: o.id, patch: { at } }])} />
                                <Num label="w" value={o.width} step={0.1} onChange={(width) => edit([{ op: "update_opening", room: r.id, id: o.id, patch: { width } }])} />
                                <Num label="h" value={o.height} step={0.1} onChange={(height) => edit([{ op: "update_opening", room: r.id, id: o.id, patch: { height } }])} />
                                <IB icon={<Trash size={12} />} label="Remove opening" danger onClick={() => edit([{ op: "remove_opening", room: r.id, id: o.id }])} />
                            </div>
                        ))}
                        <div className="sc-actions">
                            {(["door", "window"] as const).map((kind) => (
                                <button
                                    key={kind}
                                    type="button"
                                    className="sc-btn"
                                    onClick={() => {
                                        const side: Side = (["s", "e", "n", "w"] as Side[]).find((s) => !r.open.includes(s)) ?? "s"
                                        const len = side === "n" || side === "s" ? r.size[0] : r.size[1]
                                        edit([
                                            {
                                                op: "add_opening",
                                                room: r.id,
                                                opening: { side, kind, at: mm(len / 2), width: kind === "door" ? 0.9 : 1.2, height: kind === "door" ? 2.1 : 1.3, sill: kind === "door" ? 0 : 0.9 },
                                            },
                                        ])
                                    }}
                                >
                                    <DoorOpen size={13} /> Add {kind}
                                </button>
                            ))}
                        </div>
                    </Section>
                    <div className="sc-actions">
                        <button type="button" className="sc-btn" onClick={() => commitWorld(furnish(world, [r.id], { replace: true, seed: Math.floor(Math.random() * 1000) }).world)}>
                            <Sofa size={13} /> Furnish
                        </button>
                    </div>
                    {actions}
                </>
            )
        }
        if (sel.coll === "buildings") {
            const b = el as World["buildings"][number]
            return (
                <>
                    {head}
                    <Row label="Name">
                        <input className="sc-input" value={b.name} onChange={(e) => e.target.value.trim() && upd("buildings", b.id, { name: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
                    </Row>
                    <p className="sc-hint">
                        {b.type} · {b.size[0]} × {b.size[1]} m · {b.storeys} storeys of {b.storeyHeight} m · {world.rooms.filter((r) => r.building === b.id).length} rooms
                    </p>
                    <Row label="Facade">
                        <Select value={b.facade} options={MATERIALS} onChange={(facade) => upd("buildings", b.id, { facade })} />
                    </Row>
                    <Row label="Roof">
                        <Select value={b.roof.type} options={["flat", "gable", "shed", "none"] as const} onChange={(type) => upd("buildings", b.id, { roof: { ...b.roof, type } })} />
                        <Select value={b.roof.material} options={MATERIALS} onChange={(material) => upd("buildings", b.id, { roof: { ...b.roof, material } })} />
                    </Row>
                    <Row label="Pitch / over">
                        <div className="sc-vec">
                            <Num label="°" value={b.roof.pitch} step={1} onChange={(pitch) => upd("buildings", b.id, { roof: { ...b.roof, pitch } })} />
                            <Num label="m" value={b.roof.overhang} step={0.05} onChange={(overhang) => upd("buildings", b.id, { roof: { ...b.roof, overhang } })} />
                        </div>
                    </Row>
                    <div className="sc-actions">
                        <button
                            type="button"
                            className="sc-btn"
                            onClick={() =>
                                commitWorld(
                                    furnish(
                                        world,
                                        world.rooms.filter((r) => r.building === b.id).map((r) => r.id),
                                        { replace: true, seed: Math.floor(Math.random() * 1000) }
                                    ).world
                                )
                            }
                        >
                            <Sofa size={13} /> Refurnish
                        </button>
                    </div>
                    <p className="sc-hint">Move the building with the gizmo; its rooms, stairs and furniture follow. Delete removes its rooms and kit pieces.</p>
                    {actions}
                </>
            )
        }
        const e = el as {
            id: string
            position: Vec3
            yaw?: number
            size?: Vec3
            material?: string
            kind?: string
            shape?: string
            collider?: "auto" | "none"
            trigger?: boolean
            kit?: string
            ref?: { asset: string }
        }
        return (
            <>
                {head}
                {e.kind && sel.coll === "markers" && (
                    <Row label="Kind">
                        <Select value={e.kind as MarkerKind} options={MARKER_KINDS} onChange={(kind) => upd("markers", e.id, { kind })} />
                    </Row>
                )}
                {e.kind && sel.coll === "modules" && <p className="sc-hint">Kit module: {e.kind}</p>}
                {e.shape && sel.coll === "blocks" && (
                    <Row label="Shape">
                        <Select value={e.shape as (typeof BLOCK_SHAPES)[number]} options={BLOCK_SHAPES} onChange={(shape) => upd("blocks", e.id, { shape })} />
                    </Row>
                )}
                {sel.coll === "props" && (
                    <p className="sc-hint">
                        {e.kit ? "Kit furniture: " + e.kit : "Library asset: " + e.ref?.asset + ((el as TEl).ref?.revision ? " r" + (el as TEl).ref!.revision : "")}
                        {(el as TEl).name ? " · " + (el as TEl).name : ""}
                    </p>
                )}
                {sel.coll === "lights" && lightRows(el as World["lights"][number])}
                {sel.coll === "meshes" && (
                    <>
                        <p className="sc-hint">
                            Editable mesh ({(el as World["meshes"][number]).kind}) · {(el as World["meshes"][number]).data.index ? "indexed" : "triangles"}
                        </p>
                        <Row label="Status">
                            <Check
                                label="Draft"
                                title="Imported raw geometry is a draft until it has been reviewed in Forma (AGENTS.md)"
                                value={(el as World["meshes"][number]).draft}
                                onChange={(draft) => upd("meshes", e.id, { draft })}
                            />
                            <Select value={(el as World["meshes"][number]).collider} options={["none", "box"] as const} onChange={(collider) => upd("meshes", e.id, { collider })} />
                        </Row>
                    </>
                )}
                {(sel.coll === "blocks" || sel.coll === "meshes" || sel.coll === "groups") && (
                    <Row label="Runtime">
                        <Check
                            label="Dynamic"
                            title="Moved by the game: exported as its own node (groups: one node with everything inside), never batched"
                            value={!!(el as { dynamic?: boolean }).dynamic}
                            onChange={(dynamic) => upd(sel.coll as "blocks" | "meshes" | "groups", e.id, { dynamic: dynamic || undefined })}
                        />
                    </Row>
                )}
                {(el as TEl).import && (
                    <p className="sc-hint" title={(el as TEl).import!.key}>
                        Imported from {(el as TEl).import!.source} · {(el as TEl).import!.name ?? (el as TEl).import!.key.slice(0, 40)}
                    </p>
                )}
                <Row label="Position">
                    <Vec value={e.position} step={world.settings.grid} onChange={(position) => upd(sel.coll, e.id, { position })} />
                </Row>
                {transformRows(sel.coll, el as TEl)}
                {!e.ref && (e.size || sel.coll === "props") && (
                    <Row label="Size">
                        <Vec value={e.size ?? (e.kit ? FURNITURE_DEFS[e.kit as Furniture].size : [1, 1, 1])} labels="WHD" step={0.1} onChange={(size) => upd(sel.coll, e.id, { size })} />
                    </Row>
                )}
                {sel.coll === "blocks" && (el as World["blocks"][number]).color !== undefined && (
                    <Row label="Colour">
                        <ColorField title="Block colour" value={(el as World["blocks"][number]).color ?? "#888888"} onChange={(color) => upd("blocks", e.id, { color })} />
                    </Row>
                )}
                {(sel.coll === "blocks" || sel.coll === "modules" || sel.coll === "meshes" || (sel.coll === "props" && e.kit)) && (
                    <Row label="Material">
                        <Select value={e.material ?? (e.kit ? FURNITURE_DEFS[e.kit as Furniture].main : "concrete")} options={MATERIALS} onChange={(material) => upd(sel.coll, e.id, { material })} />
                    </Row>
                )}
                {e.collider !== undefined && (
                    <Row label="Collider">
                        <Select value={e.collider} options={["auto", "none"] as const} onChange={(collider) => upd(sel.coll, e.id, { collider })} />
                    </Row>
                )}
                {sel.coll === "colliders" && (
                    <Row label="Trigger">
                        <Check label="Trigger volume" value={!!e.trigger} onChange={(trigger) => upd("colliders", e.id, { trigger })} />
                    </Row>
                )}
                {actions}
            </>
        )
    }
    type TEl = {
        id: string
        position: Vec3
        yaw?: number
        rotation?: Vec3
        quaternion?: [number, number, number, number]
        pitch?: number
        roll?: number
        scale?: ScaleField
        pivot?: Vec3
        parent?: string
        name?: string
        ref?: { asset: string; revision?: number }
        import?: { source: string; key: string; name?: string }
    }
    /** Transform Inspector: position (above), rotation XYZ, quaternion, scale XYZ, mirror, parent, pivot, shear check. */
    const transformRows = (coll: Collection, el: TEl) => {
        if (!(TRANSFORM_COLLECTIONS as readonly string[]).includes(coll) || coll === "lights") return null
        const scalable = coll === "props" || coll === "meshes" || coll === "groups"
        const parentable = coll !== "markers" && coll !== "modules"
        const sv = scaleVec(el.scale)
        const m = new TransformResolver(world.groups).world(el)
        const d = decompose(m)
        const below = new Set<string>()
        if (coll === "groups") for (const g of world.groups) for (let p: string | undefined = g.id; p; p = world.groups.find((x) => x.id === p)?.parent) if (p === el.id) below.add(g.id)
        const tryPatch = (f: () => Record<string, unknown>) => {
            try {
                upd(coll, el.id, f())
            } catch (err) {
                notify(String((err as Error).message), "error")
            }
        }
        return (
            <>
                {(el.yaw !== undefined || el.rotation || el.quaternion) && (
                    <Row label="Rotation °">
                        <Vec value={eulerDegrees(el)} step={15} onChange={(v) => upd(coll, el.id, rotationPatch(v as Vec3))} />
                    </Row>
                )}
                {el.quaternion && <p className="sc-hint">Quaternion {el.quaternion.map((x) => fmt(x, 4)).join(" ")}</p>}
                {scalable && (
                    <>
                        <Row label="Scale">
                            <Vec value={sv} step={0.05} onChange={(v) => upd(coll, el.id, { scale: scaleField(v.map((x) => (Math.abs(x) < 0.0001 ? 0.0001 : x)) as Vec3) })} />
                        </Row>
                        <Row label="">
                            <Check label="Uniform" value={typeof el.scale !== "object"} onChange={(u) => upd(coll, el.id, { scale: u ? Math.abs(sv[1]) : [sv[0], sv[1], sv[2]] })} />
                            <Check label="Mirror X" value={sv[0] < 0} onChange={(on) => upd(coll, el.id, { scale: scaleField([on ? -Math.abs(sv[0]) : Math.abs(sv[0]), sv[1], sv[2]]) })} />
                        </Row>
                    </>
                )}
                {parentable && (
                    <Row label="Parent">
                        <select className="sc-input" value={el.parent ?? ""} onKeyDown={(ev) => ev.stopPropagation()} onChange={(ev) => tryPatch(() => reparentPatch(world, el, ev.target.value || undefined))}>
                            <option value="">(world)</option>
                            {world.groups
                                .filter((g) => g.id !== el.id && !below.has(g.id))
                                .map((g) => (
                                    <option key={g.id} value={g.id}>
                                        {g.name ?? g.id}
                                    </option>
                                ))}
                        </select>
                    </Row>
                )}
                {scalable && (
                    <Row label="Pivot">
                        <Vec value={el.pivot ?? [0, 0, 0]} step={0.1} onChange={(v) => upd(coll, el.id, { pivot: v.some((x) => x) ? v : undefined })} />
                    </Row>
                )}
                {(el.parent || el.pivot) && (
                    <p className="sc-hint">
                        World {d.position.map((x) => fmt(x, 2)).join(" / ")} m{d.mirrored ? " · mirrored" : ""}
                    </p>
                )}
                {d.shear > SHEAR_TOLERANCE && <p className="sc-warn">Sheared by its parents ({fmt(d.shear, 4)}): exported as baked geometry.</p>}
            </>
        )
    }
    const lightRows = (l: World["lights"][number]) => (
        <>
            <Row label="Kind">
                <Select value={l.kind} options={LIGHT_KINDS} onChange={(kind) => upd("lights", l.id, { kind })} />
            </Row>
            <Row label="Colour">
                <ColorField title="Light colour" value={l.color} onChange={(color) => upd("lights", l.id, { color })} />
                <Num label="I" value={l.intensity} step={0.1} min={0} onChange={(intensity) => upd("lights", l.id, { intensity })} />
            </Row>
            {l.target && (
                <Row label="Target">
                    <Vec value={l.target} step={0.5} onChange={(target) => upd("lights", l.id, { target })} />
                </Row>
            )}
            <Row label="Shadow">
                <Check label="Cast shadow" value={l.castShadow} onChange={(castShadow) => upd("lights", l.id, { castShadow })} />
            </Row>
        </>
    )
    const worldSettings = () => (
        <>
            <h3 className="sc-insp-title">World</h3>
            <Row label="Name">
                <input className="sc-input" value={world.name} onChange={(e) => e.target.value.trim() && edit([{ op: "rename", name: e.target.value }])} onKeyDown={(e) => e.stopPropagation()} />
            </Row>
            <Row label="Grid / wall">
                <div className="sc-vec">
                    <Num label="G" value={world.settings.grid} step={0.05} min={0.001} onChange={(grid) => edit([{ op: "set_settings", settings: { grid } }])} />
                    <Num label="W" value={world.settings.wall} step={0.05} min={0.02} onChange={(wall) => edit([{ op: "set_settings", settings: { wall } }])} />
                    <Num label="S" value={world.settings.slab} step={0.05} min={0.02} onChange={(slab) => edit([{ op: "set_settings", settings: { slab } }])} />
                </div>
            </Row>
            <Row label="Player">
                <div className="sc-vec">
                    <Num label="H" value={world.settings.player.height} step={0.05} onChange={(height) => edit([{ op: "set_settings", settings: { player: { ...world.settings.player, height } } }])} />
                    <Num label="R" value={world.settings.player.radius} step={0.05} onChange={(radius) => edit([{ op: "set_settings", settings: { player: { ...world.settings.player, radius } } }])} />
                    <Num label="St" value={world.settings.player.step} step={0.05} onChange={(step) => edit([{ op: "set_settings", settings: { player: { ...world.settings.player, step } } }])} />
                </div>
            </Row>
            <button type="button" className="sc-btn" onClick={toggleEnvironment}><Sun size={13} /> Environment &amp; Lighting</button>
            <Row label="Base rig">
                <Select
                    value={world.environment.preset}
                    options={Object.keys(ENVIRONMENTS) as (keyof typeof ENVIRONMENTS)[]}
                    onChange={(preset) => edit([{ op: "set_environment", environment: { preset } }])}
                />
                <Select value={world.environment.shadows} options={["off", "low", "high"] as const} onChange={(shadows) => edit([{ op: "set_environment", environment: { shadows } }])} />
            </Row>
            <Row label="Background">
                <Check label="Own" value={!!world.environment.background} onChange={(on) => edit([{ op: "set_environment", environment: { background: on ? "#9ab8d0" : undefined } }])} />
                {world.environment.background && (
                    <ColorField title="Background colour" value={world.environment.background} onChange={(background) => edit([{ op: "set_environment", environment: { background } }])} />
                )}
                {world.environment.fog.enabled && (
                    <ColorField title="Fog colour" value={world.environment.fogColor ?? world.environment.background ?? "#ffffff"} onChange={(fogColor) => edit([{ op: "set_environment", environment: { fogColor } }])} />
                )}
            </Row>
            <Row label="Lights">
                <Check
                    label="Preset rig"
                    title="Off: only the world's own lights (imported maps)"
                    value={world.environment.presetLights !== false}
                    onChange={(presetLights) => edit([{ op: "set_environment", environment: { presetLights } }])}
                />
                <span className="sc-meta">{world.lights.length} own</span>
            </Row>
            <Row label="Ground">
                <Vec value={world.ground.size} labels="XZ" step={10} onChange={(size) => edit([{ op: "set_ground", ground: { size } }])} />
            </Row>
            <Row label="">
                <Select value={world.ground.material} options={MATERIALS} onChange={(material) => edit([{ op: "set_ground", ground: { material } }])} />
                <Check label="Visible" value={world.ground.visible} onChange={(visible) => edit([{ op: "set_ground", ground: { visible } }])} />
            </Row>
            <p className="sc-hint">1 unit = 1 m. Click an element to select it, W/E switch move/rotate, G toggles snapping, C the collision view, P the player reference.</p>
        </>
    )

    // ---------- Outliner ----------
    const [query, setQuery] = useState("")
    const [open, setOpen] = useState<Record<string, boolean>>({})
    const row = (coll: Collection, id: string, label: ReactNode, depth = 0, extra?: ReactNode) => (
        <button
            key={coll + id}
            type="button"
            className={"sc-tree-row" + (sel?.coll === coll && sel.id === id ? " is-selected" : "")}
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={() => setSel({ coll, id })}
            onDoubleClick={() => (setSel({ coll, id }), setTimeout(() => viewRef.current?.frameSelection(), 0))}
        >
            <span className="sc-tree-name">{label}</span>
            {extra}
        </button>
    )
    const q = query.trim().toLowerCase()
    const match = (...s: (string | undefined)[]) => !q || s.some((x) => x?.toLowerCase().includes(q))
    const group = (key: string, title: string, count: number, children: ReactNode) =>
        count ? (
            <div key={key} className="wd-group">
                <button type="button" className="sc-tree-row wd-group-head" onClick={() => setOpen((o) => ({ ...o, [key]: !(o[key] ?? true) }))}>
                    {(open[key] ?? true) ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <span className="sc-tree-name">{title}</span>
                    <span className="sc-meta">{count}</span>
                </button>
                {(open[key] ?? true) && children}
            </div>
        ) : null
    const assetNames = useMemo(() => new Map(props.library.entries.map((e) => [e.id, e.asset.name])), [props.library.entries])
    const free = world.rooms.filter((r) => !r.building && match(r.id, r.name, r.fn))

    const issues = check ? [...check.errors.map((x) => ({ ...x, level: "error" as const })), ...check.warnings.map((x) => ({ ...x, level: "warn" as const }))] : []
    const selectById = (id?: string) => {
        if (!id) return
        const base = id.split(":")[0]
        for (const c of ["rooms", "buildings", "modules", "blocks", "props", "meshes", "groups", "lights", "markers", "colliders"] as Collection[])
            if ((world[c] as { id: string }[]).some((x) => x.id === base)) return setSel({ coll: c, id: base })
    }

    return (
        <div className="sc-root wd-root">
            <aside className="sc-left">
                <div className="sc-panel sc-scenes">
                    <div className="sc-panel-head">
                        <span>Worlds</span>
                        <div className="sc-panel-actions">
                            <IB icon={<RefreshCw size={14} />} label="Reload list" onClick={refreshList} />
                        </div>
                    </div>
                    {draft && (
                        <div className="sc-draft">
                            <span>Unsaved draft of {draft.world.name}</span>
                            <button type="button" className="sc-btn sc-btn-sm" onClick={() => (loadDoc(draft.world, draft.saved), setSavedJson(""), setDraft(null))}>
                                Restore
                            </button>
                            <button type="button" className="sc-btn sc-btn-sm" onClick={() => (localStorage.removeItem(DRAFT_KEY), setDraft(null))}>
                                Discard
                            </button>
                        </div>
                    )}
                    <div className="wd-new">
                        <Select value={template} options={["empty", ...GENERATE_TEMPLATES] as const} onChange={setTemplate} title="Template for the new world" />
                        <button type="button" className="sc-btn" disabled={busy} onClick={createNew}>
                            <FilePlus size={13} /> New
                        </button>
                    </div>
                    <div className="sc-current">
                        <strong>{world.name}</strong>
                        <span className="sc-meta">
                            {saved ? "r" + saved.revision : "not saved"}
                            {dirty && <span className="sc-dirty"> · modified</span>}
                        </span>
                    </div>
                    <ul className="sc-scene-list">
                        {storeError && <li className="sc-error">World storage unavailable: {storeError}</li>}
                        {worlds?.map((s) => (
                            <li key={s.id}>
                                <button type="button" className={"sc-tree-row" + (saved?.id === s.id ? " is-selected" : "")} onClick={() => openWorld(s.id)} title={s.id}>
                                    <Building2 size={13} />
                                    <span className="sc-tree-name">{s.name}</span>
                                    <span className="sc-meta">
                                        {s.rooms} rooms · r{s.revision}
                                    </span>
                                </button>
                            </li>
                        ))}
                        {worlds && !worlds.length && <li className="sc-hint">No saved worlds yet.</li>}
                    </ul>
                </div>
                <div className="sc-panel sc-outliner">
                    <div className="sc-panel-head">
                        <span>Outliner</span>
                    </div>
                    <label className="sc-search">
                        <input placeholder="Filter…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
                    </label>
                    <div className="sc-tree">
                        {world.buildings.map((b) => {
                            const rooms = world.rooms.filter((r) => r.building === b.id && match(r.id, r.name, r.fn, b.name))
                            const lv = [...new Set(rooms.map((r) => r.level))].sort((x, y) => x - y)
                            return group(
                                "b:" + b.id,
                                b.name,
                                rooms.length,
                                <>
                                    {row(
                                        "buildings",
                                        b.id,
                                        <>
                                            <House size={12} /> {b.type}
                                        </>,
                                        1
                                    )}
                                    {lv.map((l) => (
                                        <div key={l}>
                                            <div className="wd-level">Storey {l}</div>
                                            {rooms.filter((r) => r.level === l).map((r) => row("rooms", r.id, r.name ?? r.fn, 2, <span className="sc-meta">{r.id}</span>))}
                                        </div>
                                    ))}
                                </>
                            )
                        })}
                        {group(
                            "rooms",
                            "Rooms",
                            free.length,
                            free.map((r) => row("rooms", r.id, r.name ?? r.fn, 1, <span className="sc-meta">{r.id}</span>))
                        )}
                        {group(
                            "blocks",
                            "Blockout",
                            world.blocks.length,
                            world.blocks.filter((k) => match(k.id, k.name, k.shape)).map((k) => row("blocks", k.id, k.name ?? k.shape, 1, <span className="sc-meta">{k.id}</span>))
                        )}
                        {group(
                            "modules",
                            "Kit modules",
                            world.modules.length,
                            world.modules.filter((m) => match(m.id, m.kind)).map((m) => row("modules", m.id, m.kind, 1, <span className="sc-meta">{m.id}</span>))
                        )}
                        {group(
                            "props",
                            "Props",
                            world.props.length,
                            world.props
                                .filter((p) => match(p.id, p.kit, p.ref?.asset, p.room, p.name))
                                .slice(0, 400)
                                .map((p) => row("props", p.id, p.name ?? p.kit ?? (p.ref && assetNames.get(p.ref.asset)) ?? p.ref?.asset, 1, <span className="sc-meta">{p.room ?? p.id}</span>))
                        )}
                        {group(
                            "groups",
                            "Groups",
                            world.groups.length,
                            world.groups.filter((g) => match(g.id, g.name)).map((g) => row("groups", g.id, g.name ?? g.id, 1, <span className="sc-meta">{world.groups.find((x) => x.id === g.parent)?.name ?? g.id}</span>))
                        )}
                        {group(
                            "meshes",
                            "Editable meshes",
                            world.meshes.length,
                            world.meshes
                                .filter((m) => match(m.id, m.name, m.kind))
                                .slice(0, 400)
                                .map((m) => row("meshes", m.id, (m.name ?? m.kind) + (m.draft ? " (draft)" : ""), 1, <span className="sc-meta">{m.id}</span>))
                        )}
                        {group(
                            "lights",
                            "Lights",
                            world.lights.length,
                            world.lights.map((l) => row("lights", l.id, l.name ?? l.kind, 1, <span className="sc-meta">{l.kind}</span>))
                        )}
                        {group(
                            "markers",
                            "Markers",
                            world.markers.length,
                            world.markers.filter((m) => match(m.id, m.kind, m.name)).map((m) => row("markers", m.id, m.name ?? m.kind, 1, <span className="sc-meta">{m.id}</span>))
                        )}
                        {group(
                            "colliders",
                            "Colliders",
                            world.colliders.length,
                            world.colliders.map((c) => row("colliders", c.id, c.name ?? c.shape + (c.trigger ? " trigger" : ""), 1, <span className="sc-meta">{c.id}</span>))
                        )}
                    </div>
                </div>
            </aside>
            <main className="sc-center">
                <div className="sc-toolbar" role="toolbar">
                    <button className="sc-btn" disabled={walking||terrainMode} onClick={()=>{pick();setWorkshopOpen(!workshopOpen)}}>Workshop</button>
                    <div className="sc-tb-group">
                        {!walking&&<select aria-label="Kern mode" value={drive?"Drive":"Walk"} onChange={e=>setDrive(e.target.value==="Drive")}><option>Walk</option><option>Drive</option></select>}
                        <button className="sc-btn" disabled={!ready||walking&&!playing} onClick={async()=>{
                            if(playing)return viewRef.current?.setWalk(false)
                            setTool("select")
                            try {
                                if(await viewRef.current?.playKern(sel?.coll==="markers"?sel.id:undefined,drive)){setPlaying("play");setWalking(true)}
                            } catch(e){notify("Kern Play · "+String(e)+" · Check local SDK and restart Studio","error")}
                        }}>{playing?"■ Stop":"▶ Kern Play"}</button>
                        {playing&&<><button className="sc-btn" onClick={()=>setPlaying(viewRef.current?.pauseKern()?"pause":"play")}>{playing==="play"?"Pause":"Resume"}</button><button className="sc-btn" onClick={()=>viewRef.current?.resetKern()}>Respawn</button></>}
                    </div>
                    <div className="sc-tb-group">
                        <IB icon={<Undo2 size={15} />} label="Undo" shortcut="Ctrl+Z" disabled={!history.canUndo} onClick={() => history.undo()} />
                        <IB icon={<Redo2 size={15} />} label="Redo" shortcut="Ctrl+Y" disabled={!history.canRedo} onClick={() => history.redo()} />
                        <IB icon={<Save size={15} />} label="Save revision" shortcut="Ctrl+S" disabled={busy || (!dirty && !!saved)} onClick={save} />
                    </div>
                    <div className="sc-tb-group">
                        <IB
                            icon={<Mountain size={15} />}
                            label="Terrain editor"
                            text="Terrain"
                            active={terrainMode}
                            onClick={() => {
                                setSel(undefined)
                                setTool(terrainMode ? "select" : "terrain")
                            }}
                        />
                        <IB
                            icon={<MapIcon size={15} />}
                            label="Top view"
                            active={top}
                            onClick={() => {
                                viewRef.current?.setWalk(false)
                                viewRef.current?.setTopView(!top)
                                setTop(!top)
                            }}
                        />
                        <IB
                            icon={<WalkIcon size={15} />}
                            label="Walk on terrain"
                            active={walking}
                            disabled={!ready}
                            onClick={() => {
                                viewRef.current?.setWalk(!walking)
                                setWalking(!walking)
                                setTop(false)
                            }}
                        />
                        <IB icon={<MousePointer2 size={15} />} label="Select and move" shortcut="W" active={tool === "select"} onClick={() => setTool("select")} />
                        <IB icon={<RotateCw size={15} />} label="Rotate" shortcut="E" active={tool === "rotate"} onClick={() => setTool("rotate")} />
                        <IB icon={<Scaling size={15} />} label="Scale (local axes)" shortcut="S" active={tool === "scale"} onClick={() => setTool("scale")} />
                        <IB icon={<Box size={15} />} label="Blockout shape" shortcut="B" active={tool === "block"} onClick={() => setTool("block")} />
                        <IB icon={<Scan size={15} />} label="Room" shortcut="R" active={tool === "room"} onClick={() => setTool("room")} />
                        <IB icon={<Building2 size={15} />} label="Building" active={tool === "building"} onClick={() => setTool("building")} />
                        <IB icon={<Grid3x3 size={15} />} label="Kit module" active={tool === "module"} onClick={() => setTool("module")} />
                        <IB icon={<Sofa size={15} />} label="Furniture" active={tool === "prop"} onClick={() => setTool("prop")} />
                        <IB icon={<MapPin size={15} />} label="Gameplay marker" active={tool === "marker"} onClick={() => setTool("marker")} />
                        <IB icon={<Shield size={15} />} label="Collider" active={tool === "collider"} onClick={() => setTool("collider")} />
                        <IB icon={<Footprints size={15} />} label="Place player reference" active={tool === "player"} onClick={() => setTool("player")} />
                    </div>
                    <div className="sc-tb-group wd-tool-opts">
                        {tool === "block" && (
                            <>
                                <Select value={blockShape} options={BLOCK_SHAPES} onChange={setBlockShape} />
                                <Vec value={blockSize} labels="WHD" step={0.5} onChange={(v) => setBlockSize(v as Vec3)} />
                            </>
                        )}
                        {tool === "room" && (
                            <>
                                <Select value={roomFn} options={ROOM_FUNCTIONS} onChange={setRoomFn} />
                                <Vec value={roomSize} labels="XZ" step={0.5} onChange={(v) => setRoomSize(v as [number, number])} />
                            </>
                        )}
                        {tool === "building" && <Select value={buildingType} options={BUILDING_TYPES} onChange={setBuildingType} />}
                        {tool === "module" && <Select value={moduleKind} options={MODULE_KINDS} onChange={setModuleKind} />}
                        {tool === "prop" && (
                            <select
                                className="sc-input"
                                aria-label="Prop source"
                                value={libraryProp || kit}
                                onChange={(e) => {
                                    const value = e.target.value
                                    if (value.startsWith("{")) setLibraryProp(value)
                                    else {
                                        setKit(value as Furniture)
                                        setLibraryProp("")
                                    }
                                }}
                            >
                                <optgroup label="Kit">
                                    {FURNITURE.map((k) => (
                                        <option key={k}>{k}</option>
                                    ))}
                                </optgroup>
                                <optgroup label="Library">
                                    {props.library.entries.map((e) => (
                                        <option key={e.id + "@" + e.revision} value={JSON.stringify({ asset: e.id, mode: "pinned", revision: e.revision })}>
                                            {e.asset.name} r{e.revision}
                                        </option>
                                    ))}
                                </optgroup>
                            </select>
                        )}
                        {tool === "marker" && <Select value={markerKind} options={MARKER_KINDS} onChange={setMarkerKind} />}
                    </div>
                    <div className="sc-tb-group sc-tb-right">
                        <IB icon={<Magnet size={15} />} label={"Grid snapping " + world.settings.grid + " m"} shortcut="G" active={view.snap} onClick={() => setView({ ...view, snap: !view.snap })} />
                        <IB icon={<Shield size={15} />} label="Collision view" shortcut="C" active={view.collision} onClick={() => setView({ ...view, collision: !view.collision })} text="Coll" />
                        <IB icon={<PersonStanding size={15} />} label="Player reference (1.8 m)" shortcut="P" active={view.player} onClick={() => setView({ ...view, player: !view.player })} />
                        <IB icon={view.markers ? <Eye size={15} /> : <EyeOff size={15} />} label="Markers" active={view.markers} onClick={() => setView({ ...view, markers: !view.markers })} />
                        <IB icon={<Layers size={15} />} label="Roofs and ceilings" active={view.covers} onClick={() => setView({ ...view, covers: !view.covers })} />
                        <IB icon={<Focus size={15} />} label="Frame all" onClick={() => viewRef.current?.frame()} />
                        <IB icon={<Sun size={15} />} label="Environment & Lighting" text="Light" active={environmentOpen} disabled={terrainMode} onClick={toggleEnvironment} />
                        <IB icon={<Import size={15} />} label="Import World (Three.js map capture), report, reimport, compare" text="Import" active={importOpen} onClick={() => (setImportOpen(!importOpen), setGamesOpen(false))} />
                        <IB icon={<Gamepad2 size={15} />} label="Game projects: maps, revisions, sync, validate, rollback, Live Sync" text="Games" active={gamesOpen} onClick={() => (setGamesOpen(!gamesOpen), setImportOpen(false))} />
                        <IB icon={<Download size={15} />} label="Export game package (ZIP)" disabled={busy} onClick={exportZip} />
                    </div>
                </div>
                <div className="tr-stage">
                    {workshopOpen&&!terrainMode&&!walking&&<WorkshopPanel view={viewRef.current} boundsOf={viewRef.current?.boundsOf} key={world.id} world={world} sel={sel} select={setSel} commit={commitWorld} pick={pick} moduleSize={moduleSize} height={world.terrain?(x,z)=>viewRef.current!.terrain.state.data.heightAt(x,z):undefined} close={()=>{pick();setWorkshopOpen(false)}}/>}
                    <div ref={hostRef} className={"sc-viewport wd-viewport tool-" + tool} tabIndex={0} />
                    {terrainMode && world.terrain && ready && <Minimap world={world} view={viewRef.current} version={viewRef.current?.terrain.state.version ?? 0} />}
                    <div className="tr-hud">
                        {playing&&implicitFloor(world)&&<span>Riptide · preview floor Y = 0</span>}
                        {walking && <span>{playing&&drive?"WASD · Space to brake · Planar vehicle":"WASD · Drag to look · Space to jump"} · Esc to leave</span>}
                        {terrainMode && hover && (
                            <span>
                                XYZ {hover.point.map((x) => x.toFixed(1)).join(" / ")} m · {hover.slope.toFixed(1)}° {hover.material}
                            </span>
                        )}
                        {(perf||playing) && stats && (
                            <span>
                                {stats.fps} fps · {stats.calls} draws · {stats.triangles} tris · {stats.visible}/{stats.chunks} chunks · {stats.terrainMB} MB
                            </span>
                        )}
                    </div>
                </div>
                <div className="sc-status">
                    <span>
                        {check ? (
                            <>
                                {check.stats.triangles.toLocaleString()} tris · {check.stats.drawCalls} draws · {check.stats.colliders} colliders · {world.rooms.length} rooms · {world.props.length}{" "}
                                props
                            </>
                        ) : (
                            "…"
                        )}
                    </span>
                    <span className={check && !check.ok ? "sc-error" : "sc-ok"}>
                        {check ? (
                            check.ok ? (
                                <>
                                    <CircleCheck size={12} /> Valid{check.warnings.length ? " · " + check.warnings.length + " warnings" : ""}
                                </>
                            ) : (
                                <>
                                    <TriangleAlert size={12} /> {check.errors.length} errors · {check.warnings.length} warnings
                                </>
                            )
                        ) : null}
                    </span>
                </div>
            </main>
            <aside className="sc-right">
                {terrainMode ? (
                    <TerrainPanel
                        key={world.id}
                        world={world}
                        view={viewRef.current}
                        ready={ready}
                        handlers={handlers}
                        commit={commitWorld}
                        notify={notify}
                        entries={props.library.entries}
                        download={props.download}
                        tvView={tv}
                        setTvView={setTv}
                        perf={perf}
                        setPerf={setPerf}
                    />
                ) : environmentOpen ? (
                    <EnvironmentPanel
                        key={world.id}
                        environment={world.environment}
                        ocean={world.terrain && !world.terrain.water.sea.enabled ? {
                            enabled: dynamicSea, toggle: enabled => {
                                setDynamicSea(enabled)
                                viewRef.current?.previewOcean(enabled)
                            }
                        } : undefined}
                        level={quality}
                        setLevel={setQuality}
                        perf={perf}
                        setPerf={setPerf}
                        preview={(style, level) => viewRef.current?.previewEnvironment(style, level)}
                        commit={(environment) => edit([{ op: "set_environment", environment }])}
                        close={toggleEnvironment}
                    />
                ) : gamesOpen ? (
                    <GamesPanel notify={notify} open={async (id, revision) => (refreshList(), openWorld(id, revision))} />
                ) : importOpen ? (
                    <ImportPanel world={world} saved={saved} dirty={dirty} entries={props.library.entries} notify={notify} open={async (id, revision) => (refreshList(), openWorld(id, revision))} />
                ) : (
                    <>
                        {inspector()}
                        <Section title="Storeys">
                            {levels.length ? (
                                <div className="wd-levels">
                                    <label className="sc-check">
                                        <input type="radio" name="cut" checked={view.cut === undefined} onChange={() => setView({ ...view, cut: undefined })} />
                                        All
                                    </label>
                                    {levels.map((l) => (
                                        <div key={l} className="wd-level-row">
                                            <label className="sc-check" title="Cut: show this storey from above, hide everything higher">
                                                <input type="radio" name="cut" checked={view.cut === l} onChange={() => setView({ ...view, cut: l })} />
                                                Storey {l}
                                            </label>
                                            <IB
                                                icon={view.hidden.includes(l) ? <EyeOff size={13} /> : <Eye size={13} />}
                                                label={"Show storey " + l}
                                                active={!view.hidden.includes(l)}
                                                onClick={() => setView({ ...view, hidden: view.hidden.includes(l) ? view.hidden.filter((x) => x !== l) : [...view.hidden, l] })}
                                            />
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="sc-hint">No rooms yet.</p>
                            )}
                        </Section>
                        <Section title={"Validation (" + issues.length + ")"} open={issues.length > 0}>
                            {issues.length ? (
                                <ul className="sc-issues">
                                    {issues.slice(0, 80).map((x, i) => (
                                        <li key={i} className={x.level === "error" ? "sc-error" : "sc-warn"}>
                                            <button type="button" className="wd-issue" onClick={() => selectById(x.id)}>
                                                <strong>{x.code}</strong> {x.message}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="sc-ok">
                                    <CircleCheck size={12} /> Reachable, to scale and within budget.
                                </p>
                            )}
                        </Section>
                    </>
                )}
            </aside>
        </div>
    )
}
function moduleSize(k: ModuleKind): Vec3 {
    switch (k) {
        case "wall":
            return [3, 2.8, 0.2]
        case "floor":
        case "ceiling":
            return [3, 0.2, 3]
        case "door":
            return [1, 2.1, 0.25]
        case "window":
            return [1.2, 1.3, 0.25]
        case "stairs":
            return [1.1, 3, 4.6]
        case "roof":
            return [6, 2, 6]
        case "column":
            return [0.3, 2.8, 0.3]
        case "railing":
            return [2, 1, 0.05]
        case "ramp":
            return [2, 1, 4]
        case "beam":
            return [3, 0.3, 0.3]
    }
}
