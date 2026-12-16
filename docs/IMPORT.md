# Three.js Map Importer

Der Importer überführt eine im Spielcode zusammengesetzte Three.js-Map in eine editierbare `forma.world`. Danach ist Forma die einzige Quelle: Das Spiel lädt nur noch das exportierte `forma.world.pack`. Ein Rohimport ist ein **Entwurf**. Bibliotheksmodelle bleiben gepinnte Referenzen auf ihre bestehenden IDs und Revisionen; der Importer legt keine Duplikate an und gibt nichts automatisch frei.

```text
Spielcode ──npm run capture──▶ forma.capture (JSON) ──world_import──▶ forma.world r1 ──world_export──▶ forma.world.pack ──loadWorld──▶ Spiel
  (isolierter Kindprozess)        nur Daten                 Bericht, Mapping            reproduzierbar, Hashes
```

## 1. Aufnahme (Recorder)

```sh
npm run --silent capture -- --project ../shooter --map momiji [--ref forma-pre-momiji-migration] [--out output/capture-momiji.json]
```

- **Isoliert:** Der Recorder (`tools/capture/recorder.mjs`) läuft als eigener Node-Prozess mit dem Permission-Modell (`--permission`). Er darf nur das Spielprojekt (bzw. den per `--ref` entpackten Git-Stand), dessen `node_modules` (auch als Verknüpfung) und den Recorder selbst lesen. Dateien schreiben, Kindprozesse, Worker und native Addons sind gesperrt; die Umgebung enthält nur `PATH`. Vom Browser gibt es nur eine Attrappe für `document` und Canvas; GLTF-Dateien liest der gepatchte Loader direkt aus dem Asset-Ordner. Der Forma-Server (MCP, HTTP, Studio) führt **nie** Spielcode aus, er liest nur das JSON.
- **Nur gelistete Module:** Ausgeführt werden ausschließlich die Schritte aus `maps[].capture.steps` der `forma.config.json` des Spiels (`{module, export, args}`; Argumente `scene`, `solid`, `box`, `sound`, `map`, Literale). Pfade mit `..` werden abgelehnt.
- **`--ref`** liest einen alten Stand per `git archive` (z. B. vor einer Migration), ohne den Arbeitsbaum anzufassen.
- **Erfasst** werden Scene, Group, Mesh, InstancedMesh (je Instanz), Hierarchie und Weltmatrizen, BufferGeometry (Grundkörper-Parameter statt Rohdaten, wo nachbaubar), Materialien (PBR-Werte, Vertexfarben, Transparenz, Seiten, Laufzeit-Shader werden gemeldet), Namen, `userData`, Schatten-Flags, Lichter (Typ, Farbe, Ziel, Schatten-Kamera), Nebel, Hintergrund, `solid`/`box`-Collider mit Aufrufstelle (Datei:Zeile) und GLTF-Ladevorgänge (Datei, SHA-256, Geometrie-Fingerprint).
- **Vor dem Batching:** `BufferGeometry.applyMatrix4`, `setAttribute`, `toNonIndexed` und `mergeGeometries` werden mitprotokolliert. Zusammengeführte Meshes werden in ihre Grundkörper zurückzerlegt (Abgleich der Positionspuffer), mit Stückfarbe. Jeder erkannte Grundkörper wird aus Typ, Parametern und Matrix nachgebaut und mit den tatsächlichen Vertices verglichen. Wurden sie nach dem Erzeugen verändert (`setXYZ`, Rauschen, Biegen, wie bei den Frostwerk-Bergen), meldet der Recorder `PRIMITIVE_EDITED` und übernimmt den Bereich als Rohdaten statt als glatten Grundkörper.
- **Dynamik:** Gibt ein Schritt eine Update-Funktion zurück (z. B. fallende Blätter), ruft der Recorder sie zu `samples` (Sekunden) auf und markiert alles, was sich bewegt, als dynamisch. Dynamische Objekte werden nicht als statische Geometrie importiert, sondern im Bericht gelistet.

Format: `forma.capture` (zod-Schema in `src/import/capture.ts`). Canvas-Elemente rastert der Recorder in Software (`tools/capture/canvas2d.mjs`); Canvas-Maps der Materialien landen als PNG mit SHA-256 in `textures`. Statistik und Warnungen (`CANVAS_UNSUPPORTED`, `CANVAS_UNUSED`, `DYNAMIC_RESULT`, `REFERENCE_RESULT`, `MERGE_PARTIAL`, `PRIMITIVE_EDITED` …) stehen im Dokument.

