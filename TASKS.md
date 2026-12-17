# Forma Major Upgrade – Fortschritt

Status: `[ ]` offen, `[~]` teilweise, `[x]` erledigt und getestet. Stand 2026-12-15 (1.0.0).

## Ausgangslage

- Flache Struktur: main.tsx (Editor, 800 Zeilen), model.ts, catalog.ts, library.ts, agent.ts, lab.tsx, runtime.js.
- Baseline: `npm run build` ok, `npm test` 23/23.
- Referenzen v2: Sole Scooter `97b4ac0a`, Rio Fruit Crate `e41b94f0`, Sole Piazza Lamp `86a048e8`.

## Architekturentscheidungen

- Bestehende Einstiegspunkte (main.tsx, model.ts, catalog.ts, agent.ts, cli.ts, mcp.ts, library.ts, runtime.js) bleiben. Neue Module unter `src/<bereich>/`.
- Rezeptformat abwärtskompatibel: alle neuen Felder optional. Stabile Bauteil-IDs (`p<index>`, wenn sie fehlen). build() liefert `userData.ranges` und `userData.frame`.
- Anzeigehilfen (Ausblenden, Isolation, Explosionsansicht) nur im Viewport, nie im Rezept oder Export.
- Metadaten getrennt: `library/meta/<id>.json`, Collections in `library/meta/collections.json`. Revisionsdateien unveränderlich (`wx`).
- Szenen: `scenes/<id>.<rev>.json`.
- `FORMA_LIBRARY`, `FORMA_SCENES`, `FORMA_OUTPUT` für isolierte Tests.
- Budgets zentral in `src/core/budgets.ts`.
- Eine Operations-Registry (`src/agents/ops.ts`) für Browser-API, CLI und MCP.

## Phasen

- [x] 0 Fundament: Schema-Erweiterung, Bauteil-IDs, Ranges, History, Snapping-Mathematik, Gruppen
- [x] 1 Library: Metadaten, Collections, virtualisiertes Raster/Liste, Filter, Stapelaktionen, Entwurfswiederherstellung
- [x] 2 Modeling: Gizmo, Auswahl, Rechteckauswahl, Snapping, Outliner, Array/Spiegeln/Bevel, Ausrichten, Pivot, Maßband, Pipette, Explosionsansicht
- [x] 3 Quality: Audit, Budgets, LOD Inspector, Vergleich, Bericht JSON/HTML
- [x] 4 Variants: Generator, Galerie, Presets
- [x] 5 Scene Editor: Authoring, Pfad/Streuung, Performance, Kamera/Umgebung, Export
- [x] 6 Agent/CLI/MCP: 16 neue Tools, Paginierung, Felder, Dry Run, Konflikte, Benchmark
- [x] 7 UI/UX: Workspaces, Layout, Befehlspalette, Ansichtsmodi, vier Auflösungen
- [x] 8 Architektur: Module, Worker, Caching, Lazy Loading
- [x] 9 Tests und Doku: Unit, Playwright-E2E, Visual QA, Performance, Dokumentation
- [x] 10 Runtime & AI Efficiency (0.4.0): Aliase, Runtime-API `createForma`/`spawn`, Prop-Cluster, Kompaktmodus mit `assets_batch` und Deltas, Demo-Szene
- [x] 11 Agent Efficiency & Racing Integration (0.5.0)
  - [x] `assets_outline`, `assets_family`, `assets_similar`, `assets_check`, `assets_sheet`
  - [x] `FORMA_MCP_TOOLS=ultra` mit Benchmark (20 Props: −74,8 % gegen kompakt)
  - [x] Alias-Backfill (Dry Run, `planHash`, explizites Übernehmen), in der Produktionsbibliothek **nicht** angewandt
  - [x] Racing-Mapping-Registry (`library/racing/mappings.json`), Import der Racing-Notizen als Kandidaten, in der Produktionsbibliothek **nicht** angewandt
  - [x] Migrations-Dashboard im Library-Workspace (Filter, Abdeckung, Status, JSON/CSV)
  - [x] Track-Packs, inkrementeller Export mit Cache, `production` pinnt freigegebene Revisionen
  - [x] `createForma`: `preload`, `preloadTrack`, `has`, `props`, Fortschritt, Fehler mit Retry, `clear`/`release`
  - [x] Readiness-Prüfung und -Bericht (docs/MIGRATION-READINESS.md), Integrationsdemo `demo/racing/`, Anleitung docs/RACING-INTEGRATION.md
  - [ ] Review der 677 Kandidaten und Freigaben (Entscheidung des Teams, nicht automatisierbar)
  - [ ] Einbau ins Racing Game (eigener Auftrag, Schritte in docs/RACING-INTEGRATION.md)
  - [ ] Offline-Build des Spiels (`standalone.js`) um GLBs erweitern
