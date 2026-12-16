# Performance

Messungen vom 2026-12-15 auf dem Entwicklungsrechner (Windows 11, Edge über Playwright, headless mit SwiftShader). Headless-Rendering läuft auf der CPU. GPU-gebundene Werte sind deshalb pessimistisch, und die Bildrate ist auf 60 fps begrenzt. Die Zahlen sind Größenordnungen und keine garantierten Werte.

## Bibliothek mit 1.016 Assets · `npm run test:perf`

1.000 gespeicherte Assets (vorhandene Revisionen unter neuen UUIDs kopiert) plus 16 Presets, Viewport 1440×900.

| Messung | Wert |
| --- | --- |
| `library_state` (alle Revisionen, Metadaten, Collections) | 667 ms kalt, 584 ms warm, 2,5 MB JSON |
| Erstes Raster sichtbar (Presets) | 2,4 s nach Seitenaufruf |
| Alle 1.016 Assets gelistet | 3,0 s nach Seitenaufruf |
| Suche `perf 5` / `tag:racing` / `tris:<800` / leeren | 100 / 107 / 101 / 69 ms bis zum nächsten Frame |
| Kacheln im DOM (virtualisiert) | 36–42 von 1.016 |
| DOM-Knoten gesamt | 944 |
| Scrollen über die gesamte Liste (120 Schritte) | Mittel 16,6 ms je Frame, p95 34,3 ms, max. 175 ms |
| JS-Heap | 69 MB |

Die Spitzen beim Scrollen kommen von neu sichtbaren Vorschaubildern. Ein gemeinsamer Renderer (kein WebGL-Kontext je Kachel) rendert sie in einer Warteschlange über Leerlauf-Frames verteilt. Aufträge für Kacheln, die den Sichtbereich verlassen, werden abgebrochen. Ergebnisse liegen im Speicher (LRU) und in IndexedDB nach Rezept-Hash, ein Neuladen rendert sie also nicht erneut. Die Messung lief mit leerem Cache.

## Szenen-Editor

Gemessen im Scene-Workspace im Headless-Browser (GPU-Instancing, LOD und Frustum-Culling aus `runtime.js`, Instanzen je Asset und LOD in einem `InstancedMesh`).

| Instanzen | CPU je Frame (Update, LOD-Wahl, Culling) |
| --- | --- |
| 100 | 0,37 ms |
| 500 | 0,66 ms |
| 1.000 | 0,84 ms |
| 5.000 | 2,66 ms |

GPU-Zeit im Headless-Browser lag bei 1,5–2,9 ms. Die Zahl der Draw Calls hängt von der Zahl verschiedener Assets ab, nicht von der Zahl der Instanzen: ein Draw Call je Asset, sichtbarer Detailstufe und Materialpass.

## Model-Workspace

- Der Viewport rendert nur bei Änderungen (Kamera, Auswahl, Rezept). Im Leerlauf fällt keine GPU-Last an. Die Statusleiste zeigt Dreiecke, Vertices, Draw Calls, Abmessungen, Budgetauslastung LOD 0, Bildrate und Renderzeit.
- Jede Rezeptänderung baut das Modell neu. Gemessen in Node (Mittel aus 10 Läufen): Sole Scooter v2 (35 Teile, 1.276 Dreiecke) 5,2 ms, Market Stall (6.796 Dreiecke) 19,2 ms. Baugruppen sind auf 48 Teile begrenzt.
- Der Audit läuft im Quality-Workspace in einem Web Worker und blockiert die Oberfläche nicht.

## Agenten · `npm run benchmark`

| Messung | Tokens (o200k_base) |
| --- | --- |
| Tool-Liste, 22 Tools | 5.329 |
| Tool-Liste, nur Kern (`FORMA_MCP_TOOLS=core`) | 1.043 |
| Zehn typische Aufrufe, Anfrage + Antwort | 3.517 |

Details in [MCP.md](MCP.md).

## Game Bridge · `npm run benchmark:game`

