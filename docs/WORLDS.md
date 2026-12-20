# Welten · `forma.world`

Seit 0.9.0 baut Forma neben Props und Szenen auch begehbare Umgebungen: Räume, Gebäude mit mehreren Stockwerken, Blockouts, modulare Bauteile, Möbel, Collider und Gameplay-Marker. Dieselbe Welt lässt sich im Workspace **World** (`Alt+7`) von Hand bearbeiten und über MCP oder CLI mit wenigen, kompakten Ops erzeugen.

Die Geometrie der Welt wird aus dem Dokument abgeleitet (`src/worlds/kit.ts`). Sie wird nicht als Bibliotheks-Asset gespeichert. Bibliotheks-Props werden über ihre Asset-ID referenziert (`prop.ref`) und unterliegen weiter dem Qualitätsstandard aus AGENTS.md.

## Maßstab und Konventionen

- 1 Einheit = 1 Meter. Y zeigt nach oben, Norden ist −Z.
- Raster standardmäßig 0,5 m, Wandstärke 0,2 m, Deckenstärke 0,2 m (`settings.grid`, `settings.wall`, `settings.slab`).
- Spieler-Referenz (`settings.player`): Höhe 1,8 m, Radius 0,3 m, Stufe 0,3 m, Steigung 40°, Augenhöhe 1,65 m. Die Validierung misst Türen, Kopfhöhe, Stufen und Rampen daran.
- Räume sind achsparallele Rechtecke: `min [x,z]`, `size [x,z]`, Bodenhöhe `y`, Höhe `height`. Seiten heißen `n e s w`. Öffnungen (`door`, `window`, `arch`) sitzen auf einer Seite bei `at` Metern ab dem Seitenanfang.
- Drehungen (`yaw`) in Radiant um Y wie `Object3D.rotation.y`. Treppen und Rampen steigen zur lokalen −Z-Seite an.
- Positionen von Modulen, Blöcken und Props sind die Mitte der Unterseite.

## Inhalt eines Dokuments

| Feld | Inhalt |
| --- | --- |
| `buildings` | Grundriss, Stockwerke, Geschosshöhe, Fassade, Dach (`flat`, `gable`, `shed`, `none`), Eingang |
| `rooms` | Funktion (`living`, `kitchen`, `bedroom`, `bathroom`, `office`, `hall`, `corridor`, `stair`, `shop`, `classroom`, `cell` …), Materialien, Öffnungen, offene Seiten, Aussparungen (`voids`) für Treppenlöcher |
| `modules` | Modulares Bausystem: `wall`, `floor`, `ceiling`, `door`, `window`, `stairs`, `roof`, `column`, `railing`, `ramp`, `beam` |
| `blocks` | Blockout: `box`, `cylinder`, `cone`, `sphere`, `ramp`, `stairs`, `wedge`; optional Farbe, Taper, Segmente, volle Rotation |
| `props` | Entweder `kit` (38 eingebaute Möbel) oder `ref` (Bibliotheks-Asset, auch Alias oder `@approved`) |
| `markers` | `spawn`, `npc`, `checkpoint`, `interact`, `trigger`, `item`, `waypoint`, `emitter` (Quelle eines Laufzeiteffekts mit `data`) |
| `groups` | Hierarchie mit Transformation (Position, Rotation, Skalierung je Achse, Pivot, Parent) |
| `meshes` | Editierbare Meshes (Base64-Puffer, Art, `draft`), z. B. aus einem Import; Entwurf bis zur Prüfung |
| `lights` | Eigene Lichter (`directional`, `point`, `spot`, `hemisphere`, `ambient`) mit Schatten-Einstellungen |
| `imports` | Protokoll der Importe und Reimporte (Quelle, Capture-Hash, Revision, Zählungen) |
| `colliders` | Manuelle Collider (`box`, `sphere`, `capsule`), optional als Trigger |
| `connections` | Protokoll der Verbindungen aus `world_connect` |
| `settings`, `ground`, `environment`, `materials` | Raster, Spieler, Budget, Boden, Licht (wie Szenen; zusätzlich `background`, `fogColor`, `fogMode`, `presetLights`, `exposure`), Materialpalette |