- [x] 12 Token-Effizienz und KI-Workflow (0.6.0)
  - [x] Forma Script mit Parametern, Ausdrücken und Zeilenfehlern
  - [x] 10 eingebaute Komponenten, eigene versionierte Komponenten
  - [x] Semantische Bearbeitung mit deutschen Selektoren
  - [x] Sessions, `model` (Erstellen, Prüfen, Rendern, Speichern, Exportieren in einem Aufruf)
  - [x] Delta-Antworten
  - [x] Token-Budget mit `more`
  - [x] `context`
  - [x] Visuelle Differenzprüfung
  - [x] Cache, warmer Renderer
  - [x] `npm run benchmark:workflow` (o200k; Claude-Zählung und US$ mit Zugangsdaten)
  - [ ] Claude-Tokenzahlen mit Zugangsdaten messen und hier eintragen
- [x] 13 Modellierung auf Blender-Niveau (0.7.0)
  - [x] Non-destruktiver Modifier-Stack (10 Modifier, an/aus, sortieren, Apply)
  - [x] Edit-Modus mit Vertex-, Edge- und Face-Auswahl
  - [x] Extrude, Inset, Loop Cut, Bridge, Merge, Dissolve
  - [x] Booleans mit Reparatur
  - [x] Bézier-Kurven und Splines, Lathe, Sweep, Loft
  - [x] Solidify, Subdivision, Decimate
  - [x] Bevel für einzelne Kanten mit variabler Breite, Segmenten und Profil
  - [x] Proportional Editing
  - [x] Constraints
  - [x] Verschachtelte Gruppen mit lokalen Koordinaten und vererbten Transformationen
  - [x] Ortho-Ansichten von vorn, von der Seite und von oben sowie Quad-View
  - [ ] Inset als Region (bisher nur einzeln)
  - [ ] Gizmo-Skalierung in skalierten Gruppen
- [x] 14 Prozedurale Generatoren und Geometry Nodes (0.8.0)
  - [x] Format `forma.graph` mit Parametern, Regeln, Ausdrücken und Seeds; ein Auswerter für Editor und Agenten (`src/nodes/`)
  - [x] Visueller Node-Editor (Workspace Generators): Palette, Verbinden, Inspector, Live-Vorschau, Varianten, Undo
  - [x] 48 Node-Typen, davon 24 für Gebäude, Fahrzeuge, Vegetation, Infrastruktur und Details
  - [x] 13 eingebaute Generatoren mit regelbasierten Abhängigkeiten und Teilebudget
  - [x] Versionierte Generatoren in `library/generators/`, geteilte Ordner über `FORMA_GENERATOR_PATH`, Import und Export
  - [x] Ops `graph_nodes`, `graph_list`, `graph_get`, `graph_edit`, `graph_run`, `graph_save` (MCP, CLI, Browser)
  - [ ] Eingebaute Generatoren mit den Referenz-Props vergleichen und erzeugte Assets gestalterisch überarbeiten, bevor sie freigegeben werden
