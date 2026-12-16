# Datenformate

Alle Formate sind JSON und werden mit Zod geprüft. Neue Felder sind optional oder haben Standardwerte, damit ältere Dateien unverändert gültig bleiben. Schemas: `catalog.ts` (Rezept), `src/core/meta.ts` (Metadaten, Collections), `src/core/alias.ts` (Aliase), `src/library/clusters.ts` (Cluster), `src/runtime/export.ts` (Laufzeitpaket), `src/scenes/schema.ts` (Szenen), `src/variants/presets.ts` (Varianten-Presets), `src/quality/reportData.ts` (Qualitätsbericht).

## Asset-Revisionen · `library/<uuid>.<revision>.json`

```json
{"id":"97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed","revision":2,"asset":{"kind":"assembly","name":"Sole Scooter","parts":[]}}
```

- Unveränderlich. Jede Speicherung schreibt eine neue Datei mit dem Flag `wx`. Eine bestehende Revision wird nie überschrieben.
- `asset` ist das Rezept wie vor dem Upgrade. Neu und optional sind je Bauteil `id` (stabil; fehlt sie, wird beim Normalisieren `p<index>` vergeben), `name`, `hidden`, `locked`, `group`, `pivot`, `segments` (Bevel), `mirrorAxis`/`mirrorOffset`, `radialAxis`/`arc` sowie auf Rezeptebene `groups` (`{id, name, parent?, hidden?, locked?}`).
- `hidden` und Isolation wirken nur im Editor-Viewport. GLB, Audit und Vorschau enthalten immer alle Teile.
- Gespeicherte Komponenten werden als Momentaufnahme (`snapshot`) mit Quell-ID und Revision eingebettet.

## Metadaten · `library/meta/<uuid>.json`

Getrennt von den Revisionen, damit Tags oder Status keine neue Revision erzeugen. Fehlt die Datei, gelten die Standardwerte (Status Draft, keine Tags).

| Feld | Typ | Bedeutung |
| --- | --- | --- |
| `format`, `version` | `"forma.meta"`, `1` | Kennung |
| `etag` | Zahl | Steigt bei jedem Schreiben. Optimistische Sperre für `assets_meta`. |
| `tags` | string[] (≤ 32) | Freie Schlagwörter |
| `collections` | string[] | IDs manueller Collections |
| `status` | `Draft`, `In Review`, `Approved`, `Archived` | Arbeitsstand |
| `previousStatus` | Status | Wird beim Wiederherstellen aus dem Archiv zurückgesetzt |
| `approvedRevision`, `approvedAt`, `approvedBy` | | Freigegebene Revision. Spätere Revisionen ändern sie nicht. |
| `visualReview` | `{revision, verdict, note?, at}` | Manuelle Sichtprüfung, getrennt von messbarer Qualität |
| `budget` | `{triangles?, drawCalls?, materials?}` | Budget je Asset statt Klassenstandard |
| `alias` | string | Eindeutiger lesbarer Name, nutzbar statt der UUID. Teilt den Namensraum mit Cluster-IDs. |
| `source`, `track`, `assetType`, `style`, `description`, `favorite` | | Verwaltungsangaben. `track` und `assetType` werden sonst aus dem Namen abgeleitet. |
| `createdAt`, `updatedAt` | ISO-Zeit | |

## Collections · `library/meta/collections.json`

```json
{"format":"forma.collections","version":1,"etag":4,"collections":[{"id":"monte-sole","name":"Monte Sole","rule":{"track":"Monte Sole"}},{"id":"picks","name":"Picks","parent":"monte-sole"}]}
```

- Manuelle Collections enthalten die Assets, deren Metadaten die Collection-ID in `collections` führen.
- Automatische Collections haben eine `rule` mit `query`, `track`, `tag`, `assetType`, `status`. Alle angegebenen Bedingungen müssen gelten.
- `parent` verschachtelt Collections. Löschen einer Collection entfernt nur die Zuordnung, nie Assets.

## Cluster · `library/clusters/<id>.<revision>.json`

```json
{"format":"forma.cluster","version":1,"id":"cafe-corner","revision":1,"name":"Café corner","members":[{"ref":{"asset":"bench","mode":"latest"},"position":[0,0,2.2],"rotation":[0,0,0],"scale":[1,1,1]}],"savedAt":"…"}
```

- Unveränderlich wie Asset-Revisionen (`wx`). Jede Änderung ist eine neue Revision, `cluster_save` verlangt `expectedRevision`.
- `id` folgt den Alias-Regeln und darf kein Alias und keine Preset-ID sein.
- `members` (1–256) enthalten nur Referenzen (`ref` wie bei Szenen) und die Transformation relativ zum Cluster-Ursprung: Position in Metern, Rotation als Euler XYZ in Radiant, Skalierung. Aliase werden beim Speichern zu UUIDs.