## 2. Asset-Erkennung

Reihenfolge je geladener GLB-Datei (`src/import/match.ts`):

1. **Forma-ID/Revision** in `userData` oder GLB-`extras`
2. **Manifeste** (`manifest.json` früherer Exporte im Spiel)
3. **Dokumentierte Zuordnung** aus `assetSources` der `forma.config.json` (`MOMIJI.md`, `FROSTWERK.md` Tabellen `| name | uuid@rev |`, `props/sources.json`)
4. **GLB-Hash** gegen exportierte Revisionen (`<uuid>-v<rev>/lod0.glb`)
5. **Geometrie-Fingerprint**: reihenfolgeunabhängige SHA-256 über die Dreiecke, Ecken auf mm gerundet, gegen den LOD0-Build jeder Revision (Cache `output/.cache/fingerprints.json`)
6. **Kontrollierte Ähnlichkeit** (Maße, Dreieckszahl): liefert nur **Kandidaten**, ordnet nie selbst zu

Ein dokumentierter Treffer wird per Fingerprint bestätigt (`verified`); passt eine andere Revision derselben ID, wird die Revision korrigiert und gemeldet. Unsichere Treffer sind `ambiguous` bzw. `unresolved` und blockieren `world_import`, bis sie per `world_import_mapping` (oder im Studio) entschieden sind: `id@rev`, Alias, `skip` oder `auto`. Entscheidungen werden je Quelle in `worlds/imports/mappings/<projekt>_<map>.json` gespeichert.

## 3. Konvertierung

| Quelle | Ergebnis in `forma.world` |
| --- | --- |
| GLB-Instanz eines erkannten Assets | `props[]` mit `ref {asset, mode:"pinned", revision}`, exakte Transformation, `collider:"none"` (Collider kommen aus der Quelle) |
| Box, Ebene (2 cm hinter der Fläche), Zylinder, Kegel (Taper, Umkehrung), Kugel | `blocks[]` mit Farbe, Material-Slot, voller Rotation |
| andere Grundkörper (Torus, Polyeder, Lathe, Extrude …) und Rohgeometrie | `meshes[]` (editierbares Mesh, `draft: true`, Art wie `rock`, `extrusion`) |
| zusammengeführtes Mesh | eine `groups[]`-Gruppe mit den zurückgewonnenen Blöcken plus Rest-Mesh; aufeinanderfolgende veränderte Grundkörper (`PRIMITIVE_EDITED`) werden ein Roh-Mesh mit Vertexfarben |
| Three.js-Gruppen mit Transformation | `groups[]` (Hierarchie, Pivot, Skalierung je Achse) |
| `solid(...)`/`box(...)` | `colliders[]` (Name = Aufrufstelle) |
| Lichter, Nebel, Hintergrund, Schatten | `lights[]`, `environment {background, fogColor, fogMode, fog.density, presetLights:false, shadows}` |
| Canvas-Textur auf einem Grundkörper | Textur-Asset (content-adressiert, dedupliziert) und Material-Slot `imp_N_tex` mit angepasster Weltprojektion; Bericht `textures`, `TEXTURE_APPROX` bei gedrehten Maps oder mehreren Flächen |
| Laufzeit-Shader, Bilddatei-Texturen, dynamische Objekte | Bericht (`runtimeMaterials`, `dynamic`, Warnungen `TEXTURE`) |

Nichts wird zu einem einzigen Mesh verschmolzen; erst der Export bündelt Blöcke eines Materials (verschiedene Farben als Vertexfarben) zu einem Mesh je Ebene. Wiederholungen, Wände, Böden, Stufen und Dächer werden im Bericht klassifiziert (`classified`, `repeated`). IDs sind stabil (`<kurzname>-<hash6>` aus Quelle und Objektpfad); jedes Element trägt `import {source, key, hash}`.

## 4. Transformationen

`forma.world` speichert jetzt vollständige Transformationen, abwärtskompatibel (`src/worlds/transform.ts`):

- Position, `yaw` (Radiant) **oder** `rotation` [x,y,z] (Euler XYZ) **oder** `quaternion` [x,y,z,w]; Vorrang quaternion > rotation > yaw/pitch/roll.
- `scale` als Zahl (wie bisher) **oder** [x,y,z], auch negativ (Spiegelung). Gespiegelte Props werden mit umgekehrter Dreiecksreihenfolge exportiert, Normalen bleiben korrekt.
- `pivot` (lokaler Drehpunkt) und `parent` (Gruppe). Matrix: Parent · T · R · S · T(−pivot). Zyklen werden abgelehnt.
- **Scherung** (nicht-uniform skalierte Eltern mit gedrehten Kindern) wird erkannt (`SHEAR`-Warnung). Solche Props werden im Export als eigener Knoten gebacken, weil glTF-Instancing nur TRS kann.