- [x] 15 Welten für spielbare Maps (0.9.0)
  - [x] Format `forma.world` (1 Einheit = 1 m, Raster, Spieler-Referenz, Budget) mit Revisionen unter `worlds/`
  - [x] Blockout, modulares Bausystem mit Sockets, Grid-Snapping, mehrstöckige Gebäude, Treppen, Dächer
  - [x] Collider, Kollisionsansicht, Spieler-Referenzmodell, Gameplay-Marker
  - [x] Workspace World (`Alt+7`) mit Outliner, Werkzeugen, Stockwerk-Schnitt, Inspector und Live-Validierung
  - [x] KI-Ops `world_create` … `world_export` mit kompakten Antworten, Übersicht, Ausschnitten, Validierung, Vorschau und Spielpaket
  - [ ] Play-Modus mit First- und Third-Person-Kamera
  - [ ] Physik mit Rapier auf Basis von `colliders.json`
  - [ ] NavMesh statt Navigationsgraph
  - [ ] Interaktive Objekte (Türen öffnen, Schalter, Aufzüge)
  - [ ] Hot Reload der Welt im laufenden Spiel und Game SDK
  - [x] Gelände (1.0.0, Terrain-Editor)
  - [ ] Nicht rechtwinklige Räume
  - [x] Volle Transformationen, Gruppen, Lichter und Import bestehender Three.js-Maps (1.1.0, Phase 4)
  - [ ] `world_preview` und Workspace in `test:e2e` und `test:visual` aufnehmen

- [x] 16 Terrain- und Landschaftseditor (1.0.0) – Plan und Fortschritt unten im Abschnitt „Phase 3“

## Phase 3 · Terrain & Landscape Editor (1.0.0)

Ausgangslage (Analyse 2026-12-15): Phase 1 (World-Editor, `forma.world`, `world_*`, Pack-Export) ist umgesetzt. Phase 2 (Play-Modus, Physik-Engine, NavMesh, Game SDK) fehlt vollständig. Für das Terrain werden nur die nötigen Grundlagen ergänzt (Begehung, Heightfield-Collider-Export, Begehbarkeit), der Rest bleibt Phase 2.

### Architekturentscheidungen

- Terrain ist das optionale Feld `world.terrain` im bestehenden `forma.world`. Ohne das Feld verhält sich alles wie bisher (Boden-Ebene).
- Das Dokument speichert nur Regeln und Verweise: Generator-Parameter, Formen (Flatten, Rampe, Stempel …), Straßen-Splines, Wasser, Vegetationsregeln. Rasterdaten (Sculpt-Deltas, Material-Painting, Schutzmaske, Löcher) liegen in 64×64-Kacheln als komprimierte, inhaltsadressierte Blobs (`worlds/blobs/<hash>.bin`). Revisionen bleiben unveränderlich, unveränderte Kacheln werden nicht dupliziert.
- Kacheln liegen im globalen Raster (Weltkoordinate / Zellgröße), Vergrößern und Verkleinern verschiebt keine Daten.
- Undo/Redo bleibt `History<World>`: ein Pinselstrich ändert nur die Hashes der berührten Kacheln (differenzbasiert).
- Ein Kern für Editor, Ops, Export und Spiel: `forma-terrain.js` (Höhe, Normale, Material, Chunk-Geometrie mit LOD-Nähten). Editor und Runtime rechnen identisch.
- Höhenkomposition (`src/terrain/compose.ts`) läuft in Node, Browser und Web Worker.
- Vegetation nutzt `SceneContent` (GPU-Instancing, LOD) und Bibliotheks-Assets; Straßen nutzen die Catmull-Rom-Kurven aus `src/scenes/placement.ts`.

### Arbeitspakete