## Laufzeitpaket · `forma.json`

```json
{
  "format": "forma.runtime", "version": 1, "createdAt": "…",
  "lod": { "near": 24, "far": 65, "cutoff": 210 },
  "assets": { "97b4…@2": { "name": "Sole Scooter", "id": "97b4…", "revision": 2, "alias": "sole-scooter", "lods": ["assets/97b4…-v2/lod0.glb", "…lod1.glb", "…lod2.glb"], "triangles": 1276, "size": [1.07, 1.74, 2.35] } },
  "clusters": { "cafe-corner": { "name": "Café corner", "revision": 1, "members": [{ "asset": "bench", "position": [0, 0, 2.2], "rotation": [0, 0, 0], "scale": [1, 1, 1] }] } },
  "names": { "sole-scooter": "97b4…@2", "97b4…": "97b4…@2", "bench": "bench" }
}
```

Schlüssel in `assets` sind `<uuid>@<revision>` für gespeicherte Assets und die Preset-ID für Presets. `names` ordnet jedem gültigen Spawn-Namen (Alias, UUID, `UUID@rev`, Preset-ID) einen Schlüssel zu. Cluster-Mitglieder verweisen direkt auf Schlüssel. API in [RUNTIME.md](RUNTIME.md).

Track-Packs (`runtime_track_pack`) ergänzen zwei Felder und lassen `createdAt` weg, damit gleiche Eingaben gleiche Dateien ergeben:

```json
{
  "tracks": {
    "Monte Sole": {
      "manifest": "track-monte-sole.json",
      "assets": ["97b4…@2", "86a0…@1"],
      "clusters": [],
      "props": { "sole-scooter": { "asset": "97b4…@2", "track": "Monte Sole", "classes": ["static"], "transform": { "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] } } }
    }
  },
  "props": { "…": "nur bei Packs mit genau einer Strecke: dieselben Einträge flach" }
}
```

Ein Prop zeigt entweder auf `asset` (Schlüssel in `assets`) oder auf `cluster`. `transform` fehlt bei der Identität. `track-<slug>.json` hat dasselbe Format mit nur einer Strecke.

## Export-Cache · `<paket>/.forma-cache.json`

```json
{"format":"forma.export-cache","version":1,"generator":"21cf945d0576ea0f","files":{"assets/97b4…-v2/lod0.glb":{"input":"5a2a…","sha":"cc3d…","bytes":122584}}}
```

`generator` ist ein Fingerabdruck der Geometrie- und Exportmodule (ändert er sich, wird alles neu erzeugt). `input` ist der Hash der Eingabe einer GLB (Rezept, LOD, Generator), `sha` und `bytes` beschreiben die geschriebene Datei. Nur hier aufgeführte Dateien darf `prune` löschen. Den Cache zu löschen ist harmlos: Der nächste Export erzeugt alles neu.

## Racing-Mappings · `library/racing/mappings.json`

Getrennt von den Rezepten. Eine Datei mit ETag, geschrieben atomar (temporäre Datei, dann umbenennen), sortiert nach Strecke und Schlüssel.

```json
{
  "format": "forma.racing-mappings", "version": 1, "etag": 4,
  "mappings": [{
    "id": "m-dc031e5445cf", "key": "coast-bypass-hotel-bay", "track": "Coast",
    "sourceFile": "junction.js", "sourceFunction": "169–175", "sourceLines": [169, 175],
    "asset": "43c05976-…", "alias": "coast-bypass-hotel-bay", "revision": 1,
    "transform": { "position": [0, 0, 0], "rotation": [0, 0, 0], "scale": [1, 1, 1] },
    "classes": ["static", "collision"], "status": "reviewed", "confidence": "medium",
    "origin": "Racing-07.md", "notes": "…", "updatedAt": "…"
  }]
}
```

| Feld | Bedeutung |
| --- | --- |
| `id` | `m-` + 12 Hex-Zeichen aus Schlüssel und Strecke, stabil |
| `key` | Prop-Schlüssel des Spiels (Alias-Format). Gleicher Schlüssel auf mehreren Strecken ist erlaubt, je Strecke einmal |
| `sourceFile`, `sourceFunction`, `sourceLines` | Fundstelle im Racing Game (nur gelesen) |
| `track` | Streckenname, fehlt bei unklarer Zuordnung |
| `asset` oder `cluster` | Ziel, nie beides. Aliase werden beim Speichern zur UUID |
| `alias` | Alias zum Zeitpunkt des Imports. Weicht er vom aktuellen ab, meldet die Prüfung `stale-alias` |
| `revision` | Gepinnte Revision (für `verified` Pflicht) |
| `classes` | `static`, `animated`, `interactive`, `collision` |
| `status` | `imported` → `reviewed` → `approved` → `integrated` → `verified`, oder `legacy-removed` |
| `confidence` | `high`, `medium`, `low` aus dem Import. `low` kann nie `verified` werden |

