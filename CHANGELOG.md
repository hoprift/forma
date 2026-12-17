# Changelog

## 2026-12-17 · World Workshop und Kern Play

- Cala Sol liegt als `sh-hafen@2` vor. Die Aufnahme aus Riptide `0c434d5` bleibt Revision 1. Revision 2 enthält Stationen, Beleuchtung und die Zuordnung der Markt-Collider. 24 Instanzen aus sieben gepinnten Assets, 156 Collider und sechs dynamische Gruppen. Der gemessene Export umfasst 25 Draw Calls und 169 376 Dreiecke. Rohe Meshes behalten den Entwurfsstatus.
- [World Workshop](docs/STUDIO-TOOLS.md) ergänzt Gebäude- und Modulwerkzeuge, verschachtelte Vorlagen, Spline-Pfade, Scatter, Beleuchtung, Materialübernahme und Überschneidungsprüfung. Die optionalen Weltfelder `recipes` und `paths` halten Vorlagen und Kurven fest. Kit-Möbel berücksichtigen Elterntransformationen auch in Geometrie, Validierung und Kollision.
- Kern Play nutzt das lokal installierte SDK 0.11.0 für Geh- und Fahrtests im Editor.
- Neue Agentenbefehle `world_context`, `world_macro`, `world_feedback`, `asset_match`, `studio_library` und `agent_memory`.

## 1.3.0 · 2026-12-16 · World Export Performance & Optimization

Abwärtskompatibel: Alle neuen Schemafelder sind optional und ohne Standardwert, alle Ops behalten ihre Antworten. Welten ohne dynamische Elemente, Instanzgruppen oder Texturen exportieren byte-identisch (Momiji `sh-momiji@4` und Frostwerk `sh-frostwerk@5`: `game_validate reexport` gleich bis auf die Runtime). Keine Asset- oder Weltrevision wurde verändert.

- **Automatisches Batching** (`src/worlds/batch.ts`): Der Export bündelt statische Blöcke je Ebene, Material und Deckenflag und teilt große Bündel räumlich (k-d, `chunkTriangles` 16 384, `chunkSize` 32 m) für Frustum Culling. Gleiche Meshes werden ab 8 Kopien zu `InstancedMesh` (Instanzfarben, Spiegelung getrennt), die übrigen je Material und Schatten zusammengeführt. Dynamische Elemente (`dynamic: true` oder Ziel eines `block`/`mesh`-Markers) bleiben eigene Knoten. IDs stehen in den glTF-`extras`. Das Studio bearbeitet weiter einzelne Elemente. `settings.export {batching: auto|off, instanceMin, chunkTriangles}` und `world_export {batching}` steuern das Verhalten. Runtime: `world.mesh(id)` → `{mesh, index?, matrix, batch?}`.
- **`world_performance`** (`src/worlds/performance.ts`): Draw Calls, Dreiecke, Materialien, Instanzen, Texturen und GPU-Speicher, getrennt als `estimate` (aus dem Dokument) und `measured` (mit `measure: true` aus dem exportierten GLB). Dazu Budget, größte Verursacher und konkrete Vorschläge mit Codes. Die Antwort ist kompakt (Hafen: etwa 800 Zeichen); `detail: true` liefert Einsparungen und den Batching-Plan.
- **Prozedurale Texturen:** Der Recorder rastert 2D-Canvas in Software (`tools/capture/canvas2d.mjs`, Pfade, Verläufe, Transformationen, Kantenglättung, PNG) und speichert jede verwendete Canvas-Map mit SHA-256. Der Import passt eine Weltprojektion (`tile`, `offset`, `wrap`) an die UVs des Grundkörpers an und legt die PNG content-adressiert als Textur-Asset ab (`<library>/textures`, `FORMA_TEXTURES`). Materialien haben das optionale Feld `texture {id, tile, offset, wrap, anisotropy}`; der Export erzeugt Welt-UVs und bettet die PNG in `world.glb` ein, das Spiel braucht kein Canvas. Neue Ops `texture_list`, `texture_import` und `texture_rename`. Das Studio zeigt Texturen über `/api/forma-textures/<id>.png`.
- **Import-Treue aus dem Benchmark:**
  - Materialien haben die optionalen Felder `unlit`, `side` (front/back/double), `fog` und `depthWrite`. Der Export schreibt `KHR_materials_unlit`, kehrt Rückseiten-Geometrie um und überträgt Nebel und Tiefe als Extras, die die Runtime anwendet.
  - Primitive mit Farbverlauf werden Meshes mit Vertexfarben (`PRIMITIVE_COLORS`). Die Hafen-Himmelskuppel bleibt damit sichtbar.
  - Ebenen werden hinter ihrer Fläche aufgedickt, nicht mehr mittig. Ein Reimport verschiebt importierte Ebenen-Blöcke deshalb um 1 cm.
  - Die Schatten-Flags von Blöcken (`shadow`) gelten jetzt auch im Export und im Viewport. Vorher bekamen alle Blöcke Schatten.