Antwort-Tokens (o200k_base, minifiziert) auf einer Kopie von Momiji (974 Props, 19 Assets): Status 123, Abhängigkeiten 827, Prop-Änderung mit `game_diff` 87, Sync 75, Map-Änderung mit Diff 102, Sync 82, Validierung mit Re-Export 42, Rollback 68. Ein Sync nach einer Prop-Änderung dauert etwa 160 ms und schreibt 3 von 10 Dateien. Details in [GAME-BRIDGE.md](GAME-BRIDGE.md#tokens).

## Hafen-Benchmark (1.3.0)

Dry Run am 2026-12-16, keine Migration: Der Riptide-Hafen (`map.js`, `range.js`, `props.js`) wurde neu aufgenommen und als Scratch-Welt importiert (`FORMA_WORLDS`, `FORMA_TEXTURES` im Scratchpad). Er wurde zweimal exportiert und mit `progress/hafen-benchmark.mjs` im Shooter gerendert (960 × 540, SwiftShader, Lichter wie in `main.js`, 9 Ansichten). Die Zielscheiben stehen in beiden Varianten an ihrer Startposition; im Paket sind es dynamische Gruppen, die das Testbild über ihre Objekt-Marker und `world.group(id)` findet (6/6).

| | Original (Spielcode) | Forma `batching: off` (≈ 1.2) | Forma `auto` (1.3) |
| --- | --- | --- | --- |
| Draw Calls der Welt mit Zielscheiben (ohne Culling, ohne Schatten) | 26 | 2 373 | **25** |
| Draw Calls je Ansicht inkl. Schattenpass | 26–41 | 1 791–3 826 | 25–38 |
| Dreiecke gesamt | 173 520 | 169 376 | 169 376 |
| Mesh-Objekte | 26 | 2 373 | 25 |
| `world.glb` | – | 16,4 MB | 10,7 MB |
| Laden bis zur Szene | 380 ms | 286 ms | 148 ms |
| Collider | 156 | 156 (exakt) | 156 (exakt) |

Die Zahlen schließen seit der Übernahme der Laufzeitobjekte die sechs Zielscheiben ein (je ein eigener Knoten `group:<id>`, nie gebündelt); ohne sie waren es 20 Draw Calls. `world_performance {measure:true}` ohne Zielscheiben: geschätzt 20 Draw Calls, 170 036 Dreiecke, 15,6 MB GPU-Speicher; gemessen 20, 169 376 und 15,2 MB. Das Ziel von höchstens 50 Draw Calls ist erreicht. Das Spiel hatte seine Geometrie bereits von Hand zusammengeführt; Forma erreicht diesen Wert jetzt automatisch aus editierbaren Elementen (6 026 Blöcke, 2 354 Meshes, 24 Props).

**Bild:** `off` gegen `auto` weicht in jeder Ansicht um höchstens 0,05 % der Pixel ab (Rundung zusammengeführter Vertexfarben). Gegen das Original weichen noch 0–3,6 % der Pixel ab, die mittlere Abweichung liegt unter 3/255. Der erste Benchmark hatte 3–28 % gezeigt, mit drei Ursachen im Import. Alle drei sind behoben:

- **Himmel:** Primitive mit Farbverlauf in den Vertexfarben werden Roh-Meshes mit Vertexfarben (`PRIMITIVE_COLORS`). Materialien behalten `unlit`, `side`, `fog` und `depthWrite`. Der Export schreibt `KHR_materials_unlit`, kehrt bei Rückseiten-Materialien die Dreiecke um und übergibt Nebel und Tiefe als Extras an `forma-world.js`.
- **Rinnen an den Hauswänden:** Ebenen werden hinter ihrer Fläche aufgedickt, statt mittig. Die sichtbare Fläche bleibt an ihrer Stelle.
- **Schatten auf dem Wasser:** Blöcke mit `shadow {cast:false, receive:false}` bekamen im Export trotzdem Schatten. Jetzt erhalten sie ein eigenes Mesh mit den richtigen Flags (`L0_<material>_shadowOff`, `extras.cast/receive`).

Restabweichungen:
- Ansicht `8-range` (Zielscheiben) weicht noch um 0,9 % ab (vorher 3,2 %, als die Scheiben im Original fehlten): Kantenglättung der unbeleuchteten Scheibenringe.
- Einzelne Flächen der Inselfelsen sind leicht anders schattiert.

Ergebnisse: `../shooter/progress/hafen-benchmark/` (`legacy`, `forma-off`, `forma-auto`, Vergleichsordner mit `report.md`). Erneut ausführen:

```
npx tsx cli.ts world_export '{"id":"<welt>","reproducible":true,"batching":"auto"}'
node progress/hafen-benchmark.mjs capture forma-auto <export-ordner> auto   # im Shooter
node progress/hafen-benchmark.mjs compare legacy forma-auto
```

## Bundle · `npm run build`

| Datei | Größe | gzip |
| --- | --- | --- |
| Hauptbundle (React, Three.js, Editor, Library, Model) | 1.282 kB | 363 kB |
| Quality-Workspace (nachgeladen) | 85 kB | 32 kB |
| Scene-Workspace (nachgeladen) | 66 kB | 19 kB |
| Variants-Workspace (nachgeladen) | 27 kB | 10 kB |
| Audit-Worker | 491 kB | |

Variants, Quality und Scene werden erst beim ersten Öffnen geladen. Vite warnt wegen der Größe des Hauptbundles. Die Warnung ist bekannt und hat keine Funktionsfolgen.

## Terrain am 15.12.2026

Ein lokaler Durchlauf von `npm run benchmark:terrain` unter Node 25.8.1. Gemessen wurden Generierung, ein Batch für Platz und Region sowie eine einzelne Höhenabfrage. Zeitangaben enthalten die Speicherung. Die Tokenzahlen zählen kompakte JSON-Nutzdaten mit o200k_base ohne MCP-Hülle, Tool-Liste, Hilfetexte und Bilder. Es sind keine Claude-Abrechnungswerte.

| Breite und Tiefe | Raster | Generierung | Batch | Eingabe / Ausgabe |
| --- | --- | ---: | ---: | ---: |
| 256 m | 257² | 975 ms | 274 ms | 158 / 163 |
| 1024 m | 1025² | 1307 ms | 212 ms | 162 / 166 |
| 4096 m | 1025² | 1081 ms | 166 ms | 162 / 165 |

Die 4096-m-Karte nutzt 4 m Zellgröße, beide kleineren Karten 1 m. Gemessen wurde die CPU-Verarbeitung. Bildrate, GPU-Speicher und Ladezeiten im jeweiligen Spiel müssen dort separat geprüft werden.