- [x] T1 Schema `world.terrain`, Kachel-Blobstore, PNG 16 Bit/RAW — src/terrain/schema.ts, tiles.ts (+ tiles-node.ts: worlds/blobs/<hash>.bin), png.ts
- [x] T2 Noise (Simplex, fBm, Ridged, Warp), 14 Presets, Erosion (thermisch, hydraulisch), Inselmaske, Terrassen — noise.ts, generate.ts; Warp mit begrenzter Streckung, Erosion mit Pinselradius
- [x] T3 Layer-Komposition (Generate, Sculpt, Shapes, Erosion, Paint, Roads, Foundations) mit Sichtbarkeit, Sperre, Deckkraft, Masken, Merge, Duplizieren, Zurücksetzen — compose.ts (inkrementell über geänderte Rechtecke), terrain_layer
- [x] T4 15 Brushes mit Radius, Stärke, Härte, Falloff, Rotation, Abstand, Jitter, Höhen-/Neigungsgrenzen, Formen — brush.ts (Stroke), terrain_sculpt
- [x] T5 Materialien: 12 Standardmaterialien, Auto-Regeln nach Höhe/Neigung, Painting-Layer, Pipette, Low-Poly- und Smooth-Modus, Splatmap-Export — Auto-Regeln, Paint-Layer, Paletten-Slots, Splat-Export (maps.ts)
- [x] T6 Straßen/Splines (10 Typen), Höhenprofil, Brücken, Kreuzungen, Props entlang Strecken, Geländeanpassung — roads.ts + meshes.ts, terrain_road; Props entlang Straßen (foliage.ts roadProps)
- [x] T7 Wasser: Meer, Seen, Teiche, Flüsse, Uferfarben, Wellen, Low-Poly, Wasserzonen-Export — meshes.ts (Meer, Seen, Flüsse), terrain_water, water.json
- [x] T8 Vegetation/Biome: Regeln, Pinsel, Filter, Ausschlüsse, Seeds, Instanz-Bearbeitung, Biome-Presets — foliage.ts (deterministisch je Zelle, Filter, Ausschlüsse, Stempel, Edits), 4 Biome, Farbvariation über instanceColor (runtime.js batchLevels)
- [x] T9 Platzierung: Boden-Snapping, Normalen, verknüpfte Objekte, Fundamente, Schwebe-/Versinkprüfung, Keller über Löcher — placement.ts (ground-Links, Neigung, Gebäude samt Räumen), Settle in world_* und terrain_*
- [x] T10 Chunks, LOD mit Nähten, Culling, inkrementelle Updates, Worker, Performance-Overlay — Chunks/LOD/Culling/Streaming/Speicherfreigabe in forma-terrain.js; Generator-Worker und Leistungsanzeige im Editor
- [x] T11 Editor: Terrain-Modus (Sculpt, Paint, Generate, Layers, Roads, Foliage, Water, Biomes, Settings), Minimap, Overlays, Maßband, Kameras, Begehung
- [x] T12 Ops `terrain_*` (19) inkl. Batch, Regionen, Outline, Vorschau, Import/Export, Ultra-Modus, Token-Benchmark — 19 Ops + terrain_blobs in src/agents/terrain-ops.ts; Messwerte in docs/PERFORMANCE.md
- [x] T13 Export `forma.world.pack` (Höhen, Splat, Chunks, Collider, Vegetation, Straßen, Wasser, Navigation) + Runtime `forma-world.js` — terrain/pack.ts, export.ts, forma-world.js (loadWorld, Streaming), inkrementell über base
- [x] T14 Demo „Forma – Mediterranean Valley“ (512 m)
- [x] T15 Tests, Benchmarks, Browserprüfung, Dokumentation

## Prüfergebnisse Terrain 1.0.0

- TypeScript und Build erfolgreich. Warnungen zur Bundle-Größe und zu Modul-Direktiven in lucide-react.
- 134/134 Tests bestanden. Der Terrain-Browsertest prüft Pinsel, Undo/Redo, Texturimport, persistente Kacheln, Walk, ZIP und Spiel-Runtime mit und ohne Streaming.
- Studio-Browsertests 17/17, bestehende Layout-Prüfungen 20/20. Terrain separat bei 1440 × 920 geprüft.
- Demo `mediterranean-valley@1` mit 64 Chunks und 3.777 Vegetationsinstanzen. Welt- und Geländeanalyse ohne Meldungen. Vorschau aus vier Perspektiven geprüft.
- Messungen für 256, 1024 und 4096 m in [PERFORMANCE.md](docs/PERFORMANCE.md). [Anleitung und Grenzen](docs/TERRAIN.md).
- Offen für die Spielintegration bleiben vollständige Physik, NavMesh und Hot Reload. Walk ist eine Höhenprüfung. Streaming hält die CPU-Raster im Speicher.

