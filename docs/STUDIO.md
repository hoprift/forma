# Forma Studio guide

[Back to the README](../README.md) · [Keyboard shortcuts](SHORTCUTS.md) · [Data formats](DATA-FORMATS.md)

## Find and organize props

Switch between grid and list views in **Library**. Search accepts English and German keywords, minor typos, source files and part names. Narrow results with `tag:`, `status:`, `track:`, `type:`, `id:` or a triangle limit such as `tris:<800`.

Use Ctrl-click or Shift-click to select multiple assets. Copy IDs, apply tags, add to a collection, export, archive or restore the selection. Right-click an asset to open it in a separate tab or inspect its history. Collections can be nested, filled manually or driven by filters. Removing a collection leaves its assets intact.

Tags, descriptions, favorites, aliases and review status live in `library/meta/`. Editing metadata does not create a geometry revision. Approval applies to a specific revision and stays there when someone saves another version.

## Model a prop

Open a preset or library asset, or press **Alt+N** for a custom model. Primitives use their center as origin. Finished props use the center of the base. Forma centers the composition on the ground before export.

| Action | Controls |
| --- | --- |
| Select | Click in the viewport or Outliner. Ctrl or Shift extends the selection. Shift-drag draws a selection box. |
| Organize | Rename, lock, hide, isolate or drag parts and groups in the Outliner. |
| Transform | **W**, **E**, **R** move, rotate and scale. Choose local or world axes and a shared or individual pivot. Drag an Inspector field label for continuous changes. |
| Snap | **Shift+S** opens grid, angle, scale, vertex, edge, surface, ground and bounding-box options. |
| Inspect | **M** measures, **I** samples materials and **V** edits vertices. Compare material, solid, wireframe, flat, normals, matcap and X-ray views. |
| Make room | **Ctrl+B** toggles the sidebar, **Ctrl+Alt+B** the Inspector and **Alt+Z** all panels. |

Use **Parts → Add part** for presets and saved components. A saved component embeds a snapshot of its revision. Duplicate, align, distribute, bevel or mirror parts. Use the exploded view to inspect connections.

In recipes, `pipe` and `link` follow an XYZ `path`. Both `extrude` and `lathe` take XY `profile` pairs, with X as the lathe radius. Combine `repeat` and `step` for rows or use `radial` to distribute copies around an axis.

### Save and recover work

**Ctrl+S** creates a revision based on the open one. A conflict dialog appears if another editor has already saved a newer revision. **Alt+H** opens history to compare recipes, approve a revision or restore an older version as a new revision. **Ctrl+Shift+S** creates a separate asset ID.

Each tab keeps its own undo history. Browser drafts are recoverable after a crash and stay outside the library until you save them. **Ctrl+E** exports a GLB, viewport PNG, JSON recipe or ZIP.

### Explore variations and check quality

**Variants** generates 4–16 deterministic alternatives. Set a seed, choose a palette and lock any values you want to keep. Vary color, material, size, proportions, part count or parameters independently.

