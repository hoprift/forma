# Forma · Prop Studio

Lokaler, parametrischer 3D-Asset-Editor für Low-Poly-Props mit Bibliothek, Modellierung, Varianten, Qualitätsprüfung und Szenen-Editor. Agenten nutzen dieselben Funktionen über CLI und MCP.

Lokal mit Node 25 und npm getestet. Nach `npm ci` startet `npm run dev -- --port 5181` den Editor unter http://127.0.0.1:5181/. Nur dieser Entwicklungsserver stellt die lokale Dateiablage bereit. Der statische Build enthält Vorschau und Export, aber keine Schreib-API.

Weitere Dokumentation:

- [Tastenkürzel](docs/SHORTCUTS.md)
- [CLI, MCP und Browser-API](docs/MCP.md)
- [Runtime-API für Three.js, Aliase und Cluster](docs/RUNTIME.md)
- [Datenformate](docs/DATA-FORMATS.md)
- [Three.js Map Importer und Reimport](docs/IMPORT.md)
- [Qualitätsprüfung und Budgets](docs/QUALITY.md)
- [Performance-Messungen](docs/PERFORMANCE.md)
- [Änderungen](CHANGELOG.md)
- Gestaltungs- und Prüfvorgaben für Assets: [AGENTS.md](AGENTS.md)

## Oberfläche

Oben wechseln fünf Workspaces (Alt+1 bis Alt+5). Daneben stehen Name, Revision, Status und Speicherzustand des aktiven Assets sowie Undo/Redo, Speichern und Export. Ctrl+K öffnet die Befehlspalette mit allen Aktionen, Shift+? die Kürzelübersicht. Mehrere Assets lassen sich in Tabs gleichzeitig öffnen, jeder Tab hat seinen eigenen Undo-Verlauf. Die Statusleiste zeigt Dreiecke, Vertices, Draw Calls, Abmessungen, die Auslastung des LOD-0-Budgets, die Bildrate und das Prüfergebnis.

Die linke Seitenleiste hat die Reiter Library, Collections, Outliner und Favourites. Seitenleiste und Inspector lassen sich in der Breite ziehen und einklappen (Ctrl+B, Ctrl+Alt+B). Alt+Z blendet alle Panels aus. Die Oberfläche ist für 1280×720 bis 2560×1440 geprüft.

### Library

Raster- oder Listenansicht der gesamten Bibliothek, virtualisiert für tausende Assets. Filter nach Status, Typ, Strecke, Tag und Kategorie, Sortierung, Kachelgröße und archivierte Assets. Die Suche versteht deutsche und englische Stichwörter, einzelne Tippfehler, Quelldateien, Bauteile und die Felder `tag:`, `status:`, `track:`, `type:`, `tris:<800` und `id:`.

Ctrl- und Shift-Klick wählen mehrere Assets. Für die Auswahl gibt es IDs kopieren, Tags setzen, einer Collection zuordnen, Export (GLB je LOD, Rezept, ZIP) sowie Archivieren und Wiederherstellen. Das Kontextmenü bietet zusätzlich Öffnen in neuem Tab, Favorit, Status und Versionsverlauf.

Status (Draft, In Review, Approved, Archived), Tags, Beschreibung und Favoriten liegen getrennt von den Revisionen in `library/meta/`. Eine Änderung daran erzeugt keine neue Revision. Freigegeben wird immer eine konkrete Revision. Spätere Revisionen ersetzen die Freigabe nicht.

Collections sind manuell oder regelbasiert (Strecke, Typ, Tag, Status, Suchtext), verschachtelbar und per Drag & Drop befüllbar. Löschen einer Collection löscht keine Assets.

### Model

Links ein Preset oder Asset wählen, rechts Parameter, Bauteile, Modifikatoren und Farben ändern. Das Plus startet ein Custom Model aus einzelnen Teilen. Grundformen verwenden den Mittelpunkt als Ursprung, fertige Props die Mitte der Unterseite. Die gesamte Komposition wird vor dem Export mittig auf den Boden gesetzt.