## Frühere Prüfergebnisse bis 0.9.0

| Prüfung | Ergebnis |
| --- | --- |
| `npx tsc --noEmit` | sauber |
| `npm test` | 126/126 (davon 10 neu für 0.9.0 in tests/worlds.test.ts) |
| `npm run build` | ok, Warnung zur Größe des Hauptbundles (1,28 MB) |
| `node check.mjs` | bestanden |
| `node lab-check.mjs` | bestanden |
| `npm run test:e2e` | 17/17, keine Seitenfehler (0.7.0 erneut geprüft) |
| `npm run test:visual` | 20/20 (5 Workspaces × 4 Auflösungen) |
| `npm run test:perf` | 1.016 Assets, siehe docs/PERFORMANCE.md |
| `npm run benchmark` | Tool-Liste 10.433 Tokens / 44 Tools (Kern 1.043, kompakt 2.097, ultra 263). 20 Props: kompakt 8.447 → ultra 2.169 Tokens (−74,3 %). Alte Testaufgabe 11.735 → 2.782 |
| `npm run benchmark:workflow` | Einzelmodell −45,3 %, Überarbeitung −78,6 %, Asset-Pack −37,2 %, Szene −87,0 % (o200k) |
| `npm run test:demo` | bestanden: 175 Props, 3 Cluster, 196 Instanzen, 20 Draw Calls, 30 GLB je einmal |
| `npm run test:racing-demo` | bestanden: Coast 75 Instanzen / 17 Draw Calls in 95–120 ms, Monte Sole 69 / 22 in 67–74 ms, Streckenwechsel gibt Speicher frei, abgebrochene GLB → `LOAD_FAILED` → `retry()` |

## Bekannte Grenzen

Siehe README, Abschnitt „Grenzen". Wichtigste offene Punkte für spätere Arbeit:

- [ ] Revisionszeitpunkt in der Revisionsdatei speichern statt aus dem Dateidatum lesen.
- [ ] `library_state` inkrementell oder seitenweise laden, statt alle Rezepte beim Start.
- [ ] Hauptbundle weiter aufteilen (Library/Model getrennt nachladen).
- [ ] Terrain auch im separaten Scene-Workspace verfügbar machen. Der World-Workspace unterstützt es bereits.

## Phase 4 · Verbindliche Forma-Pipeline und Three.js Map Importer (1.1.0)

Auftrag 2026-12-16: Forma als Single Source of Truth für statische 3D-Inhalte des Shooters, Compliance-Check im Shooter, universeller Three.js-Map-Importer, Momiji als Referenzmigration.

**Wiederaufnahmepunkt:** P1 bis P11 sind erledigt; weiter in Phase 5. Shooter-Zustand vor der Migration: Git-Tag `forma-pre-momiji-migration` (19b5580) im Shooter-Repo. Die 35 Momiji-/Frostwerk-Bibliotheksdateien unter `library/` sind ungetrackt und wurden nicht verändert.

### Architekturentscheidungen

