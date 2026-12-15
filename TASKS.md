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

## Prüfergebnisse (letzter Lauf)

| Prüfung | Ergebnis |
| --- | --- |
| `npx tsc --noEmit` | sauber |
| `npm test` | 79/79 (davon 13 neu für 0.5.0) |
| `npm run build` | ok, Warnung zur Größe des Hauptbundles (1,28 MB) |
| `node check.mjs` | bestanden |
| `node lab-check.mjs` | bestanden |
| `npm run test:e2e` | 17/17, keine Seitenfehler |
| `npm run test:visual` | 20/20 (5 Workspaces × 4 Auflösungen) |
| `npm run test:perf` | 1.016 Assets, siehe docs/PERFORMANCE.md |
| `npm run benchmark` | Tool-Liste 8.993 Tokens (Kern 1.043, kompakt 2.097, ultra 204). 20 Props: kompakt 8.363 → ultra 2.110 Tokens. Alte Testaufgabe 10.293 → 2.813 |
| `npm run test:demo` | bestanden: 175 Props, 3 Cluster, 196 Instanzen, 20 Draw Calls, 30 GLB je einmal |
| `npm run test:racing-demo` | bestanden: Coast 75 Instanzen / 17 Draw Calls in 95–120 ms, Monte Sole 69 / 22 in 67–74 ms, Streckenwechsel gibt Speicher frei, abgebrochene GLB → `LOAD_FAILED` → `retry()` |

## Bekannte Grenzen

Siehe README, Abschnitt „Grenzen". Wichtigste offene Punkte für spätere Arbeit:

- [ ] Revisionszeitpunkt in der Revisionsdatei speichern statt aus dem Dateidatum lesen.
- [ ] `library_state` inkrementell oder seitenweise laden, statt alle Rezepte beim Start.
- [ ] Hauptbundle weiter aufteilen (Library/Model getrennt nachladen).
- [ ] Geländehöhe im Szenen-Editor.