- **Auswahl**: Klick im Viewport oder im Outliner, Ctrl/Shift erweitert, Shift+Ziehen zieht ein Rechteck. Der Outliner zeigt Teile und Gruppen mit Sperren, Ausblenden, Umbenennen, Suche, Isolation und Drag & Drop.
- **Transformieren**: Gizmo für Verschieben, Drehen, Skalieren (W, E, R) im lokalen oder globalen Raum. Der Pivot ist gemeinsam oder je Teil. Ein kompletter Zug ist ein Undo-Schritt. Zahlenwerte im Inspector, Ziehen am Feldnamen ändert stufenlos.
- **Snapping** (Shift+S): Raster, Winkel- und Skalierungsschritte, Ecken, Kanten, Oberflächen, Boden und Bounding-Box-Punkte anderer Teile.
- **Werkzeuge**: Duplizieren, Gruppieren, Ausrichten und Verteilen, Array (linear und radial), Spiegeln je Achse, Bevel mit Segmenten, Maßband (M), Material-Pipette (I), Vertex-Bearbeitung (V), Explosionsansicht.
- **Ansicht**: Material, Solid, Wireframe, Flat, Normalen, Matcap, Röntgen und Ausrichtung, Overlays für Wireframe, Raster und Bounding Boxes, Perspektive und Hauptansichten.

Grundformen: bevel rundet einen Quader ab. pipe und link ziehen ein Rohr entlang von path (XYZ-Punkte). extrude und lathe verwenden profile mit XY-Paaren (bei lathe ist X der Radius). repeat und step erzeugen eine Reihe, radial dreht Kopien um eine Achse, mirror spiegelt. Unter Parts → Add part stehen Presets und gespeicherte Komponenten zur Auswahl. Gespeicherte Modelle werden inklusive Version als Momentaufnahme eingebettet.

Speichern (Ctrl+S) legt eine neue Revision auf Basis der geöffneten an. Hat inzwischen jemand anderes eine neuere Revision gespeichert, meldet der Dialog den Konflikt, statt sie zu ersetzen. Revisionsdateien werden nie überschrieben. Der Versionsverlauf (Alt+H) zeigt alle Revisionen mit Rezeptunterschieden, öffnet eine Kopie, stellt einen Stand als neue Revision wieder her oder gibt eine Revision frei.

Ungespeicherte Tabs werden laufend als Entwurf im Browser gesichert. Nach einem Absturz oder geschlossenen Fenster bietet der Editor beim nächsten Start die Wiederherstellung an. Entwürfe erzeugen nie eine Bibliotheksrevision.

Export (Ctrl+E): GLB für Spiele, PNG des Viewports, Rezept als JSON, ZIP mit recipe.json, drei LOD-GLBs und runtime.js.

### Variants

Erzeugt 4 bis 16 deterministische Varianten eines Assets: Farbe, Material, Größe, Proportion, Teileanzahl und Parameter, jeweils abschaltbar, mit Stärke, Seed und Sperren einzelner Werte. Presets (eingebaut oder eigene) geben Paletten und Tendenzen vor. Varianten lassen sich vergleichen, als Ausgang für ähnliche Varianten nutzen, im Editor öffnen und als neue Assets speichern.

### Quality

Audit mit Budgets je Asset-Klasse, Geometrieprüfungen und GLB-Rückimport, LOD Inspector mit Abstandsschieber und Silhouettenvergleich, Vergleich von bis zu vier Ständen, Fernansicht an der Monte-Sole-Strecke und Bericht als JSON und HTML. Details in [docs/QUALITY.md](docs/QUALITY.md). Direktlink: http://127.0.0.1:5181/#lab

### Scene