Regeln: `approved`, `integrated` und `verified` brauchen ein Ziel; `verified` braucht zusätzlich eine gepinnte Revision (bei Assets) und mindestens `medium`. Schreibende Aufrufe sind alles oder nichts und verlangen bei Bedarf `expectedEtag` (`CONFLICT` bei Abweichung).

## Szenen · `scenes/<id>.<revision>.json`

Gleiches Revisionsprinzip wie die Bibliothek. `revision` im Dokument ist die gespeicherte Revision, auf der es beruht (0 = neu).

| Feld | Inhalt |
| --- | --- |
| `format`, `version`, `id`, `name`, `revision` | Kennung (`"forma.scene"`) |
| `layers` | `{id, name, visible, locked}`; Standard ist eine Ebene `default` |
| `groups` | `{id, name, parent?, visible?, locked?}` |
| `instances` | `{id, ref, position, rotation, scale, layer, group?, hidden?, locked?}` (≤ 20.000) |
| `paths` | Catmull-Rom-Pfad mit `points`, `spacing`, `offset`, `bothSides`, `alignToTangent`, `jitter`, `seed`, gewichteten `assets` |
| `scatters` | Streuregel mit Pinselstempeln (`stamps` mit `center`, `radius`, `density`, `erase`), `minDistance`, Rotations- und Skalierungsbereich, `maxCount` |
| `rules` | Ausschlusszonen (Kreis oder Rechteck), globaler Mindestabstand, `collision`, `groundAlign` |
| `cameras`, `flythrough` | Gespeicherte Kameras und Kamerafahrt (IDs, Geschwindigkeit, Schleife) |
| `environment` | `preset` (day, sunset, night, studio), `shadows` (off, low, high), `fog` |
| `render` | `lodDistances` (Standard 24, 65, 210 m), `instancing` |

`ref` verweist auf ein Asset: `{asset, mode, revision?}`. `asset` ist eine Preset-ID oder Asset-UUID. `mode` ist `latest` (Standard), `pinned` (feste Revision, `revision` Pflicht) oder `approved` (freigegebene Revision). Pfade und Streuregeln bleiben Regeln und werden beim Laden deterministisch erzeugt. `scene_edit` mit `bake` wandelt sie in normale Instanzen um.

## Welten · `worlds/<id>.<revision>.json`

Gleiches Revisionsprinzip wie Szenen (`FORMA_WORLDS` lenkt den Ordner um). 1 Einheit = 1 m, Y oben, Norden −Z. Ausführlich in [WORLDS.md](WORLDS.md).

| Feld | Inhalt |
| --- | --- |
| `format`, `version`, `id`, `name`, `revision` | Kennung (`"forma.world"`) |
| `settings` | `grid` (0,5), `wall` (0,2), `slab` (0,2), `player {height, radius, step, slope, eye}`, `budget {triangles, drawCalls, colliders}`, `roomLights` |
| `buildings` | `{id, name, type, min, size, y, storeys, storeyHeight, facade, roof {type, material, pitch, overhang, ridge}, entrance}` |
| `rooms` | `{id, name, fn, building?, level, min, size, y, height, floor, wall, ceilingMaterial, floorSlab, ceiling, open[], openings[], voids[]}`; Öffnung `{id, side, kind, at, width, height, sill}` |
| `modules` | `{id, kind, position, yaw, size [w,h,d], material, level, building?, openings, steps?, roofType?, collider}` |
| `blocks` | `{id, name?, shape, position, yaw, size, material, color?, taper?, segments?, steps?, level, collider, shadow?, import?}` + Transformation |
| `props` | `{id, name?, kit \| ref, position, yaw, size?, scale, material?, room?, level, collider, shadow?, tags?, import?}` + Transformation; genau eines von `kit` und `ref` |
| `groups` | `{id, name?, position, yaw, scale, import?}` + Transformation |
| `meshes` | `{id, name?, kind, position, yaw, scale, material, color?, data {positions, normals?, colors?, index?}, draft, level?, collider: none\|box}` + Transformation; Puffer Base64 (Float32 xyz, Uint8 rgb, Uint32) |
| `lights` | `{id, name?, kind, color, groundColor?, intensity, position, target?, distance?, decay?, angle?, penumbra?, castShadow, shadow? {mapSize, bias, normalBias, camera}, import?}` |
| `imports` | `{id, at, kind: import\|reimport, source, captureHash, revision, counts, warnings, note?}` |
| `markers` | `{id, kind, name?, position, yaw, size?, room?, tags?, data?}` |
| `colliders` | `{id, name?, shape, position (Mitte), size, yaw, rotation?, quaternion?, parent?, for?, trigger, import?}` |
| `connections` | `{id, a, b, kind, via[]}` |
| `ground`, `environment`, `materials` | Bodenfläche und -material, Licht wie Szenen, eigene Materialien zusätzlich zur Standardpalette |