**Transformationen (1.1.0):** Props, Blöcke, Meshes, Gruppen und Collider akzeptieren neben `yaw` und skalarer `scale` auch `rotation` [x,y,z], `quaternion`, `scale` [x,y,z] (negativ = gespiegelt), `pivot` und `parent`. Alte Dokumente bleiben gültig. Details und Regeln in [IMPORT.md](IMPORT.md#4-transformationen).

Das genaue Format steht in [DATA-FORMATS.md](DATA-FORMATS.md#welten--worldsidrevisionjson).

### Licht und Atmosphäre für KERN

Ein optionales `environment.style` speichert das Farbprofil einer Welt. Für einen tropischen Strand genügt dieser Eintrag in `world_edit.edits`.

```json
{"op":"set_environment","environment":{"style":{"preset":"tropical","wind":0.8,"shallowColor":"#63f5d6"}}}
```

Jedes Feld ist optional. `preset` wählt `neutral`, `tropical` oder `golden`. `sunColor`, `shadowColor`, `shallowColor` und `deepColor` verwenden `#RRGGBB`. Die Faktoren `sunIntensity`, `fillIntensity`, `haze`, `waveStrength`, `wind`, `exposure`, `saturation` und `contrast` liegen zwischen 0 und 2, `bloom` zwischen 0 und 1.

Ein neues `style` ersetzt das gesamte bisherige Profil. Mit `"style":null` löscht man es. Alle anderen Umgebungseinstellungen bleiben beim Bearbeiten des Profils erhalten. Der Export legt die Werte in `world.json` und `lights.json` ab. Auch mit `environment:false` liefert `loadWorld` die Daten als `pack.environment?.style`. Spiele mit eigener Beleuchtung lösen die Werte über `environmentProfile(pack.environment?.style, quality)` aus `@kern/runtime` für die jeweilige Grafikstufe auf. Bei älteren Welten ohne Profil können sie ihre bisherigen Einstellungen beibehalten.

## Workspace World

- **Welten**: Liste, neue Welt aus Vorlage (`empty`, `arena`, `house`, `apartment`, `office`, `street`, `village`, `dungeon`), Speichern als neue Revision (`Ctrl+S`), Entwurf im Browser.
- **Outliner**: Gebäude → Stockwerke → Räume, Blockout, Module, Props, Marker, Collider. Suche nach Name und ID.
- **Werkzeuge**: Auswahl/Verschieben (`W`), Drehen (`E`), Block (`B`), Raum (`R`), Gebäude, Modul, Prop, Marker, Collider, Spielerfigur. Neue Elemente rasten im Raster ein. Module docken an Sockets benachbarter Module und Räume an (`src/worlds/sockets.ts`).
- **Ansicht**: Snapping (`G`), Kollisionsansicht (`C`), Spieler-Referenz (`P`), Marker, Decken und Dächer, Auswahl einrahmen (`F`). Stockwerke lassen sich schneiden (alles darüber verschwindet) oder einzeln ausblenden.
- **Inspector**: alle Felder des gewählten Elements, Öffnungen eines Raums, Möblieren, Duplizieren (`Ctrl+D`), Löschen (`Entf`). Ohne Auswahl die Welteinstellungen.
- **Validierung** läuft live. Ein Klick auf eine Meldung wählt das betroffene Element.
- **Export** als ZIP-Paket (siehe unten). Undo/Redo mit `Ctrl+Z` / `Ctrl+Y`.

## Ops für Agenten

Alle Ops laufen über MCP, CLI (`npm run --silent studio -- <op> '<json>'`) und `POST /api/forma/<op>`. Schreibende Ops legen eine neue unveränderliche Revision an. `expectedRevision` ist optional; wenn angegeben, führt ein veralteter Stand zu `CONFLICT` (CLI-Exit 2). `dryRun: true` rechnet, ohne zu speichern.

Schreibende Ops antworten kompakt: `{id, revision, created, notes, check: {errors, warnings, first, tris}}`. Die ganze Welt kommt nur über `world_get` zurück.

| Op | Zweck |
| --- | --- |
| `world_create` | Neue Welt, optional aus Vorlage mit `params` (`seed`, `count`, `storeys`, `size`, `furnish`, `origin`) |
| `world_list` | Gespeicherte Welten mit Zählungen |
| `world_get` | Ganzes Dokument (Editor; Agenten nutzen besser `world_outline` und `world_region`) |
| `world_save` | Ganzes Dokument als neue Revision speichern (Editor) |
| `world_edit` | Stapel kleiner Änderungen (`add`, `update`, `remove`, `add_opening`, `set_settings` …), alles oder nichts; `snap: true` richtet Module an Sockets und Raster aus |
| `world_generate` | Vorlage in eine bestehende Welt setzen: `arena`, `house`, `apartment`, `office`, `street`, `village`, `dungeon` |
| `world_room` | Einen Raum anlegen: `min`, `center` oder `attach {to, side, align, door}`, Türen, Fenster (`auto`, `none`, Liste), optional möbliert |
| `world_building` | Gebäude mit Stockwerken, Raumaufteilung nach Typ (`house`, `apartment`, `office`, `tower`, `shop`, `warehouse`, `school`), Flur, Treppen mit Aussparungen und Geländern, Fenstern, Eingang und Dach |
| `world_connect` | Zwei Räume, Gebäude, Marker, Punkte (`"x,z"`) oder `outside` verbinden: Tür in gemeinsamer Wand, Korridor (gerade oder L-förmig) oder Weg im Freien |
| `world_furnish` | Räume nach Funktion möblieren; Türen, Treppen, Marker und ein Laufweg bleiben frei. `density` `sparse` / `normal` / `full` |
| `world_region` | Ausschnitt lesen (Rechteck, Stockwerke, Räume, Gebäude, IDs, gewählte Felder) oder Änderungen nur innerhalb des Ausschnitts anwenden |
| `world_outline` | Kompakte Übersicht: eine Zeile je Raum mit Funktion, Stockwerk, Lage, Größe, Verbindungen, Fenstern und Props, dazu Marker und unerreichbare Räume |
| `world_validate` | Kollisionen, Erreichbarkeit ab Spawn, Maßstab gegen die Spieler-Referenz, schwebende Teile, fehlende Assets und Budget |
| `world_preview` | Kontaktbogen-PNG nach `output/`: Iso-Ansichten, Draufsicht, Grundrisse je Stockwerk, Augenhöhe, Raumansicht, Kollisionsansicht |
| `world_export` | Spielpaket in einen Ordner, optional als ZIP; `out` (Zielordner im Spiel), `reproducible` (byte-identisch je Revision), `runtime` (Runtime-Dateien mitliefern, auch ohne Gelände), `target` (`{project, map}` ins Manifest) |
| `world_import_preview`, `world_import`, `world_import_report`, `world_import_mapping`, `world_reimport`, `world_compare`, `world_dependencies`, `world_verify_export` | Three.js-Map-Import, Reimport, Vergleich und Paketprüfung: [IMPORT.md](IMPORT.md) |

### Wenige Tokens für ganze Umgebungen

Ein ganzes möbliertes Haus entsteht mit einem Aufruf von rund 50 Zeichen:

```json
{"name":"Haus","template":"house","params":{"seed":3}}
```

Danach reicht die Übersicht statt des Dokuments. Gemessen mit Seed 3 (Zeichen JSON):

| Vorlage | Räume | Props | Dokument | `world_outline` | Anteil |
| --- | ---: | ---: | ---: | ---: | ---: |
| house | 8 | 36 | 10.479 | 741 | 7,1 % |
| apartment | 22 | 114 | 28.018 | 1.546 | 5,5 % |
| village | 48 | 220 | 61.665 | 3.035 | 4,9 % |
| street | 88 | 428 | 111.390 | 5.490 | 4,9 % |

Typischer Ablauf: `world_create` mit Vorlage → `world_outline` → gezielte Änderungen mit `world_room`, `world_connect`, `world_furnish` oder `world_region` → `world_validate` → `world_preview` zur Sichtprüfung → `world_export`.

### Validierung

Fehler (die Welt ist so nicht spielbar): `DUPLICATE_ID`, `ROOM_OVERLAP`, `OPENING_OUTSIDE`, `OPENING_HEIGHT`, `OPENING_OVERLAP`, `HEADROOM`, `DOOR_NARROW`, `DOOR_LOW`, `STEP_HIGH`, `STAIRS_STEEP`, `UNKNOWN_ROOM`, `MISSING_ASSET`, `BUDGET` (über dem Budget), `MARKER_BLOCKED` (bei Spawns) und `UNREACHABLE` (bei Räumen mit Markern).

Warnungen: `SCALE`, `STEP_SHORT`, `STAIRS_NARROW`, `RAMP_STEEP`, `OPEN_SIDE`, `PROP_IN_WALL`, `PROP_OUTSIDE_ROOM`, `PROP_OVERLAP`, `FLOATING`, `NO_SPAWN`, `NO_EXIT`, `STALE_CONNECTION`, `UNKNOWN_BUILDING`, `BUDGET` (ab 80 %), `MARKER_BLOCKED` und `UNREACHABLE` in den übrigen Fällen.

Die Erreichbarkeit nutzt einen Navigationsgraphen aus Türen, Durchgängen, offenen Seiten, Treppen und Rampen. Er ist kein NavMesh.

## Export · `forma.world.pack`

Für Rust/WASM bietet `world_export` mit `kern:true` ein [reproduzierbares Kern-Profil](KERN-COMPATIBILITY.md) mit zusätzlicher Paketprüfung, Navigation und Oberflächen.

`world_export` und der Export-Knopf im Workspace schreiben:

| Datei | Inhalt |
| --- | --- |
| `world.json` | Das Dokument |
| `world.glb` | Geometrie, je Stockwerk und Material zusammengeführt; Knoten-`extras` mit `level`, `material`, `cover` (Decke/Dach); Lichter und Marker als Knoten |
| `props.glb` | Bibliotheks-Props mit Instancing je Asset, Spiegelung und Schatten-Flags; `userData.ids` nennt die Prop-IDs je Instanz; gescherte Props als gebackene Knoten |
| `colliders.json` | Box-, Zylinder- und konvexe Collider (Treppen als Rampe), Trigger |
| `markers.json`, `lights.json` | Gameplay-Marker; Raumlichter und eigene Lichter (`authored`) |
| `nav.json` | Navigationsgraph (Räume, Übergänge) |
| `preview.png` | Vorschau (optional) |
| `manifest.json` | Format, Paketversion 2, Quelle (`world`, `revision`, `worldHash`), SHA-256 je Datei (`hashes`), Abhängigkeiten (Asset-ID, Revision, Instanzen, LOD-Dreiecke), Collider (manuell/automatisch), Zählungen, Budget |

Collider sind physik-neutral beschrieben und lassen sich direkt in Rapier oder eine andere Engine übernehmen.

### Automatisches Batching (1.3.0)

Der Export bündelt die Geometrie selbst, Agents und Spiele optimieren nicht von Hand:

- **Blöcke:** ein Mesh je Ebene, Material und Deckenflag (Farben als Vertexfarben). Bündel über 16 384 Dreiecke werden räumlich geteilt (Median-Split entlang der längeren Achse, höchstens 32 m, Tiefe 3), damit Frustum Culling greift. Knoten heißen `L<ebene>_<material>#<n>`; `extras.chunk` nennt den Teil.
- **Meshes:** gleiche Geometrie mit gleichem Material, Schatten und Spiegelung ab 8 Kopien (`instanceMin`) → `InstancedMesh` mit Instanzfarben (`batch:instanced:<material>:<n>`, `extras.meshes` = IDs je Instanz). Übrige Meshes je Material und Schatten zusammengeführt (`batch:merged:…`), Einzelstücke bleiben `mesh:<id>`. Texturierte Meshes werden zusammengeführt statt instanziert, weil die Weltprojektion je Kopie andere UVs ergibt.
- **Dynamisch:** `dynamic: true` an Block oder Mesh, oder Ziel eines Markers mit `data.block`/`data.mesh` → eigener Knoten (`extras.dynamic`), nie gebündelt.
- **Dynamische Gruppen:** `dynamic: true` an einer Gruppe oder Ziel eines Markers mit `data.group` → alle Blöcke und Meshes darunter hängen an einem Knoten `group:<id>` an der Weltlage der Gruppe (`extras {group, dynamic}`); das Spiel bewegt ihn mit `world.group(id)`. Der Marker-Typ `object` verankert solche Laufzeitobjekte (Import: [IMPORT.md](IMPORT.md#grenzen)); seine eigenen Elemente lösen kein `MARKER_BLOCKED` aus. Im Studio schaltet „Runtime → Dynamic“ das Feld an Blöcken, Meshes und Gruppen.
- **Steuerung:** `settings.export {batching: "auto"|"off", instanceMin, chunkTriangles}` im Dokument, `world_export {batching}` für Vergleiche. Das Manifest nennt `export.batching` nur, wenn das Batching etwas verändert hat.

Im Studio bleibt jedes Element einzeln auswählbar und editierbar. Das Batching entsteht erst beim Export. Im Spiel liefert `world.mesh(id)` das Mesh, bei Instanzen mit `index` und `matrix`.

### Leistung prüfen · `world_performance`

```
world_performance {id, measure?: true, detail?: true, batching?: "off", max?: 5}
→ {estimate:{drawCalls, world, props, triangles, materials, instances, textures, gpuMB}, measured?, budget:["21/400",…],
   top:[[kind, name, drawCalls, triangles, instances?]], suggestions:[[code, text]], more}
```

`estimate` wird aus dem Dokument berechnet, `measured` (nur mit `measure`) aus den exportierten GLB-Dateien. Vorschläge: `BATCHING_OFF`, `OVER_BUDGET_*`, `SIMILAR_MATERIALS`, `NEAR_INSTANCING`, `DRAFT_MESHES`, `UNBATCHED_MESHES`, `MANY_DYNAMIC`, `HEAVY_PROP`, `LARGE_NODE`, `TRANSPARENT`, `TEXTURE_MEMORY`.

### Texturen

Ein Material kann eine Textur tragen: `set_material {name, material:{color, …, texture:{id, tile:[u,v], offset:[u,v], wrap, anisotropy}}}`. `id` ist der SHA-256 eines Textur-Assets (`texture_list`, `texture_import`). Die Abbildung ist eine Weltprojektion: Flächen nach ±y verwenden (x, −z), Flächen nach ±x (∓z, y), Flächen nach ±z (±x, y), jeweils geteilt durch `tile` in Metern plus `offset`. Der Export schreibt UVs und bettet die PNG in `world.glb` ein. Fehlt eine Textur, wird untexturiert exportiert und `world_export` meldet es in `notes`.

Render-Zustand (optional, vor allem für importierte Himmelskuppeln und Kulissen):
- `unlit: true`: unbeleuchtet, als `KHR_materials_unlit` exportiert.
- `side: "back"|"double"`: Rückseiten werden mit umgekehrter Dreiecksreihenfolge exportiert.
- `fog: false` und `depthWrite: false`: als Material-Extras exportiert, `forma-world.js` setzt sie.

Blöcke mit `shadow {cast, receive}` erhalten im Export ein eigenes Mesh mit diesen Flags.

## Grenzen

- Räume sind achsparallele Rechtecke. Schräge Wände und runde Räume gehen nur über Module und Blöcke.
- Walk prüft Höhen und Steigungen. Physik-Engine, NavMesh, interaktive Objekte und Hot Reload bleiben offen.
- Die eingebauten Möbel sind einfache Kit-Geometrie für Blockout und Lesbarkeit. Für fertige Szenen werden sie durch Bibliotheks-Props ersetzt, die nach AGENTS.md gestaltet und freigegeben sind.
- Ohne Terrain verwendet die Welt eine Ebene. Für Landschaften, Walk, Streaming und Export siehe [Terrain](TERRAIN.md).