Szenen aus Bibliotheks-Assets: Assets aus der Liste in den Viewport ziehen, mit Gizmo und Snapping platzieren, in Ebenen und Gruppen ordnen. Pfadregeln setzen Assets entlang einer Kurve (Abstand, Versatz, beidseitig, Ausrichtung, Zufallsstreuung), Streuregeln verteilen sie per Pinsel. Ausschlusszonen, Mindestabstand und Kollision gelten für alle Regeln. Assets werden als neueste, feste oder freigegebene Revision referenziert. Kameras, Kamerafahrt, Umgebung (Tag, Abend, Nacht, Studio), Schatten und Nebel sind einstellbar. Die Validierung meldet fehlende Assets, Überlappungen und Budgetüberschreitungen. Export als bearbeitbares JSON, Szenen-GLB mit Instancing oder ZIP-Laufzeitpaket für Three.js. Szenen liegen revisioniert unter `scenes/`.

Der Promenaden-Generator und die Monte-Sole-Vorschau sind weiterhin erreichbar.

### Generators

Prozedurale Generatoren als Node-Graphen, ähnlich Geometry Nodes: Gebäude, Fahrzeuge, Vegetation, Infrastruktur und konstruktive Details mit Parametern, Seeds und Regeln. Live-Vorschau, Varianten, Übergabe an den Modell-Workspace. Dieselben Graphen lassen sich über MCP mit `graph_edit` und `graph_run` erzeugen und bearbeiten. Details in [docs/GENERATORS.md](docs/GENERATORS.md).

### World

**World → Terrain** öffnet den Landschaftseditor. Wähle **Forma – Mediterranean Valley** zum Erkunden oder erstelle mit **Generate** ein eigenes Gelände. [Terrain und Runtime](docs/TERRAIN.md) · [Agenten-Anleitung für Spielprojekte](docs/SHOOTER-AGENTS.md)

Begehbare Umgebungen im Format `forma.world` (1 Einheit = 1 m): Räume, Gebäude mit Stockwerken, Treppen und Dächern, Blockout, modulare Bauteile mit Sockets, Möbel und Bibliotheks-Props, Collider und Gameplay-Marker. Werkzeuge mit Raster-Snapping, Kollisionsansicht, Stockwerk-Schnitt, Spieler-Referenzfigur und Live-Validierung (Maßstab, Erreichbarkeit, Kollisionen, Budget). Vorlagen für Arena, Haus, Wohnung, Büro, Straße, Dorf und Dungeon. Export als Spielpaket mit GLB, Collidern, Markern und Navigationsgraph. Agenten bauen ganze Umgebungen mit `world_create`, `world_building`, `world_room`, `world_connect`, `world_furnish` und lesen sie kompakt über `world_outline`. Details in [docs/WORLDS.md](docs/WORLDS.md). Bestehende Three.js-Maps übernimmt **World → Import** (oder `npm run capture` und `world_import`) als editierbare Welt mit gepinnten Bibliotheks-Assets, Collidern, Licht und Umgebung: [docs/IMPORT.md](docs/IMPORT.md).

## Agenten

Im Projektordner ausführen. Für kleine Antworten npm im Silent-Modus verwenden.

```powershell
npm run --silent studio -- search urban
```

```powershell
npm run --silent studio -- describe bench
```

```powershell
npm run --silent studio -- validate assembly '@example.json'
```

Weitere ursprüngliche Befehle: `preview`, `variant`, `export` mit derselben Form. Zuerst search, dann describe für eine ID. Nur bei Bedarf ein Bild abrufen. Preview startet einen kurzlebigen Vite-Server und Edge unter Windows. Auf anderen Plattformen wird Playwright Chromium benötigt. Die Ausgabe landet unter output/. Variant erzeugt eine neue UUID, die anstelle der Preset-ID funktioniert. JSON-Optionen als drittes Argument oder als @Datei übergeben. Beispiel für eine Bank mit vier Sitzlatten und höchstens 500 Dreiecken:

```json
{"patch":{"name":"Parkbank","count":4,"width":1.1},"view":"front","budget":500}
```

View unterstützt angle, front, side und top. Für validate, preview und export kann zusätzlich lod mit 0, 1 oder 2 angegeben werden. Validate liefert withinBudget, die übrigen schreibenden Befehle brechen bei Überschreitung ab. Für assembly zeigt example.json die Struktur. Maximal 48 Teile, yaw in Radiant.