Dieselbe Mathematik nutzen Viewport, Inspector, Gizmo (Verschieben, Drehen um +y, Skalieren lokal; `src/worlds/transform-edit.ts`), Collider-Compiler, GLB-Export, Runtime und alle Ops. Alte Dokumente mit `yaw`/skalarer `scale` bleiben unverändert gültig und werden beim Bearbeiten nicht umgeschrieben.

## 5. Reimport

`world_reimport` vergleicht den aktuellen Stand mit einer neuen Aufnahme derselben Quelle über die Import-Schlüssel und die beim Import gespeicherten Feld-Hashes:

| Fall | Ergebnis |
| --- | --- |
| unverändert | bleibt (gleicher Capture-Hash → keine neue Revision) |
| nur in der Quelle geändert | übernommen, ID bleibt |
| nur in Forma geändert | geschützt (`protected`) |
| auf beiden Seiten geändert | **Konflikt**, Forma-Stand bleibt; `policy:"source"` übernimmt ausdrücklich die Quelle |
| in der Quelle gelöscht | entfernt, außer Forma hat das Element geändert |
| in Forma gelöscht | bleibt gelöscht |
| neu in der Quelle | hinzugefügt |
| verschoben (gleiche Art, < 2 m) | als Änderung desselben Elements erkannt |

Jeder Reimport schreibt eine neue unveränderliche Revision und einen Bericht (`worlds/imports/<welt>/<importId>.json`); `dryRun` zeigt nur die Zusammenfassung.

## 6. Ops (MCP, CLI, Browser)

Alle Ops stehen im Ultra-Modus über `forma {op, a}` bereit und antworten kompakt.

| Op | Zweck |
| --- | --- |
| `world_import_preview {capture, mapping?}` | Dry Run: Zählungen, Zuordnung, Ungelöstes, Dynamik, Vorher/Nachher (Dreiecke, Draw Calls) |
| `world_import {capture, id, name?, mapping?, dryRun?}` | neue Welt r1 plus Bericht; lehnt bestehende IDs und ungelöste Assets ab |
| `world_import_report {id, importId?, section?}` | Bericht in Abschnitten (`summary`, `assets`, `unresolved`, `dynamic`, `deviations`, `warnings`, `repeated`, `materials`, `lights`, `history`), seitenweise |
| `world_import_mapping {capture, set?, only?}` | Zuordnung anzeigen und entscheiden (`id@rev`, Alias, `skip`, `auto`) |
| `world_reimport {id, capture, expectedRevision?, policy?, dryRun?}` | intelligenter Reimport (s. o.) |
| `world_compare {id, revision?, otherRevision? \| capture?}` | Revisionen vergleichen oder gegen die Quelle messen (max. Abweichung Position/Rotation/Skalierung, fehlende/zusätzliche Objekte, Collider, Lichter) |
| `world_dependencies {id, revision?}` | verwendete Assets mit Revision, Instanzen, Freigabe, Entwurfs-Meshes, fehlende Referenzen |
| `world_verify_export {dir}` | Paket gegen `manifest.json` prüfen: Hashes aller Dateien, Quelle `world@revision` (nur MCP/CLI) |

`world_export` hat dafür `out` (Zielordner; leer oder ein bestehendes Paket, veraltete Dateien werden entfernt), `reproducible` (ohne Zeitstempel und Vorschau: gleiche Revision → byte-identische Dateien), `runtime` (legt `forma-world.js` und `forma-terrain.js` ins Paket, auch bei Welten ohne Gelände; das Spiel importiert die Runtime aus seinem Paket) und `target` (`{project, map}`, landet in `manifest.target` und wird von `forma:validate` geprüft).

```jsonl
{"op":"world_import_preview","a":{"capture":"output/capture-momiji.json"},"max":600}
{"op":"world_import_mapping","a":{"capture":"output/capture-momiji.json","only":"open"}}
{"op":"world_import","a":{"capture":"output/capture-momiji.json","id":"sh-momiji","name":"Momiji"}}
{"op":"world_export","a":{"id":"sh-momiji","revision":4,"out":"../shooter/public/worlds/momiji","reproducible":true,"runtime":true,"target":{"project":"riptide-shooter","map":"momiji"}}}
{"op":"world_verify_export","a":{"dir":"../shooter/public/worlds/momiji"}}
```