The [Quality workspace](http://127.0.0.1:5181/#lab) checks geometry, per-class budgets and GLB round trips. Compare silhouettes at distance, inspect the Monte Sole track preview or export a JSON or HTML report. See [quality checks](QUALITY.md).

## Assemble environments

- **Scene** places library assets by hand, along curves or with a scatter brush. Adjust spacing, offsets, orientation, jitter and exclusion zones. Choose latest, pinned or approved revisions. Organize layers, set up cameras and lighting, then check overlaps and budgets. Export JSON, an instanced GLB or a runtime ZIP. Scene revisions live in `scenes/`.
- **Generators** builds parameterized [node graphs](GENERATORS.md). Preview a seed, explore variants and send a result to Model. Agents use `graph_edit` and `graph_run`.
- **World** uses meters and Y-up coordinates. Build rooms and floors, connect modular pieces at sockets and add colliders or gameplay markers. Check scale, reachability and budgets. Start with a [template](WORLDS.md), [terrain](TERRAIN.md) or an [imported map](IMPORT.md). Agents can inspect a world with `world_outline` and edit it with `world_building`, `world_room`, `world_connect` and `world_furnish`.

In **World**, choose **Light** in the toolbar to open **Environment & Lighting**. Select Neutral, Tropical or Golden, then tune the sun, shadows, haze, water, wind and colour grading. Drag a slider for a live preview and release to record one undo step. Changing presets clears the previous adjustments. **Reset adjustments** restores the selected preset and **Remove style** returns to the original world lighting. Save the world revision to include the style in its export. Preview quality and the performance readout are local to the editor.

For games with their own tides, such as Castaway, leave the static sea disabled and select **Preview dynamic ocean** under **Water & wind**. This draws the ocean at the terrain's sea level in the perspective viewport without adding an exported mesh. The editor previews noon in clear weather. The game controls time, weather and tide height.

## Automation

Run `npm run --silent studio -- help` for available operations. Pass options as JSON or quote an `@file` argument. For example, save this as `bench.json` in the project root.

```json
{
  "patch": { "name": "Park bench", "count": 4, "width": 1.1 },
  "view": "front",
  "budget": 500
}
```

```sh
npm run --silent studio -- validate bench '@bench.json'
npm run --silent studio -- preview bench '@bench.json'
```

Views include `angle`, `front`, `side` and `top`. For `validate`, `preview` and `export`, select `lod` 0, 1 or 2. Validation reports `withinBudget`. Preview and export stop if the budget is exceeded. A saved `variant` gets its own UUID. See the [assembly example](../example.json) for part placement and yaw in radians.

Revision conflicts return exit code 2. Use `dryRun` where supported to inspect planned changes. For Codex, adapt the working directory in this MCP configuration.

```toml
[mcp_servers.forma]
command = "node"
args = ["--import", "tsx", "mcp.ts"]
cwd = 'C:\Projects\forma'
```

| Variable | Purpose |
| --- | --- |
| `FORMA_LIBRARY`, `FORMA_SCENES`, `FORMA_WORLDS` | Override `library/`, `scenes/` and `worlds/`. |
| `FORMA_OUTPUT` | Change the output folder from `output/`. |
| `FORMA_MCP_TOOLS` | Select `core`, `compact`, `ultra` or a comma-separated tool list. |
| `FORMA_MCP_COMPACT` | Set to `1` for concise responses. |
| `FORMA_RACING_DIR` | Read-only racing import source, default `../racing`. |
| `FORMA_CHECK_URL` | Point supported browser tests at a running **test** server. Use a disposable library. |

See the [CLI, MCP and browser API reference](MCP.md) for request formats.

## Runtime packages

A single-prop ZIP includes `recipe.json`, three GLBs and `runtime.js`. Serve the GLBs under `/props/` and place the helper next to your module. In an existing Three.js scene, create repeated placements like this.

```js
import * as THREE from "three"
import { loadTrackProps } from "./runtime.js"

const placements = [0, 15, 30].map(z => new THREE.Matrix4().makeTranslation(8, 0, z))
const props = await loadTrackProps(scene, [0, 1, 2].map(i => "/props/lod" + i + ".glb"), placements)
renderer.setAnimationLoop(() => {
  props.update(camera)
  renderer.render(scene, camera)
})
// Call props.dispose() when unloading the scene.
```

By default, `batchLevels` switches at 24 and 65 meters and culls at 210 meters. A scene ZIP adds a placement list and loader.

For multiple assets, assign aliases in **Inspector → Metadata**. In **Scene**, select several instances and choose **Save as cluster**. Export the named assets and clusters with `runtime_export`. For a package containing the following aliases, use

```js
import { createForma } from "./props/forma-runtime.js"

const forma = await createForma(scene, "./props/forma.json")
const lamp = forma.spawn("sole-piazza-lamp", [4, 0, 2])
forma.spawn("cafe-corner", [20, 0, -10], { rotation: Math.PI })
renderer.setAnimationLoop(() => {
  forma.update(camera)
  renderer.render(scene, camera)
})
// Remove an instance with forma.remove(lamp). Call forma.dispose() on teardown.
```

Packages are snapshots. Export again to pick up changed revisions, aliases or clusters. See the [runtime reference](RUNTIME.md).

### Racing integration

**Library → Racing migration** shows per-track mapping coverage, confidence and issues. Preview candidates from `library/Racing-*.md`, review their status and export JSON or CSV. Build track packs with `runtime_track_pack` and load them with `forma.preloadTrack("Coast")`. Run `npm run demo:racing:build` followed by `npm run demo:racing` for the two-track demo.

With a sibling `../racing` checkout, `npm run racing:sync` refreshes the local preview in `.racing/` and updates `track.json`. The source game stays unchanged. See [integration](RACING-INTEGRATION.md) and [migration readiness](MIGRATION-READINESS.md).

## Verification

| Command | Coverage |
| --- | --- |
| `npm test` | Geometry, revisions, quality, scenes, worlds, runtime and agent operations |
| `npm run build` | Type checking and production build |
| `node check.mjs` / `node lab-check.mjs` | Browser smoke tests for modeling, preview, quality and export |
| `npm run test:e2e` | Editor workflows, revision conflicts and draft recovery |
| `npm run test:visual` | Layout checks and screenshots at four sizes in `output/visual/` |
| `npm run test:perf` | Library with 1,000 assets |
| `npm run test:demo` / `npm run test:racing-demo` | Runtime loading, instancing and track changes |
| `npm run test:terrain` | Terrain workflow |
| `npm run benchmark` | MCP payload sizes and compact mode |

The browser suites using [the test server](../tests/e2e/server.mjs) work on a temporary library copy by default. Software-rendered benchmark timings are approximate.

## Known limits

- Revision timestamps use file modification times, which can change during a copy or checkout. Initial recipe loading grows with library size.
- Drafts, settings and custom variant presets stay in the browser profile. CLI and MCP use built-in variant presets.
- Hidden and isolated parts still count toward export and audit. Checks for floating parts, overlaps, hidden faces and z-fighting are heuristic. Follow the [visual review process](../AGENTS.md).
- Mesh editing targets the source mesh before modifiers. Convert other part types to meshes first. Inset operates on individual faces. A repeated or mirrored Boolean target contributes only its first copy. Constraints assume a shared parent space.
- Prop meshes use vertex colors. World materials can also reference texture assets. Navigation graphs describe connections. Games supply movement and physics.
- CLI image previews and illustrated reports require Edge on Windows or Playwright Chromium on other platforms. Only the development server provides the editor’s local save API.