**Transformation** (optional, abwärtskompatibel): `rotation` [x,y,z] (Euler XYZ, Radiant) oder `quaternion` [x,y,z,w] statt `yaw`; `scale` als Zahl oder [x,y,z] (negativ = gespiegelt); `pivot` [x,y,z]; `parent` (ID einer Gruppe). `import {source, key, hash, name?}` verknüpft ein Element mit seiner Quelle (Reimport).

Ein Spielpaket (`forma.world.pack`) enthält `world.json`, `world.glb`, `props.glb`, `colliders.json`, `markers.json`, `lights.json`, `nav.json`, optional `preview.png` und `manifest.json`.

## Varianten-Presets

Eigene Presets liegen im Browser unter `localStorage["forma.variantPresets"]`: Name, Paletten (je drei Hexfarben), Materialien, Oberflächen, Stile, Größen- und Proportionstendenz, Standardstärke. Ergebnisse sind immer normale Rezepte.

## Qualitätsbericht · JSON-Export

```json
{"format":"forma.quality-report","version":1,"assetId":"…","revision":2,"name":"Sole Scooter","checkedAt":"…","assetType":"Vehicles","dimensions":[1.07,1.74,2.35],"lods":[],"budget":{},"usage":[],"summary":{},"findings":[],"roundTrip":{},"manualReview":null,"approvedRevision":null,"unsavedEdits":false}
```

Der HTML-Bericht enthält dieselben Daten und optional Vorschaubilder. `findings[].heuristic` kennzeichnet heuristische Befunde.

## Browserspeicher

| Schlüssel | Inhalt |
| --- | --- |
| `forma.settings` | Workspace, Panelbreiten und -zustand, Ansichtsmodus, Overlays, Snapping, Raum, Pivot, Bibliotheksansicht, zuletzt geöffnete Assets |
| `forma.draft.<session>` | Ungespeicherte Tabs dieses Fensters inkl. Basisrevision |
| `forma.alive.<session>` | Heartbeat. Entwürfe ohne Heartbeat seit 15 s werden zur Wiederherstellung angeboten. |
| `forma.sceneDraft` | Ungespeicherte Szene |
| `forma.variantPresets` | Eigene Varianten-Presets |

Entwürfe erzeugen nie eine Bibliotheksrevision. Hat die Bibliothek inzwischen eine neuere Revision, weist der Wiederherstellungsdialog darauf hin, und das Speichern endet im normalen Revisionskonflikt.

## Terrain in forma.world

Das optionale Feld `terrain` enthält Größe in Metern, Ursprung, Zellgröße, Schichten, Materialpalette, Wege, Wasser, Streuregeln, Regionen und Kameras. Die Revision verweist über Hashes auf komprimierte Rasterkacheln mit 64 × 64 Einträgen und optionale PNG-Texturen in `worlds/blobs/`. Diese Dateien gehören zum Backup. Das Spielpaket beschreibt Raster und Binärdaten separat in `terrain/manifest.json`. Siehe [Terrain](TERRAIN.md).

## Importe · `worlds/imports/`

| Datei | Inhalt |
| --- | --- |
| `<welt>/<importId>.json` | Importbericht (unveränderlich, `wx`): Quelle, Commit, Capture-Hash, Zählungen, Zuordnung je GLB, Ungelöstes, Dynamik, Laufzeit-Materialien, Klassifizierung, Wiederholungen, Abweichungen, Warnungen, Leistung vorher/nachher, Import-Schlüssel aller Elemente |
| `mappings/<projekt>_<map>.json` | `{format: "forma.import.mapping", source, overrides {glb: "id@rev" \| alias \| "skip"}}` |

Das Aufnahmeformat `forma.capture` (Ausgabe von `npm run capture`) ist in `src/import/capture.ts` als zod-Schema definiert. Ablauf und Regeln: [IMPORT.md](IMPORT.md).