- **Laufzeitobjekte:** Capture-Schritte mit `returns: "dynamic"` oder `"reference"` erfassen ihre zurückgegebenen Szenenobjekte (Capture-Feld `returned`). Der Import legt je Objekt einen Marker vom neuen Typ `object` mit Quelle, Pfad und skalaren Daten an; bei `dynamic` werden Gruppe, Block oder Mesh `dynamic: true`. Gruppen haben das optionale Feld `dynamic`; der Export hängt ihren Inhalt an einen Knoten `group:<id>`, die Runtime liefert ihn mit `world.group(id)`. Im Studio: Schalter „Dynamic“. Hafen: 6 Zielscheiben als bewegliche Gruppen (25 Draw Calls einschließlich Scheiben).
- **Hafen-Benchmark** (Dry Run, keine Migration): 2 368 → 20 Draw Calls für die statische Welt einschließlich Props, `world.glb` 16,1 → 10,4 MB, Laden 232 → 113 ms. Batching off und auto sind visuell gleich (höchstens 0,05 % geänderte Pixel). Gegen das Original weichen 0–3,6 % der Pixel ab (vor den Import-Korrekturen 3–28 %), siehe [docs/PERFORMANCE.md](docs/PERFORMANCE.md#hafen-benchmark-130).
- 16 neue Tests (`tests/batch.test.ts`, `tests/performance.test.ts`, `tests/textures.test.ts`, `tests/render-state.test.ts`, `tests/runtime-objects.test.ts`).

## 1.2.0 · 2026-12-16 · Game Bridge, Live Sync und Frostwerk

Abwärtskompatibel: Welten, Assets, Szenen und alle bisherigen Ops bleiben gültig. Keine Asset- oder Weltrevision wurde verändert; neu sind das Asset `sh-frost-sky` und die Welt `sh-frostwerk`.

- **Game Bridge** ([docs/GAME-BRIDGE.md](docs/GAME-BRIDGE.md), `src/game/`): Projektregister `projects.json` mit `${VAR:-standard}`-Pfaden, Status je Map (neueste, gepinnte, exportierte Revision, veraltete und fehlende Assets, Paketzustand), Abhängigkeiten mit Rückwärtssuche, Diff auf Element- und Dateiebene, inkrementeller Sync (nur geänderte Dateien, Prüfung im temporären Ordner, Sicherung, atomarer Tausch, Pin mit Konfliktprüfung, Sperre), Rollback, Validierung mit Re-Export.
- **Ops** `game_register`, `game_list`, `game_status`, `game_dependencies`, `game_diff`, `game_sync`, `game_validate`, `game_preview`, `game_rollback`, `game_watch`; kompakte Antworten ohne Manifeste oder Meshdaten. `npm run benchmark:game` misst ihre Tokens.
- **Live Sync** (nur Entwicklung): `npm run live` bzw. der Studio-Dev-Server bedienen `/api/forma-live/` (Server-Sent Events, Live-Pakete in `output/live/`, nur lokal). Pins bleiben unverändert.
- **Studio:** World → Games mit allen Aktionen der Bridge. Farbfelder im World-Inspector bleiben in ihrem Feld (vorher lag die unsichtbare native Farbauswahl über dem ganzen Fenster und fing Klicks ab).
- **Import:** Der Recorder erkennt Primitive, deren Vertices nach dem Erzeugen verändert wurden (`PRIMITIVE_EDITED`), und übernimmt sie als Roh-Mesh statt als glatten Block; aufeinanderfolgende solche Teile einer zusammengeführten Geometrie werden ein Mesh mit Vertexfarben. Die Draw-Call-Schätzung zählt Blöcke je Material.
- **Export:** Blöcke eines Materials mit verschiedenen Farben teilen sich ein Mesh mit Vertexfarben (Frostwerk: 7 → 2 Meshes in `world.glb`); einfarbige Buckets bleiben byte-gleich. `props.glb` enthält keine Weltrevision mehr, damit unveränderte Props beim Sync übersprungen werden (Momiji wurde dafür auf derselben Revision neu synchronisiert, Re-Export byte-identisch).
- **Riptide:** Frostwerk aus Forma (`sh-frostwerk@5`), Abnahme in 9 Ansichten mit höchstens 0,22 % geänderter Pixel, 104/104 Collider exakt, Bodenhöhen gleich. Momiji unverändert auf `sh-momiji@4`.

## 1.1.0 · 2026-12-16 · Verbindliche Pipeline und Three.js Map Importer

Abwärtskompatibel: Bestehende Welten mit `yaw` und skalarer `scale`, Szenen, Assets und alle bisherigen Ops bleiben gültig. Keine Asset-Revision wurde verändert.

- **Vollständige Transformationen** in `forma.world` (`src/worlds/transform.ts`): Rotation XYZ und Quaternionen, Skalierung je Achse und Spiegelung, Pivot, Gruppen-Hierarchie (`groups`, `parent`), Scher-Erkennung. Gleiche Mathematik in Kit-Compiler, Collidern, Viewport, Gizmo (neu: Skalieren, `S`), Inspector, GLB-Export und Runtime.
- **Neue Inhalte:** `meshes` (editierbare Meshes, Entwurf), `lights` (eigene Lichter), Blöcke `cone`/`sphere` mit Farbe und Taper, Marker `emitter`, Umgebung mit `background`, `fogColor`, `fogMode`, `presetLights`, `exposure`, Importprotokoll `imports`.
- **Importer** ([docs/IMPORT.md](docs/IMPORT.md)): `npm run capture` nimmt eine Three.js-Map in einem isolierten Node-Prozess (Permission-Modell) auf; Asset-Erkennung über Forma-ID, Manifeste, dokumentierte Zuordnungen, GLB-Hash, Geometrie-Fingerprint und Kandidaten; editierbare Konvertierung; Bericht; intelligenter Reimport mit Schutz von Forma-Änderungen und Konfliktbericht.
- **Ops** `world_import_preview`, `world_import`, `world_import_report`, `world_import_mapping`, `world_reimport`, `world_compare`, `world_dependencies`, `world_verify_export`; `world_export` mit `out`, `reproducible` (byte-identische Pakete), `runtime` (liefert `forma-world.js` und `forma-terrain.js` auch bei Welten ohne Gelände mit) und `target` (`{project, map}` im Manifest).
- **Paketversion 2:** `manifest.json` mit Quelle (`world@revision`, Hash), SHA-256 je Datei, Abhängigkeiten, Collider- und LOD-Angaben; `props.glb` mit Spiegelung, Schatten-Flags und Prop-IDs; `lights.json` mit eigenen Lichtern. Runtime: `loadWorld(..., {verify:true})`, `world.prop(id)`, `world.lights`, Hintergrund und Nebel.
- **Studio:** Import-Panel im World-Workspace (Import World, Preview, Report, Asset Mapping, Unresolved Assets, History, Reimport, Compare Original), Transform Inspector, Outliner für Gruppen, Meshes und Lichter; die Werkzeugleiste bricht auf schmalen Fenstern um.
- `npm run capture -- --ref <git-ref>` nimmt einen gesicherten Stand aus Git auf (auch unter Windows mit GNU tar).
- **Erste Migration:** Riptide Momiji als Welt `sh-momiji` (Revision 4 im Spiel), Pixel-, Collider- und Bewegungsabnahme im Shooter (`MOMIJI.md`, `docs/FORMA-WORKFLOW.md` dort).
- 9 neue Tests in `tests/import.test.ts` (Transformationen, Schema, Export, Recorder-Isolation, Konvertierung, Reimport, Ops, Gizmo-Bearbeitung).

## 1.0.0 · Terrain und Landschaften

- World erhält Gelände, Schichten, Pinsel, Texturprojektion, Splines, Wasser, Biome, Bibliotheks-Props, Kameras, Minimap und einen Rundgang.
- 19 Terrain-Operationen, zwei lokale Geometry Nodes, versionierte Rasterkacheln, Three.js-Runtime und die Demo Mediterranean Valley. Flache Welten bleiben kompatibel.
- [Bedienung, Export und Grenzen](docs/TERRAIN.md) · [Messungen](docs/PERFORMANCE.md)

## 0.9.0 · 2026-12-15 · Welten für spielbare Maps

Abwärtskompatibel: Assets, Szenen, Generatoren und alle bestehenden Ops sind unverändert. Keine Asset-Revision wurde verändert, das Racing Game wurde nicht angefasst.

- **Format `forma.world`** (`src/worlds/schema.ts`): 1 Einheit = 1 m, Raster, Spieler-Referenz, Budget, Gebäude mit Stockwerken und Dächern, Räume mit Öffnungen und Aussparungen, modulare Bauteile, Blockout, Möbel und Bibliotheks-Props, Marker, Collider. Unveränderliche Revisionen unter `worlds/` (`FORMA_WORLDS`).
- **Kit-Compiler** (`kit.ts`): Wände je Wandlinie zusammengeführt und an Öffnungen geschnitten, Tür- und Fensterrahmen, Glas, Böden und Decken mit Treppenlöchern, Sattel-, Pult- und Flachdächer, Treppen, Geländer, 38 Kit-Möbel, Raumlichter und Collider (Boxen, Zylinder, konvexe Rampen, Trigger).
- **Sockets** (`sockets.ts`): Module docken an Kanten und Ecken von Modulen und Räumen an, sonst an das Raster.
- **Generatoren** (`generate.ts`): Räume mit Anbau, Türen und Fenstern; Gebäude nach Typ mit Flur, Treppen und Raumaufteilung; Verbindungen per Tür, Korridor oder Weg; Möblierung nach Raumfunktion; Vorlagen Arena, Haus, Wohnung, Büro, Straße, Dorf, Dungeon. Deterministisch über Seeds.
- **Analyse** (`analyze.ts`): Navigationsgraph und Erreichbarkeit, kompakte Übersicht, Ausschnitte, Validierung (Maßstab, Kollisionen, Erreichbarkeit, schwebende Teile, Budget).
- **Workspace World** (`Alt+7`): Outliner, Werkzeuge für Block, Raum, Gebäude, Modul, Prop, Marker, Collider und Spielerfigur, Raster-Snapping, Gizmo, Kollisionsansicht, Stockwerk-Schnitt, Inspector, Live-Validierung, Undo, Speichern, ZIP-Export.
- **Ops** `world_create`, `world_list`, `world_get`, `world_save`, `world_edit`, `world_generate`, `world_room`, `world_building`, `world_connect`, `world_furnish`, `world_region`, `world_outline`, `world_validate`, `world_preview`, `world_export`. Schreibende Ops antworten kompakt; `world_outline` braucht etwa 5 bis 7 % der Dokumentgröße.
- **Export** `forma.world.pack`: `world.glb` mit Stockwerk- und Material-`extras`, `props.glb`, Collider, Marker, Lichter, Navigationsgraph, Vorschau, Manifest.
- 10 neue Tests in `tests/worlds.test.ts`. Dokumentation in [docs/WORLDS.md](docs/WORLDS.md).

## 0.8.0 · 2026-12-15 · Prozedurale Generatoren und Geometry Nodes

Abwärtskompatibel: Rezeptformat und bestehende Ops sind unverändert. Generatoren erzeugen normale Rezepte. Keine Asset-Revision wurde verändert.

- **Node-Graphen** (`forma.graph`, `src/nodes/`): Parameter (Zahl, Ganzzahl, Schalter, Auswahl, Farbe), Ausdrücke mit sicherem Parser, Seeds, Regeln (`set`/`if`, `clamp`) mit Protokoll, Subgraphen, statische Prüfung mit Meldungen je Node und Eingang.
- **48 Node-Typen**: Grundkörper, Geometrie (Reihe, Radial, Spiegeln, Umfärben …), Punkte und Instanzen, Komponenten, dazu Generator-Nodes für Gebäude (Baukörper, Fenster, Balkone, Geschäfte, Dächer), Fahrzeuge (Karosserien, Räder, Innenraum, Anbauteile), Vegetation (Bäume, Büsche, Blumen, Gras, Felsen), Infrastruktur (Gehwege, Leitplanken, Zäune, Brücken, Stromleitungen) und Details (Rahmen, Befestigungen, Fugen, Verkleidungen, Fasen).
- **13 eingebaute Generatoren** mit Regeln, die Varianten konstruktiv stimmig und unter 48 Teilen halten.
- **Node-Editor** (Workspace Generators, `Alt+6`) mit Live-Vorschau in Studio-Licht, Parametern, Regeln, Inspector, Varianten, Übergabe an den Modell-Workspace und Speichern als Asset-Entwurf.
- **Versionierung und Teilen**: `library/generators/<name>.<version>.json` (unveränderlich, `expectedVersion`), geteilte Ordner über `FORMA_GENERATOR_PATH`, Import und Export als Datei.
- **Ops** `graph_nodes`, `graph_list`, `graph_get`, `graph_edit`, `graph_run`, `graph_save` für MCP, CLI und Browser-API. Dokumentation in [docs/GENERATORS.md](docs/GENERATORS.md).
- Layout: Die Hauptfläche behält ihre Spalte, auch wenn die linke Seitenleiste fehlt.

## 0.7.0 · 2026-12-15 · Modellierung auf Blender-Niveau

Abwärtskompatibel: Bestehende Rezepte bauen unverändert. Teile ohne Modifier und ohne neue Felder laufen nicht durch den neuen Kernel. Neu im Schema sind nur optionale Felder und die Bauteiltypen `mesh`, `curve`, `sweep` und `loft`. Keine Asset-Revision wurde verändert, das Racing Game wurde nicht angefasst.

### Geometrie-Kernel (`src/geometry/`)

- **Polygon-Mesh** (`mesh.ts`): serialisierbare Vertex- und Polygonlisten, Triangulierung, Weld, T-Kreuzungen und Bereinigung.
  - Bearbeitung: Extrude (Region und einzeln), Inset, Loop Cut, Bridge (zwei Flächen oder zwei Kantenschleifen), Merge (Mitte, erster, letzter, Abstand), Dissolve von Flächen, Kanten und Vertices.
  - Proportional Editing mit sechs Abfallkurven.
- **Booleans** (`csg.ts`): Union, Difference und Intersection über BSP. Danach folgt eine Reparatur: Weld, T-Kreuzungen, Zusammenfassen koplanarer Flächen, Bereinigung.
- **Flächenoperationen** (`surface.ts`): Catmull-Clark-Subdivision (auch einfach), QEM-Decimate, Solidify mit gleichmäßiger Wandstärke und Rand, Mirror, Array, Smooth.
- **Bevel** (`bevel.ts`): einzelne Kanten oder nach Winkel. Pro Kante ist eine eigene Breite möglich, dazu Segmente und ein Profil von konkav über rund bis konvex.
- **Kurven** (`curves.ts`): Bézier mit automatischen oder eigenen Handles, Splines, Sweep mit rotationsminimierenden Frames, Twist und Taper, Rohre, Lathe mit Teilwinkel, Loft über beliebige Querschnitte.

### Rezept

- **Modifier-Stack je Bauteil** (`modifiers`, bis 16): Subdivision, Decimate, Solidify, Bevel, Boolean, Mirror, Array, Smooth, Weld, Triangulate. Jeder Eintrag lässt sich deaktivieren, umsortieren und nachträglich ändern. Ein fehlerhafter Modifier wird gemeldet und übersprungen.
- Boolean-Ziele werden verbraucht, also nicht gerendert, außer bei `keep: true`.
- **Constraints** (`constraints`, bis 8): copyLocation, copyRotation, copySize, attach (Seite, Abstand, Versatz), limitLocation, between. Sie werden in Abhängigkeitsreihenfolge aufgelöst, Zyklen werden erkannt.
- **Hierarchien**: Gruppen haben eigene `at`, `yaw`, `pitch`, `roll` und `scale` und lassen sich verschachteln. Kinder liegen in lokalen Koordinaten und erben die Transformationen. Gizmo-Verschiebung und -Drehung rechnen in den Gruppenraum um.
- Der Workload-Schätzer berücksichtigt Kernelkosten wie Subdivision-Stufen, Booleans und Bevels.

### Studio

- **Edit-Modus** (Tab) mit Vertex-, Edge- und Face-Auswahl (1/2/3), Klick- und Rechteckauswahl mit Verdeckungstest, Gizmo für Verschieben, Drehen und Skalieren, Proportional Editing mit Radius und Abfallkurve.
- Kürzel: E, I, Strg+R, Strg+B, F, M, X, Strg+X, A, Alt+A, Strg+I, L, O, G/R/S.
- Das Werkzeugfeld lässt sich einklappen.
- Inspector-Abschnitte „Shape", „Modifier stack" (Karten mit an/aus, Reihenfolge, Apply, Entfernen, Flächenzahl und Laufzeit), „Constraints" und „Parent group".
- „Convert to mesh" wandelt jedes Teil in ein editierbares Mesh um.
- **Technische Ansichten**: orthografische Vorder-, Seiten- und Draufsicht sowie Quad-View (Strg+Alt+Q). Auswahl und Gizmo funktionieren in jedem Viewport, F rahmt alle vier Ansichten. Die Ortho-Ansichten werden ohne Nebel gerendert.

### Agenten

- Neue Op **`assets_model`** (CLI, MCP, Browser): Schrittfolge aus `addMesh`, `convert`, `mesh` (alle Edit-Operationen mit Auswahl), Modifier-Ops, `constraints` und `group` auf einem Asset oder Rezept. Sie speichert nie. Gespeichert wird wie bisher über `model` oder `assets_revise`.

## 0.6.0 · 2026-12-15 · Token-Effizienz und KI-Workflow

Abwärtskompatibel: Alle bisherigen Ops, Modi, IDs und Revisionen bleiben gültig. Neu im Rezeptschema ist nur das optionale Bauteilfeld `radialCenter`. Keine Asset-Revision wurde verändert, das Racing Game wurde nicht angefasst. Details in docs/MCP.md, Abschnitt „Modellieren mit wenig Kontext".

### Modellieren

- **Forma Script** (`src/agents/script.ts`): parametrische Kurzsprache, die zu einem normalen Rezept kompiliert. Sie kennt Primitive, Generatoren, Komponenten, `$`-Parameter, Rechenausdrücke und Fehler mit Zeilenangabe. Winkel werden in Grad angegeben.
- **Komponenten** (`src/agents/components.ts`):
  - Eingebaut: `wheel`, `planks`, `legs`, `post`, `bolts`, `window`, `roof`, `handle`, `railing`, `tube`.
  - Eigene Komponenten werden versioniert und unveränderlich unter `library/components/` gespeichert; Op `components`.
- **Semantische Bearbeitung** (`src/agents/semantic.ts`):
  - Selektoren über Gruppen, Mehrzahl, deutsche Namen, IDs, Muster und Typen.
  - Befehle `scale`, `move`, `turn`, `color`, `set`, `remove`, `replace … with`, `align … ground|on|axis`, `mirror`, `array`, `dup`.
- Neues Bauteilfeld `radialCenter`: radiale Arrays um einen versetzten Mittelpunkt, etwa Speichen um eine Nabe.

### Agenten-Workflow

- **Sessions** (`src/agents/session.ts`): Entwurf, Basisrevision, Auswahl, Referenzen, Verlauf und 20 Undo-Schritte liegen serverseitig und überstehen einen Neustart. Op `session`.
- **`model`**: Laden, Script, Prüfen, Rendern, Speichern mit erwarteter Basisrevision und Export in einem Aufruf. Konflikte, `dryRun` und `asNew` werden unterstützt.
- **Delta-Antworten**: Die Antwort nennt nur Dreiecke mit Differenz, geänderte Teile und neue, geänderte oder behobene Probleme.
- **Token-Budget**: `max` an jeder Ultra-Op und `FORMA_MCP_MAX_TOKENS`. Gekürzte Antworten bekommen ein Handle, den Rest liefert `more`. `help` bündelt mehrere Ops und schickt bekannte Dokumentation nicht erneut.
- **`context`**: wählt zu einer Aufgabe, auch auf Deutsch, Komponenten, ähnliche Assets, Palette, Budget und die Qualitätsreferenzen aus AGENTS.md.
- **Visuelle Differenzprüfung**: `assets_visual_diff` und `render: "diff"` liefern geänderte Pixel je Ansicht und ein PNG mit vorher, nachher und Änderung.
- **Cache** (`src/core/cache.ts`): Snapshots, Prüfungen, Bounding Boxes, Diffs und Exporte werden nach Rezept-Hash zwischengespeichert. Der Renderer bleibt warm (`FORMA_RENDER_KEEPALIVE`, im MCP-Server 120 s).

### Benchmarks

`npm run benchmark:workflow` misst ein komplexes Einzelmodell, eine Überarbeitung, ein Asset-Pack mit 6 Props und eine Szene mit 12 Instanzen, jeweils gegen den bisherigen Weg (o200k):

| Aufgabe | Bisher | Ultra | Ersparnis |
| --- | ---: | ---: | ---: |
| Komplexes Einzelmodell | 3.164 | 1.732 | −45,3 % |
| Überarbeitung | 3.515 | 751 | −78,6 % |
| Asset-Pack mit 6 Props | 5.601 | 3.518 | −37,2 % |
| Szene mit 12 Instanzen | 11.401 | 1.485 | −87,0 % |

Mit Zugangsdaten zählt der Benchmark zusätzlich Claude-Tokens (`messages.countTokens`) und rechnet US$; Modell über `--claude-model`. Die Bestandsmessung (20 Kisten) bleibt bei −74,3 %.

## 0.5.0 · 2026-12-15 · Agent Efficiency & Racing Integration

Abwärtskompatibel: Bestehende IDs, Revisionen, CLI-Befehle, MCP-Tools und Modi (`core`, `compact`, Standard) bleiben gültig. Keine Asset-Revision wurde verändert oder gelöscht, nichts wurde automatisch freigegeben. Das Racing Game wurde nur gelesen.

### Agenten-Effizienz

- `assets_outline`: kompakte Übersicht (Maße, Dreiecke, Farbslots, Gruppen, Bauteile als Läufe) mit Auswahl einzelner Teile und Felder; das Rezept nur mit `full: true`.
- `assets_family`: viele unabhängige Assets aus einer Basis mit gemeinsamem Delta, Varianten-Deltas und Achsen (Kreuzprodukt), Namensvorlage, Alias-Präfix, Tags, `baseRevision`, `dryRun`. Läuft über `assets_batch` (alles oder nichts).
- `assets_similar`: lokale, deterministische Ähnlichkeitssuche ohne externe Dienste.
- `assets_check`: Stapelprüfung über Audit, Bodenkontakt, Budget und alle drei LODs, Probleme gruppiert; Auswahl per IDs oder Tags.
- `assets_sheet`: beschrifteter Kontaktbogen vieler Assets mit Referenzzeilen und mehreren Ansichten.
- `assets_batch` und `runtime_export` nehmen `tags` bzw. `baseRevision`; Fehlermeldungen von `assets_batch` nennen den ersten Fehler direkt.
- `FORMA_MCP_TOOLS=ultra`: ein Tool `forma {op, a}`, Signaturen über `help`, verkleinerte Antworten. Tool-Liste 204 statt 2.097 Tokens.
- Benchmark mit 20 verwandten Props: kompakt 8.363 → ultra 2.110 Tokens (−74,8 %), 24 → 10 Aufrufe. Mit einzeln aufgezählten Varianten ohne Achsen −51,3 %.

### Racing-Integration

- Alias-Backfill `assets_alias_backfill`: Dry Run mit `planHash` und Bericht. Übernahme nur explizit und mit diesem Hash. Kollisionen werden deterministisch nummeriert, manuelle Aliase bleiben, es entstehen keine Revisionen. **Nicht** auf die Produktionsbibliothek angewandt.
- Mapping-Registry `library/racing/mappings.json`:
  - getrennt von den Rezepten, mit ETag
  - Ops: `racing_mappings`, `racing_mapping_save`, `racing_import`
  - Status `imported` bis `verified` und `legacy-removed`, Klassen `static`, `animated`, `interactive`, `collision`, Konfidenz
  - Low-confidence-Treffer können nie `verified` werden
  - Der Import der Racing-Notizen ergibt 677 Kandidaten. Er wurde **nicht** in der Produktionsbibliothek ausgeführt.
- Migrations-Dashboard im Library-Workspace: Filter nach Strecke, Quelle, Status und fehlenden Referenzen; Abdeckung je Strecke; Statuswechsel; Import mit Vorschau; JSON- und CSV-Export.
- `racing_readiness`: Bereitschaft je Strecke prüfen auf fehlende Referenzen, ungültige Revisionen, doppelte Aliase, fehlende Freigaben und fehlende GLBs. Bericht als Markdown oder JSON.

### Runtime

- `runtime_track_pack`: Pakete je Strecke, gemeinsame Assets einmal, Cluster-Abhängigkeiten aufgelöst, deterministische Manifeste (`forma.json` mit `tracks`, `track-<slug>.json`). `production: true` pinnt nur freigegebene Revisionen.
- Inkrementeller Export für `runtime_export` und Track-Packs:
  - Cache `.forma-cache.json` mit Eingabe-Hashes; unveränderte GLBs werden übersprungen
  - Bericht `added`, `changed`, `unchanged`, `obsolete`, `removed`
  - `prune` löscht nur Dateien, die frühere Exporte geschrieben haben
  - 582 Assets / 1.770 Dateien: Erstexport 3,9 s, zweiter Lauf 0,34 s
- `createForma`:
  - neu: `preload`, `preloadTrack`, `has`, `props`, `tracks`, `track`, `retry`, `failed`, `clear`, `release`
  - Fortschritt über `onProgress`, Fehler als `FormaError` (`UNKNOWN_NAME`, `UNKNOWN_TRACK`, `LOAD_FAILED`, `MANIFEST_FAILED`, `DISPOSED`), Wiederholungen mit Backoff
  - Mapping-Transformationen werden beim Spawnen angewandt
  - Geometrie, die erst nach `dispose()` eintrifft, wird freigegeben
  - `spawn`, `move`, `remove`, `update`, `stats`, Instancing und LOD bleiben unverändert

### Demo, Tests, Doku

- `demo/racing/`: eigenständige Integrationsdemo mit zwei Strecken, Fortschrittsbalken, Mehrfachinstanzen und Streckenwechsel. Prüfung `npm run test:racing-demo`.
- 13 neue Unit-Tests (`tests/agent05.test.ts`), alle auf temporären Bibliotheken; MCP-Katalogtest erweitert. `npm test` 79/79.
- Neue Doku:
  - docs/RACING-INTEGRATION.md: Schritte für das Spiel
  - docs/MIGRATION-READINESS.md: Stand der Migration
- Erweitert: docs/MCP.md, docs/RUNTIME.md, docs/DATA-FORMATS.md, README, TASKS.md.

## 0.4.0 · 2026-12-15 · Runtime & AI Efficiency

Abwärtskompatibel: Bestehende IDs, Revisionen, CLI-Befehle und MCP-Tools bleiben gültig. Bestehende Asset-Revisionen wurden nicht verändert, das Racing Game ebenfalls nicht.

### Aliase

- Eindeutige lesbare Namen (`sole-scooter`) zusätzlich zur UUID. Sie werden in den Metadaten gespeichert und erzeugen keine neue Revision.
- Gültig in Editor-Suche (auch `alias:`), CLI, MCP, allen Registry-Ops, Szenen- und Cluster-Referenzen und im Laufzeitpaket. Gespeicherte Dokumente behalten die UUID.
- Inspector → Metadata → Alias, mit Vorschlag aus dem Namen und Prüfung direkt am Feld.

### Runtime-API

- `forma-runtime.js`: `createForma(scene, manifest)`, `spawn`, `move`, `remove`, `update`, `dispose`, `stats`.
- Jede GLB wird einmal geladen. Pro Asset-Revision gibt es ein InstancedMesh je LOD, über `batchLevels` aus `runtime.js`; dort ist neu die Option `capacity` hinzugekommen.
- Op `runtime_export` schreibt ein eigenständiges Paket: `forma.json`, die GLBs je Detailstufe und die beiden Skripte.

### Prop-Cluster

- Revisionierte Gruppen aus Asset-Referenzen mit relativer Transformation (`library/clusters/`). Ops `cluster_save`, `cluster_get`, `cluster_list`.
- Scene-Workspace: mehrere Instanzen auswählen → „Save as cluster".
- `forma.spawn("cafe-corner", pos)` platziert den ganzen Cluster.

### Kompakter MCP-Modus

- `FORMA_MCP_TOOLS=compact` (oder `FORMA_MCP_COMPACT=1`) liefert minimale Antworten. `detail: true` gibt bei jedem Tool die volle Antwort.
- `assets_batch`: mehrere Assets anlegen und per Delta ändern (Farbslots, Bauteile nach ID), alles oder nichts.
- Messung an derselben Aufgabe: 7.376 → 2.756 Tokens, 10 → 5 Aufrufe.

### Demo und Tests

- `demo/runtime/`: Three.js-Szene mit 175 Props und drei Clustern, nur über die Runtime-API. Befehle `npm run demo`, `npm run demo:build` und `npm run test:demo`.
- 7 neue Unit-Tests (65 insgesamt).

## 0.3.0 · 2026-12-15 · Forma Studio Major Upgrade

Abwärtskompatibel: bestehende Rezepte, Revisionen, Asset-IDs, CLI-Befehle und die sechs MCP-Tools funktionieren unverändert. Alle neuen Rezeptfelder sind optional. Das Quellspiel (../racing, .racing/) wurde nicht verändert.

### Oberfläche

- Neue Shell mit fünf Workspaces (Library, Model, Variants, Quality, Scene), Tabs für mehrere offene Assets mit eigenem Undo-Verlauf, verstellbaren Seitenleisten, Zen-Modus, Statusleiste mit Kennzahlen und Budgetauslastung.
- Befehlspalette (Ctrl+K), Kürzelübersicht (Shift+?), Einstellungen (Ctrl+,). Kürzel in [docs/SHORTCUTS.md](docs/SHORTCUTS.md).
- Geprüft bei 1280×720, 1440×900, 1920×1080 und 2560×1440.

### Library

- Virtualisierte Raster- und Listenansicht, Filter (Status, Typ, Strecke, Tag, Kategorie), Feldsuche (`tag:`, `status:`, `track:`, `type:`, `tris:`, `id:`), Sortierung, Kachelgröße.
- Metadaten getrennt von Revisionen: Status, Tags, Beschreibung, Favoriten, Quelle, Strecke, Typ, Budget je Asset, Freigabe einer konkreten Revision.
- Collections, manuell oder regelbasiert, verschachtelt, Drag & Drop.
- Mehrfachauswahl mit Stapelaktionen: IDs kopieren, Tags, Collection, Export, Archivieren und Wiederherstellen.
- Versionsverlauf mit Rezeptvergleich, Wiederherstellen als neue Revision und Freigabe.
- Speichern mit Revisionskonflikt-Erkennung.
- Entwurfssicherung und Wiederherstellung nach Absturz, je Fenster getrennt.

### Model

- Gizmo für Verschieben, Drehen, Skalieren im lokalen oder globalen Raum, gemeinsamer oder individueller Pivot, ein Undo-Schritt je Zug.
- Auswahl im Viewport und Outliner, Rechteckauswahl, Kontextmenü.
- Outliner mit Gruppen, Sperren, Ausblenden, Isolieren, Umbenennen, Drag & Drop.
- Snapping auf Raster, Winkel, Skalierung, Ecken, Kanten, Oberflächen, Boden und Bounding-Box-Punkte.
- Werkzeuge: Duplizieren, Gruppieren, Ausrichten und Verteilen, Array, Spiegeln je Achse, Bevel-Segmente, Maßband, Material-Pipette, Explosionsansicht.
- Ansichtsmodi und Overlays (Wireframe, Raster, Bounding Boxes).
- Stabile Bauteil-IDs und Dreiecksbereiche je Teil, auch im zusammengeführten Mesh.

### Variants (neu)

- 4 bis 16 deterministische Varianten mit Stärke, Seed, Sperren und Presets. Ähnliche Varianten erzeugen, vergleichen, öffnen, speichern.

### Quality

- Audit mit 19 Prüfungen (exakt und heuristisch gekennzeichnet), läuft im Web Worker. Hervorhebung betroffener Teile.
- Zentrale Budgets je Asset-Klasse, aus den Referenzmodellen abgeleitet ([docs/QUALITY.md](docs/QUALITY.md)).
- LOD Inspector mit Abstand, automatischer Stufenwahl und Silhouettenvergleich.
- Vergleich von bis zu vier Ständen, nebeneinander, geteilt oder überlagert.
- Bericht als JSON und HTML.

### Scene (neu)

- Szenen-Editor mit Drag & Drop aus der Bibliothek, Gizmo, Snapping, Ebenen, Gruppen, Pfad- und Streuregeln, Ausschlusszonen, Kameras, Kamerafahrt, Umgebung.
- Asset-Referenzen auf neueste, feste oder freigegebene Revision.
- Validierung, Export als JSON, Szenen-GLB mit Instancing und ZIP-Laufzeitpaket.
- `runtime.js`: `batchLevels` mit optionalem Frustum-Culling, Bounding Sphere und Überblendung.

### Agenten

- 16 neue Operationen in CLI und MCP: `assets_list`, `assets_history`, `assets_diff`, `assets_compare`, `assets_audit`, `assets_revise`, `assets_approve`, `assets_collection`, `assets_variations`, `assets_batch_preview`, `assets_batch_export`, `scene_create`, `scene_edit`, `scene_validate`, `scene_preview`, `scene_export`.
- Eine gemeinsame Operations-Registry für Browser, CLI und MCP.
- Strukturierte Fehler mit stabilem Code, Exit-Code 2 bei Konflikt, `dryRun`, Paginierung, Feldauswahl, Kurz- und Detailmodus.
- `FORMA_MCP_TOOLS` begrenzt die Tool-Liste. `FORMA_LIBRARY`, `FORMA_SCENES` und `FORMA_OUTPUT` lenken die Ablage um.
- Benchmark misst alle Tools ([docs/MCP.md](docs/MCP.md)).

### Tests

- 58 Unit-Tests (vorher 23).
- `check.mjs` und `lab-check.mjs` starten jetzt einen eigenen Server mit Bibliothekskopie und ändern die echte Bibliothek nicht mehr.
- Neu: `npm run test:e2e` (17 Abläufe), `npm run test:visual` (vier Auflösungen), `npm run test:perf` (1.000 Assets).

### Geändert

- `main.tsx` ist nur noch der Einstieg. Der Editor liegt unter `src/editor/`, `src/library/`, `src/modeling/`, `src/quality/`, `src/variants/`, `src/scenes/`, gemeinsame Logik unter `src/core/` und `src/agents/`.
- Variants, Quality und Scene werden erst bei Bedarf geladen.
- Das Namensfeld im Speichern-Dialog ist jetzt mit „Save as name" beschriftet, damit es sich vom Feld „Asset name" im Inspector unterscheidet.