Dazu kommen 21 neue Operationen für Verlauf, Vergleich, Audit, Revisionen mit Konfliktprüfung, Freigabe, Collections, Varianten, Stapelexport, Szenen, Stapelerstellung mit Deltas, Cluster und Laufzeitpakete, zum Beispiel:

```powershell
npm run --silent studio -- assets_history '{"id":"97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed","limit":3}'
```

`npm run --silent studio -- help` listet alle Operationen. Antworten sind kompaktes JSON, Fehler strukturiert mit stabilem Code (Exit-Code 2 bei Revisionskonflikt). Schreibende Operationen unterstützen `dryRun`. Vollständige Referenz in [docs/MCP.md](docs/MCP.md).

MCP über stdio mit `npm run --silent mcp` im Projektordner starten. Alternativ für Codex in der lokalen MCP-Konfiguration den folgenden Block verwenden. Die Konfiguration wurde nicht global geändert.

```toml
[mcp_servers.forma]
command = "node"
args = ["--import", "tsx", "mcp.ts"]
cwd = 'C:\Projects\forma'
```

Die sechs ursprünglichen Tools `assets_search`, `assets_describe`, `assets_validate`, `assets_variant`, `assets_export` und `assets_preview` sind unverändert. `FORMA_MCP_TOOLS=core` meldet nur diese sechs (1.043 statt 6.077 Tokens für die Tool-Liste). `FORMA_MCP_TOOLS=compact` ergänzt `assets_batch`, `cluster_save` und `runtime_export` und antwortet standardmäßig minimal, `detail: true` liefert die volle Antwort. Eine Testaufgabe braucht damit 2.756 statt 7.376 Tokens und 5 statt 10 Aufrufe.

| Umgebungsvariable | Wirkung |
| --- | --- |
| `FORMA_LIBRARY` | Bibliotheksordner, Standard `library/` |
| `FORMA_SCENES` | Szenenordner, Standard `scenes/` |
| `FORMA_OUTPUT` | Ausgabeordner, Standard `output/` |
| `FORMA_MCP_TOOLS` | `core`, `compact`, `ultra` (ein Tool `forma {op, a}`) oder kommagetrennte Toolnamen |
| `FORMA_MCP_COMPACT` | `1`: minimale Antworten bei jeder Tool-Auswahl |
| `FORMA_RACING_DIR` | Ordner des Racing Game für `racing_import`, Standard `../racing` (nur gelesen) |
| `FORMA_CHECK_URL` | Browsertests gegen einen laufenden Server statt eines eigenen |

## Runtime-API, Aliase und Cluster