- Transformationen: Bibliotheks-Props, Blöcke und neue Gruppen tragen optional `scale` als Zahl oder `[x,y,z]` (negativ = gespiegelt), `rotation` (Euler XYZ, Radiant), `quaternion` `[x,y,z,w]`, `parent` (Gruppe) und `pivot`. Vorrang: quaternion > rotation > yaw/pitch/roll. Alte Dokumente bleiben gültig (`src/worlds/transform.ts`).
- Scherungen entstehen nur durch nicht-uniform skalierte Eltern mit gedrehten Kindern. Der Importer erkennt sie und meldet sie. Export und Runtime arbeiten mit vollständigen Matrizen, daher bleibt die Darstellung exakt.
- Importer in zwei Schritten: Ein Recorder (`tools/capture/capture-threejs.mjs`) läuft nur als lokaler CLI-Prozess für Module aus der `forma.config.json` des Spielprojekts und schreibt ein `forma.capture`-JSON. Der Forma-Server (MCP, HTTP) liest nur dieses Datenformat und führt nie fremden Code aus.
- Asset-Erkennung als Kette (ID/Revision → Pack-Manifest → MOMIJI.md/FROSTWERK.md/sources.json → GLB-Hash → Geometrie-Fingerprint → Ähnlichkeit). Unsichere Treffer werden gemeldet, nie dupliziert.
- Stabile Import-IDs aus Quelle, Asset und quantisierter Position. Herkunft in `prop.import` mit Transform-Hash für den Reimport (unverändert / geändert / gelöscht / Konflikt).
- Pack-Manifest Version 2: SHA-256 je Datei, gepinnte Asset-Revisionen, LOD-Dreiecke, Collider-Zählung. `reproducible: true` lässt den Zeitstempel weg, damit derselbe Stand byte-gleich exportiert wird.

### Arbeitspakete

- [x] P1 Transformationssystem: Schema, `transform.ts`, Kit/Collider/Analyse, Export mit Matrizen und Spiegel-Gruppen, Runtime
- [x] P2 Welt-Lichter, Hintergrund, Nebel, Schattenflags, Emitter-Marker
- [x] P3 Capture-Format und Recorder (Szene, Gruppen, Meshes, InstancedMesh, GLTF, Lichter, Nebel, Collider-Callbacks, Primitive vor dem Merge, Dynamik)
- [x] P4 Asset-Erkennung, Konvertierung (Blöcke, Meshes, Props), Bericht
- [x] P5 Reimport mit Herkunft, Konflikten, neuen Revisionen
- [x] P6 Ops `world_import*`, `world_reimport`, `world_compare`, `world_dependencies`, `world_verify_export` (Ultra)
- [x] P7 Importer-UI im World Workspace, Transform Inspector
- [x] P8 Shooter: AGENTS.md, CLAUDE.md, docs/FORMA-WORKFLOW.md, forma.config.json, Compliance-Check (AST), Baseline, Build/Test-Integration
- [x] P9 Momiji: Capture, Import, Welt-Revision, Export, Integration, Ersatz von momiji.js
- [x] P10 Abnahme: 8 Vergleichsansichten, Differenzbericht, Movement, Pfade, Performance, Teständerung, Builds
- [x] P11 Frostwerk und Hafen analysieren (Dry Run), Doku, Abschluss

### Ergebnis

- Momiji: Welt `sh-momiji`, Revisionen 1 (Import), 2 (Spawns, Emitter `leaves`), 3 (Teständerung), 4 (Rücknahme, inhaltsgleich mit 2). Im Shooter gepinnt: `sh-momiji@4`, Paket `public/worlds/momiji/`, 19 Assets mit gepinnten Revisionen. Abnahme in `../shooter/MOMIJI.md` und `../shooter/docs/FORMA-MIGRATION.md`.
- Shooter: `npm run forma:check|validate|status`, Baseline mit 154 Einzelbefunden (Frostwerk 53, Hafen 99, `duel.js` 2), `prebuild`, Tests in `tools/forma/forma.test.mjs` und `momiji.test.js`.
- Tests Forma: 143/143, Shooter: `npm test` grün.

### Nächste Schritte

- [x] Frostwerk: erledigt in 1.2.0 (Phase 5).
- [ ] Hafen: siehe Phase 5, Plan.

## Phase 5 · Game Bridge, Live Sync und Frostwerk-Migration (1.2.0)

