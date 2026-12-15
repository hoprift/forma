# Forma Major Upgrade – Fortschritt

Status: `[ ]` offen, `[~]` teilweise, `[x]` erledigt und getestet. Stand 2026-12-15 (0.5.0).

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
  - [ ] Nicht rechtwinklige Räume und Gelände
  - [ ] `world_preview` und Workspace in `test:e2e` und `test:visual` aufnehmen

## Prüfergebnisse (letzter Lauf)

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
- [ ] Geländehöhe im Szenen-Editor.