## 7. Studio (World → Import)

Der Knopf **Import** in der Werkzeugleiste des World-Workspace öffnet das Import-Panel:

- **Import World:** Capture-JSON laden (Quelle, Commit, Statistik).
- **Import Preview:** Dry Run mit Zählungen, Vorher/Nachher und Warnungen.
- **Asset Mapping / Unresolved Assets:** jede GLB-Datei mit Zuordnung, Weg und Bestätigung; Entscheidung per Auswahl (Bibliothek, `skip`, `auto`) oder Kandidat. Import ist erst möglich, wenn nichts offen ist.
- **Import als neue Welt:** ID und Name, öffnet danach r1.
- Für importierte Welten: **Import History**, **Import Report** (Abschnitte), **Reimport** (Konfliktregel, Dry Run, nur ohne ungespeicherte Änderungen), **Compare Original** (gegen die Aufnahme, gegen die Vorrevision, Abhängigkeiten).

Der Viewport zeigt editierbare Meshes, Gruppen, eigene Lichter, Hintergrund und Nebel der Welt. Der **Transform Inspector** bearbeitet Rotation XYZ (Quaternion wird angezeigt), Skalierung XYZ mit „Uniform“ und „Spiegeln X“, Parent (Weltlage bleibt erhalten), Pivot und zeigt Weltposition, Spiegelung und Scherung. Das Gizmo hat Verschieben (W), Drehen (E) und Skalieren (S).

## 8. Runtime

`loadWorld(scene, base, {verify:true})` aus `forma-world.js` prüft vor dem Laden alle Dateien gegen `manifest.hashes`, setzt Hintergrund und Nebel (`environment:false` lässt sie aus), erstellt die eigenen Lichter (`world.lights`), übernimmt Schatten-Flags je Instanz und bietet `world.prop(id) → {mesh, index, matrix}` für Laufzeiteffekte an einzelnen Props (z. B. ein Himmels-Shader). `dispose()` stellt Hintergrund und Nebel wieder her und entfernt Lichter, Geometrie und Materialien.

## Grenzen

- Canvas-Texturen werden auf Grundkörpern übernommen. Auf Roh- und Teil-Merge-Geometrie gibt es nur die Warnung `TEXTURE_RAW`. `fillText`, Muster, Clipping und Strichmuster rastert der Recorder nicht (`CANVAS_UNSUPPORTED`). Bilddatei-Texturen und Laufzeit-Shader bleiben Laufzeitcode und werden im Bericht genannt.
- Grundkörper mit Farbverlauf (z. B. Himmelskuppeln) werden Roh-Meshes mit Vertexfarben (`PRIMITIVE_COLORS`). Unbeleuchtete Materialien, Rückseiten, `fog: false` und `depthWrite: false` bleiben als Materialfelder erhalten ([WORLDS.md](WORLDS.md#texturen)).
- Laufzeitobjekte: Ein Schritt mit `returns: "dynamic"` oder `"reference"` meldet die Objekte, die er zurückgibt (`DYNAMIC_RESULT`, `REFERENCE_RESULT`, Suche bis Tiefe 3). Jedes wird ein Marker `kind: "object"` am Drehpunkt mit `data {source, path, …}` und den skalaren Nachbarwerten und `userData` (Hafen: `radius`, `baseX`, `travel`). Bei `dynamic` nennt `data.group`/`block`/`mesh` das Element, das dabei `dynamic: true` erhält und als eigener Knoten exportiert wird (`world.group(id)`). Bei `reference` (z. B. die Prop-Gruppe für Sichtprüfungen) steht nur `data.ref`, nichts wird dynamisch. Ohne gemeinsame Gruppe gibt es keinen Marker (`RETURNED_UNMAPPED`). Bewegung und Spiellogik bleiben im Spiel.
- `Points`, `Line`, `Sprite` und Skinned Meshes werden als „unsupported“ gemeldet und nicht importiert.
- Teilweise zusammengeführte Meshes (`MERGE_PARTIAL`) behalten den nicht zurückgewinnbaren Rest als Entwurfs-Mesh; viele Einzel-Meshes ergeben viele Draw Calls (Hafen: 2 353 Felsen). Abhilfe in Forma: ein Fels-Asset modellieren oder Entwürfe zu Bibliotheks-Assets überarbeiten.
- Der Recorder braucht Node ≥ 22.13 (stabiles Permission-Modell) und den Three.js-Build des Spiels.