Auftrag 2026-12-16. **Wiederaufnahmepunkt:** G1–G9 erledigt. Offen sind nur die Hafen-Migration (Plan unten, zuerst die Forma-Erweiterungen H1–H3) und ein erneuter `check-party.mjs`-Lauf mit beiden Servern des Shooters. Shooter-Stände vor den Migrationen: Git-Tags `forma-pre-momiji-migration` und `forma-pre-frostwerk-migration` (beide 19b5580). Nichts ist committet.

- [x] G1 Projektregister `projects.json` (`${VAR:-standard}`), `src/game/projects.ts`
- [x] G2 Bridge-Kern `src/game/bridge.ts`: Status, Abhängigkeiten, Element- und Datei-Diff, inkrementeller Sync mit Sperre, Prüfung im Temp-Ordner, Sicherung, atomarem Tausch, Pin mit Konfliktprüfung; Rollback (neueste gültige Sicherung), Validierung mit Re-Export, Asset-Upgrades
- [x] G3 Ops `game_*` (10) in `src/agents/game-ops.ts`; `npm run benchmark:game`
- [x] G4 Studio: World → Games (`src/worlds/GamesPanel.tsx`); Farbfelder im World-Inspector repariert
- [x] G5 Live Sync: `src/game/live.ts`, `npm run live`, Middleware im Studio-Dev-Server; im Shooter `forma-map.js`/`forma-live.js`; end to end geprüft (`progress/forma-live-check.mjs`: 2,2 s, Kamera/Bot/Collider-Array erhalten, GPU-Speicher stabil, Pin unverändert)
- [x] G6 Forma-Erweiterungen aus der Migration: `PRIMITIVE_EDITED` im Recorder, Roh-Mesh-Bereiche im Konverter, Vertexfarben-Bündelung der Blöcke im Export, `props.glb` ohne Weltrevision, Draw-Call-Schätzung je Material
- [x] G7 Frostwerk: `sh-frostwerk` r1–r5, Asset `sh-frost-sky` (315322ad-…@1), Export über die Bridge, `frostwerk.js`, Legacy-Module entfernt, Abnahme (`../shooter/FROSTWERK.md`)
- [x] G8 Bridge-Nachweis: r4 Mast gedreht → `game_diff`/`game_sync` (3 Dateien) → im Dev-Server sichtbar → `game_rollback` hash-gleich → r5 = r3 gepinnt; Momiji unverändert
- [x] G9 Compliance: Shooter-Baseline 154 → 99 (nur Hafen), 0 neue Verstöße; Tests `tests/game.test.ts` (8), `tests/edited-primitives.test.ts` (2), Shooter `frostwerk.test.js`

### Hafen-Analyse (keine Migration)

Aufnahme am 2026-12-16 (HEAD 19b5580): 33 Objekte, 15 Meshes und 11 InstancedMeshes, 173 520 Dreiecke, 156 Collider, 7 verifizierte Assets (24 Props), 6 027 Blöcke (5 Materialien, 53 Material-Farb-Paare), 2 353 Entwurfs-Meshes, geschätzt 2 365 Draw Calls.

- **Felsen und Laub:** 1 350 Instanzen von `IcosahedronGeometry(1,0)` (Laub, `range.js`/`props.js`) und 1 001 Felsen aus `DodecahedronGeometry(1)` mit Skalierung und Drehung (`map.js: rock()`). Im Spiel sind sie bereits instanziert bzw. zusammengeführt; der Import macht daraus je ein Mesh, weil Polyeder keine Blockform sind.
- **Wiederverwendbar:** die 7 Sole-Assets (Karren, Kiste, Roller, Wimpel, Laterne, Café-Set, Bank) sind verifiziert; Boxen (620 Instanzen) und Zylinder (80) werden Blöcke und jetzt je Material gebündelt.
- **Fehlend in Forma:** (H1) Polyeder-Blockformen `icosahedron`/`dodecahedron` (Detail 0) mit Größe und voller Rotation → 2 351 Meshes werden Blöcke, im Export 1–2 Draw Calls; (H2) Asset-Texturformat für die 2 Canvas-Texturen; (H3) Marker und Laufzeit-Ausnahmen für die dynamischen Rückgaben von `createRange` (6 Ziele) und `createProps`; dazu 2 Teil-Merges (26 % bzw. 1 % Rohvertices) als Roh-Meshes prüfen.
- **Leistung nach H1:** geschätzt 7 Prop-Batches + 5 Block-Materialien + 2 Rest-Meshes ≈ 14 Draw Calls (heute 26 Meshes), Dreiecke etwa gleich (168 116).
- **Plan:** H1–H3 in Forma mit Tests → Capture mit `--ref forma-pre-hafen-migration` → Import → Überarbeitung (Felsen als Bibliotheks-Asset-Familie prüfen, Entwürfe freigeben) → `game_sync` → Abnahme wie Frostwerk (`progress/frost-acceptance.mjs` als Vorlage, Solo-Kamera, Zielscheiben) → Baseline `--prune` auf 0.