Assets bekommen auf Wunsch einen eindeutigen Alias wie `sole-scooter` (Inspector → Metadata → Alias oder `assets_meta`). Der Alias gilt überall statt der UUID. Mehrere Props lassen sich als Cluster speichern (Scene-Workspace → Auswahl → „Save as cluster" oder `cluster_save`). `runtime_export` schreibt ein eigenständiges Paket, das ein Spiel ohne Editor lädt:

```js
import { createForma } from "./props/forma-runtime.js"
const forma = await createForma(scene, "./props/forma.json")
const lamp = forma.spawn("sole-piazza-lamp", [4, 0, 2])
forma.spawn("cafe-corner", [20, 0, -10], { rotation: Math.PI })   // Cluster
renderer.setAnimationLoop(() => { forma.update(camera); renderer.render(scene, camera) })
forma.remove(lamp)
forma.dispose()
```

Jede Geometrie wird einmal geladen und mit LOD und Instancing aus `runtime.js` gezeichnet. Die Demo in `demo/runtime/` (`npm run demo`) baut eine Promenade mit 175 Props und drei Clustern nur über diese API. Details in [docs/RUNTIME.md](docs/RUNTIME.md).

## Racing-Migration

Library → **Racing migration** zeigt die Mapping-Registry: welche Props des Racing Game auf welche Forma-Assets zeigen, je Strecke mit Abdeckung, Status (`imported` bis `verified`, `legacy-removed`), Konfidenz und Problemen. Dort lassen sich die Notizen `library/Racing-*.md` als Kandidaten importieren (erst Vorschau), Status setzen und JSON/CSV exportieren. `runtime_track_pack` schreibt daraus ein Paket je Strecke; `createForma(...).preloadTrack("Coast")` lädt es im Spiel. Die Demo in `demo/racing/` (`npm run demo:racing:build`, `npm run demo:racing`) zeigt den Ablauf mit zwei Strecken. Anleitung für das Spiel: [docs/RACING-INTEGRATION.md](docs/RACING-INTEGRATION.md), aktueller Stand: [docs/MIGRATION-READINESS.md](docs/MIGRATION-READINESS.md).

## Three.js

Die GLB-Datei in die öffentlichen Assets eines Spiels übernehmen. Die Geometrie verwendet Vertexfarben, Y zeigt nach oben. Der folgende Code setzt eine vorhandene Szene mit Beleuchtung voraus.

```js
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
const {scene: prop} = await new GLTFLoader().loadAsync('/props/riviera.glb')
prop.position.set(12, 0, 4)
scene.add(prop)
```

Export → ZIP enthält recipe.json, drei GLBs und runtime.js. Nach dem Entpacken kann ein Spiel die Dateien so nutzen:

```js
import * as THREE from 'three'
import {loadTrackProps} from './runtime.js'
const placements = [0, 15, 30].map(z => new THREE.Matrix4().makeTranslation(8, 0, z))
const props = await loadTrackProps(scene, [0,1,2].map(i => '/props/lod'+i+'.glb'), placements)
props.update(camera) // pro Frame vor renderer.render aufrufen
// Beim Entladen der Strecke props.dispose() aufrufen
```

Die Instanzgruppen wechseln bei 24 und 65 Metern die Stufe und blenden ab 210 Metern aus. Die Schwellwerte sind Parameter in batchLevels, zusammen mit optionalem Frustum-Culling und Überblendung. Pro sichtbarer Detailstufe fällt ein Instanz-Draw-Call pro Materialpass an. Das ZIP einer Szene enthält zusätzlich die Instanzliste und einen Loader.

Die Vegetationsgeneratoren sind aus dem benachbarten Racing-Projekt übernommen und am Boden gekürzt. Nach einem neuen Checkout mit benachbartem ../racing erzeugt `npm run racing:sync` die lokale Vorschau unter .racing/ und erneuert track.json. Der Quellordner des Spiels bleibt unverändert.

## Tests

| Befehl | Inhalt |
| --- | --- |
| `npm test` | 126 Unit-Tests: Welten (Format, Kit, Generatoren, Validierung, Sockets, GLB, Ops), Geometrie, GLB-Rückimport, Versionierung, Budgets, Audit, LOD, Varianten, Szenen, Aliase, Cluster, Runtime-API, Deltas, MCP-Katalog, Kompakt- und Ultra-Modus, Familien, Ähnlichkeit, Stapelprüfung, Alias-Backfill, Mapping-Registry, Import, Readiness, Track-Packs, inkrementeller Export |
| `npm run build` | Typprüfung und Frontend-Build |
| `node check.mjs` | Grundablauf im Browser: Suche, Parameter, Speichern, Neuladen, Export, Custom Model |
| `node lab-check.mjs` | Quality, LOD, Monte Sole, Spielvorschau, Suche, Vertex-Bearbeitung, ZIP |
| `npm run test:e2e` | 17 Abläufe im echten Editor: Auswahl, Transformation, Gizmo, Snapping, Gruppen, Palette, Revision, CLI-Konflikt, GLB-Rückimport, Entwurfswiederherstellung, Bibliothek, Varianten, Quality-Bericht, Szene |
| `npm run test:visual` | Screenshots aller Workspaces bei vier Auflösungen mit Layoutprüfung nach output/visual/ |
| `npm run test:perf` | Bibliothek mit 1.000 Assets |
| `npm run test:demo` | Runtime-Demo im Browser: mindestens 100 Props, Cluster, Draw Calls, jede GLB einmal |
| `npm run test:racing-demo` | Racing-Demo im Browser: Laden je Strecke, Mehrfachinstanzen, Streckenwechsel mit Freigabe, Fehler und Retry |
| `npm run benchmark` | Token-Messung der MCP-Nutzlasten und Vorher/Nachher-Vergleich des Kompaktmodus |

Alle Browsertests starten selbst einen Dev-Server auf eigenem Port (5191 bis 5198) mit einer Kopie der Bibliothek in einem temporären Ordner. Die echte Bibliothek bleibt unverändert. Ein Server auf Port 5181 wird nicht benötigt.

## Grenzen

- Revisionszeiten stammen aus dem Änderungsdatum der Datei. In kopierten Bibliotheken (Backup, Checkout, Testkopie) zeigen sie deshalb das Kopierdatum.
- Der Editor lädt beim Start alle Rezepte (`library_state`, bei 1.000 Assets 2,5 MB, rund 0,6 s). Das wächst linear mit der Bibliothek.
- Jedes Prop ist ein zusammengeführtes Mesh mit Vertexfarben. Draw Calls und Materialien sind deshalb immer 1, und Materialien gibt es nur als Farben und Oberflächenprofil, nicht als Texturen.
- Die Prüfungen auf Z-Fighting, verdeckte Flächen, Überlappung und schwebende Teile sind Heuristiken. Sie ersetzen keine Sichtprüfung nach AGENTS.md.
- Ausblenden und Isolieren wirken nur im Viewport. Export und Audit enthalten immer das ganze Modell.
- Eigene Varianten-Presets, Entwürfe und Einstellungen liegen im Browserprofil und werden nicht zwischen Rechnern oder Browsern geteilt. CLI und MCP kennen nur die eingebauten Varianten-Presets.
- Der Szenen- und Weltboden ist eine Ebene. Ein Geländemodell gibt es nicht.
- Welten haben noch keinen Play-Modus, keine Physik-Engine und kein NavMesh. Räume sind achsparallele Rechtecke.
- Vorschau, Batch-Vorschau und Bildberichte über CLI/MCP brauchen Edge (Windows) oder Playwright Chromium.
- Das Hauptbundle ist 1,39 MB groß (397 kB gzip). Vite warnt deshalb beim Build.
- Performancezahlen stammen aus einem Headless-Browser mit Software-Rendering und sind Größenordnungen.
- Die Schreib-API gibt es nur im Dev-Server. Der statische Build kann nicht speichern.
- Das Laufzeitpaket ist ein Schnappschuss: Neue Revisionen, Aliase oder Cluster erscheinen im Spiel erst nach einem neuen `runtime_export`.
- Cluster lassen sich im Editor nur anlegen und als neue Revision überschreiben. Zum Bearbeiten und Platzieren in Editor-Szenen gibt es noch keine Oberfläche; im Spiel geht beides über `spawn`.
- Die Runtime-API blendet ganze Instanzen per Entfernung und Frustum aus, sortiert aber nicht nach Tiefe. Transparente Materialien gibt es in Forma ohnehin nicht.
- Modellierungs-Kernel (0.7.0):
  - Inset wirkt nur auf einzelne Flächen. Einen Region-Modus gibt es nicht.
  - Ein Boolean-Ziel, das wiederholt oder gespiegelt ist, wirkt nur mit seiner ersten Kopie.
  - Constraints setzen voraus, dass Quelle und Ziel im selben Elternraum liegen.
  - Gizmo-Skalierung rechnet die Skalierung einer Gruppe nicht um.
  - Der Edit-Modus arbeitet nur auf Teilen vom Typ `mesh`. Andere Teile werden vorher umgewandelt.
  - Die Auswahl im Edit-Modus bezieht sich auf das Quell-Mesh, nicht auf das Ergebnis des Modifier-Stacks.
  - Meshes sind auf 4.000 Vertices und 4.000 Flächen begrenzt. Das Kernel-Ergebnis eines Teils ist auf 60.000 Flächen begrenzt.
