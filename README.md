![Forma Studio — low-poly props and worlds for Three.js](docs/images/forma.svg)

# Forma

[Reusable character motion and sound](docs/MEDIA.md) · `npm run studio -- media_list` · `run@1` includes footstep cues.

[Quick start](#quick-start) · [Studio guide](docs/STUDIO.md) · [World Workshop & Kern Play](docs/STUDIO-TOOLS.md) · [Three.js](#use-a-prop-in-threejs) · [CLI & MCP](#cli-and-mcp) · [Changelog](CHANGELOG.md)

Forma is Hoprift’s local 3D editor for Three.js games. Model a prop, check its silhouette at different distances and place it in a world. Use the World Workshop to lay out streets and buildings, then walk or drive through the draft with Kern Play. The editor, CLI and MCP server share one versioned library.

[![Forma’s Model workspace with the red Sole Scooter, asset thumbnails, transform tools and paint slots](docs/images/studio.png)](docs/images/studio.png)

## Quick start

Tested with Node.js 25 and npm. From the repository root, run

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5181
```

Open [Forma Studio](http://127.0.0.1:5181/). Keep the dev server running to save revisions. The static build supports preview and export only.

**Try the scooter**

1. Search for **Sole Scooter** in **Library** and open it in **Model**.
2. Pick a paint slot under **Appearance** and try a new color. Use **Ctrl+Shift+S** to save an independent copy.
3. Open **Quality → LOD Inspector** and move the distance slider. Watch the mirrors and wheel rims as the level of detail changes.
4. Press **Ctrl+E** to export a GLB or a ZIP with all three levels of detail.

![Sole Scooter revision 4 at equal scale. LOD 0 has 4,242 triangles, LOD 1 has 689 and LOD 2 has 279.](docs/images/scooter-lods.png)

The far mesh uses **93% fewer triangles** than the close-up model. At the same scale, you can see the mirrors and luggage rack disappear. Revision 4 is a draft that exceeds the 2,000-triangle vehicle budget at LOD 0.

## Explore the studio

| Workspace | Try it |
| --- | --- |
| **1 · Library** | Search `tris:<800`, build a collection or review an asset’s revision history. |
| **2 · Model** | Shape a mesh, bevel edges and mirror parts. Each open tab has its own undo history. |
| **3 · Variants** | Lock the proportions and generate 4–16 color or material variations from a seed. |
| **4 · Quality** | Check geometry budgets, reimport a GLB and compare up to four revisions. |
| **5 · Scene** | Line a path with lamps, scatter trees or save a café terrace as a reusable cluster. |
| **6 · Generators** | Connect procedural nodes to build a vehicle, a tree or an entire building. |
| **7 · World** | Open **Workshop** to compose a district, furnish rooms and check routes between spawn points. |

Use **Alt+1** through **Alt+7** to switch workspaces and **Ctrl+K** to find commands. See the [studio guide](docs/STUDIO.md) for modeling tools, revision control and shortcuts.

## Use a prop in Three.js

For a single prop, save the GLB as `/props/scooter.glb` in your public assets. In an existing scene with lighting, load it with Three.js’s built-in glTF loader.

```js
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"

const { scene: scooter } = await new GLTFLoader().loadAsync("/props/scooter.glb")
scooter.position.set(12, 0, 4)
scene.add(scooter)
```

For repeated props, the [Forma runtime](docs/RUNTIME.md) handles instancing and distance-based detail. Run the promenade demo to see 175 props and three café clusters in a standalone Three.js scene.

```sh
npm run demo:build
npm run demo
```

Open [the demo](http://localhost:5196/). Its build uses a temporary library copy.

### Build and test a world

Open **World → Workshop** and use **Compose** to generate a district from a seed. In **Gameplay**, pick a start and end point to check the route. Use **Include navigation in export** to generate a walkable grid in `navmesh.json` alongside the navigation graph. See the [map production guide](docs/PRODUCTION.md) for terrain, surfaces and streaming.

**Kern Play** is optional. Before starting the dev server, point `FORMA_KERN_SDK` at the pinned `kern-runtime-0.11.0.tgz` archive or place it in `../gameengine/.engine/sdk/`. The startup script verifies and extracts the SDK.

Select a spawn marker, choose **Walk** or **Drive** and start **Kern Play**. Move with WASD, use Space to jump or brake and press Escape to return to the editor. The preview runs against draft geometry and colliders. Game scripts and multiplayer run in the game itself.

### Ship a whole world

The [map importer](docs/IMPORT.md) captures existing Three.js scenes in an isolated process. Recognized assets keep their IDs and pinned revisions. Resolve ambiguous matches in **World → Import**.

[World exports](docs/WORLDS.md) include geometry, colliders, markers and a navigation graph. Forma batches static geometry during export. Mark moving elements with `dynamic: true` to keep them separate.

Save the world as a revision before syncing it. For a connected game, measure the exported GLB with `world_performance` and `measure: true`. Review `game_diff` before running `game_sync` with `expectedPinned`. The [Game Bridge](docs/GAME-BRIDGE.md) covers reproducible exports, rollback and local live sync.

## CLI and MCP

Inspect a preset or validate the [example assembly](example.json) without launching the editor.

```sh
npm run --silent studio -- search urban
npm run --silent studio -- describe bench
npm run --silent studio -- validate assembly '@example.json'
npm run --silent studio -- help
```

The CLI returns JSON. To connect an agent, launch `npm run --silent mcp` over stdio from the repository root. See [configuration and examples](docs/STUDIO.md#automation) and the [tool reference](docs/MCP.md).

## Documentation

The [studio guide](docs/STUDIO.md) is in English. Most detailed references are in German.

| Topic | Guides |
| --- | --- |
| Authoring | [Shortcuts](docs/SHORTCUTS.md) · [Generators](docs/GENERATORS.md) · [Quality](docs/QUALITY.md) · [Asset standards](AGENTS.md) |
| Environments | [Worlds](docs/WORLDS.md) · [Terrain](docs/TERRAIN.md) · [Map import](docs/IMPORT.md) · [Game Bridge](docs/GAME-BRIDGE.md) |
| Integration | [Runtime](docs/RUNTIME.md) · [Kern compatibility](docs/KERN-COMPATIBILITY.md) · [Data formats](docs/DATA-FORMATS.md) · [Racing integration](docs/RACING-INTEGRATION.md) · [Migration status](docs/MIGRATION-READINESS.md) |
| Development | [Tests and benchmarks](docs/STUDIO.md#verification) · [Performance](docs/PERFORMANCE.md) · [Known limits](docs/STUDIO.md#known-limits) |