## Phase 6 · World Export Performance & Optimization (1.3.0)

Auftrag 2026-12-16. Commits je Phase (P1 7f8ac47, P2 a4d0521, P3 b124d53, P4 und Doku danach). Die Hafen-Migration bleibt offen, der Benchmark war ein Dry Run.

- [x] P1 Automatisches Batching im Export: Blöcke je Ebene/Material/Decke mit räumlicher Teilung, Instancing gleicher Meshes ab 8 Kopien, Merge der übrigen, dynamische Elemente getrennt, IDs in `extras`, `world.mesh(id)` in der Runtime; `settings.export`, `world_export {batching}`; `tests/batch.test.ts`
- [x] P2 `world_performance`: Schätzung und Messung getrennt, Budget, Verursacher, Vorschläge, kompakt; `tests/performance.test.ts`
- [x] P3 Prozedurale Texturen: Software-Canvas im Recorder, Textur-Assets per SHA-256, Material `texture` mit Weltprojektion, Einbettung in `world.glb`, Ops `texture_*`, Studio-Route; `tests/textures.test.ts`
- [x] P4 Hafen-Benchmark: 2 366 → 21 Draw Calls (nach P4b 2 368 → 20) (Ziel ≤ 50), off = auto im Bild, Ursachen der Abweichungen zum Original dokumentiert ([docs/PERFORMANCE.md](docs/PERFORMANCE.md#hafen-benchmark-130)); Werkzeug `../shooter/progress/hafen-benchmark.mjs`
- Damit erledigt aus der Hafen-Analyse: H2 (Canvas-Texturen). H1 (Polyeder-Blöcke) ist für die Draw Calls nicht mehr nötig: 2 351 Polyeder werden 2 instanzierte Batches. Für die Qualität bleibt die Überarbeitung zu Assets.
- [x] P4b Import-Treue: Render-Zustand der Materialien (`unlit`, `side`, `fog`, `depthWrite`), Farbverlaufs-Primitive als Vertexfarben-Meshes, Ebenen hinter der Fläche, Block-Schatten-Flags im Export; Hafen danach 2 368 → 20 Draw Calls und 0–3,6 % Bildabweichung zum Original (vorher 3–28 %); `tests/render-state.test.ts`
- [x] H3 Laufzeitobjekte: Rückgaben mit `returns: "dynamic"`/`"reference"` als Marker `object`, dynamische Gruppen als eigener Knoten (`world.group(id)`), Studio-Schalter „Dynamic“; Hafen 6/6 Zielscheiben, 25 Draw Calls einschließlich Scheiben; `tests/runtime-objects.test.ts`
- [x] Hafen über die Game Bridge als `sh-hafen@2` migriert. Riptide `e496f4d`, 0 Legacy-Befunde. Rohgeometrie bleibt Entwurf.
- [x] [Workshop, Kern Play und kompakte Agentenbefehle](docs/STUDIO-TOOLS.md). Projektverwaltung und produktive Shooter-Kern-Umstellung sind separate Aufgaben.

