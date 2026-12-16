# Runtime-API für Three.js

Ein Spiel lädt Forma-Props über ein Laufzeitpaket und vier Funktionen. Das Paket ist eigenständig: Es braucht nur `three` und spricht weder mit dem Editor noch mit dessen API.

## 1. Namen vergeben

Aliase sind eindeutige, lesbare Namen zusätzlich zur UUID. Sie stehen in den Metadaten (`library/meta/<uuid>.json`), deshalb erzeugt das Setzen oder Ändern keine neue Revision.

- **Editor**: Model-Workspace → Inspector → Metadata → **Alias**. „Use" übernimmt den Vorschlag aus dem Namen. Fehler (Format, Preset-Name, vergeben) erscheinen direkt am Feld.
- **CLI / MCP**:

```powershell
npm run --silent studio -- assets_meta '{"ids":["97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed"],"patch":{"alias":"sole-scooter"}}'
```

Regeln: Kleinbuchstaben, Ziffern und einzelne Bindestriche, beginnend mit einem Buchstaben, 2–48 Zeichen. Nicht erlaubt sind UUID-Form, Preset-IDs (`bench`, `lamp` …), `approved`, `latest` und andere reservierte Wörter. Aliase und Cluster-IDs teilen sich einen Namensraum. `"alias": null` löscht den Alias.

Überall, wo eine Asset-ID erwartet wird, funktionieren danach `sole-scooter`, `sole-scooter@2` und `sole-scooter@approved`: in den ursprünglichen CLI-Befehlen, in allen Registry-Ops, in MCP, in der Editor-Suche (Freitext oder `alias:sole`) und im Laufzeitpaket. Szenen und Cluster speichern beim Schreiben die UUID. Ein später umbenannter Alias bricht sie deshalb nicht.

## 2. Cluster speichern

Ein Cluster ist eine wiederverwendbare Gruppe vorhandener Props mit relativer Position, Rotation (Radiant) und Skalierung. Er speichert nur Asset-Referenzen, keine Geometrie. Cluster sind revisioniert (`library/clusters/<id>.<rev>.json`, nie überschrieben).

- **Editor**: Scene-Workspace → mehrere Instanzen auswählen → Inspector → **Prop cluster** → Name → „Save as cluster". Positionen werden relativ zur Mitte der Auswahl am Boden gespeichert. Ein vorhandener Name bekommt eine neue Revision.
- **CLI / MCP**:

```powershell
npm run --silent studio -- cluster_save '@cafe-corner.json'
```

```json
{
  "id": "cafe-corner",
  "name": "Café corner",
  "expectedRevision": 0,
  "members": [
    { "ref": { "asset": "umbrella" } },
    { "ref": { "asset": "bench" }, "position": [0, 0, 2.2] },
    { "ref": { "asset": "rio-fruit-crate" }, "position": [2.2, 0, 0.6], "rotation": [0, 0.4, 0] },
    { "ref": { "asset": "sole-scooter", "mode": "pinned", "revision": 2 }, "position": [-2.6, 0, 1.2], "scale": [0.9, 0.9, 0.9] }
  ]
}
```

`mode` ist `latest` (Standard), `pinned` mit `revision` oder `approved`. `expectedRevision` ist 0 für neue Cluster, sonst die aktuelle Revision; sonst antwortet die Op mit `CONFLICT`. `cluster_get` und `cluster_list` lesen.

## 3. Paket exportieren

```powershell
npm run --silent studio -- runtime_export '{"assets":["sole-scooter","bench","lamp","palm"],"clusters":["cafe-corner"],"dir":"props"}'
```

Ergebnis unter `output/props/`:

| Datei | Inhalt |
| --- | --- |
| `forma.json` | Manifest: Assets mit Dateien, Dreiecken und Größe, Cluster, Namenstabelle, LOD-Abstände |
| `assets/<uuid>-v<rev>/lod0..2.glb` | Eine GLB je Asset-Revision und Detailstufe, auch wenn mehrere Namen oder Cluster darauf zeigen |
| `forma-runtime.js` | Hilfs-API |
| `runtime.js` | `batchLevels` (LOD, Instancing, Frustum-Culling), wird von der Hilfs-API genutzt |

Optionen: `lods` (z. B. `[0, 1]`), `lod: {near, far, cutoff}` (Standard 24, 65, 210 m), `tags` (alle neuesten Assets mit diesen Tags), `prune`, `dryRun`. Cluster ziehen ihre Mitglieder automatisch mit.

### Inkrementeller Export

Jeder Export führt im Zielordner einen Cache `.forma-cache.json`: je Datei einen Hash der Eingabe (Rezept der Revision, LOD, Generator-Fingerabdruck), die Prüfsumme und die Größe der geschriebenen Datei. Ein erneuter Export erzeugt eine GLB nur, wenn sich die Eingabe geändert hat, die Datei fehlt oder ihre Größe nicht mehr stimmt. Der Fingerabdruck umfasst die Geometrie- und GLB-Module sowie die Versionen von `three` und `meshoptimizer`. Ein Update des Generators erzeugt deshalb alles neu.

Die Antwort enthält `changes: {added, changed, unchanged, obsolete, removed}` (mit `detail: true` die Dateilisten):

- `obsolete`: Dateien, die ein früherer Export geschrieben hat und die jetzt nicht mehr gebraucht werden, etwa die GLBs einer alten Revision. Sie werden nur gemeldet.
- `prune: true` löscht sie. Gelöscht werden ausschließlich Dateien aus dem Cache; fremde Dateien im Ordner (eigene GLBs, Notizen des Spiels) bleiben immer erhalten.

## 3b. Track-Packs für das Racing Game

Ein Track-Pack enthält genau die Assets, die eine oder mehrere Strecken laut Mapping-Registry brauchen ([RACING-INTEGRATION.md](RACING-INTEGRATION.md)). Gemeinsame Assets werden einmal geschrieben.

```powershell
npm run --silent studio -- runtime_track_pack '{"tracks":["Monte Sole","Coast"],"dir":"tracks"}'
```

```powershell
npm run --silent studio -- runtime_track_pack '{"tracks":["Monte Sole","Coast"],"dir":"tracks","production":true,"prune":true}'
```

| Datei | Inhalt |
| --- | --- |
| `forma.json` | Alle Assets und Cluster des Packs, `tracks` mit Prop-Schlüsseln je Strecke |
| `track-<slug>.json` | Eigenständiges Manifest nur für eine Strecke (gleiches Format, gleiche GLB-Pfade) |
| `assets/…`, `forma-runtime.js`, `runtime.js`, `.forma-cache.json` | wie bei `runtime_export` |

- Prop-Schlüssel sind die Spielschlüssel der Registry (`sole-scooter`, `coast-cabana`). Die Mapping-Transformation (Position, Rotation, Skalierung) steht im Manifest und wird beim Spawnen nach der Spieltransformation angewandt.
- Cluster-Mappings ziehen ihre Mitglieder mit.
- Mappings mit Status `legacy-removed` und Mappings ohne Ziel werden übersprungen und als `skipped` gemeldet.
- **Ohne** `production` wird die gepinnte Revision des Mappings verwendet, sonst die neueste.
- **Mit** `production: true` werden ausschließlich freigegebene Revisionen gepinnt (`uuid@approved`). Fehlt eine Freigabe, bricht der Export mit `INVALID` und einer Liste der betroffenen Assets ab. Es wird nichts automatisch freigegeben.
- Die Manifeste sind deterministisch: sortierte Schlüssel, kein Zeitstempel. Gleiche Eingabe ergibt byteweise gleiche Dateien.
- Optionen: `statuses` (nur Mappings mit diesen Status), `lods`, `prune`, `dryRun`, `detail`.

## 4. Im Spiel verwenden

Den Paketordner in die öffentlichen Dateien des Spiels kopieren. Der Bundler muss `three` auflösen können (Vite, Webpack oder eine Importmap).

```js
import { createForma } from "./props/forma-runtime.js"

const forma = await createForma(scene, "./props/forma.json")

const bench = forma.spawn("bench", [4, 0, 2], { rotation: Math.PI / 2 })
const scooter = forma.spawn("sole-scooter", [6, 0, 2], { rotation: [0, 1.2, 0], scale: 0.9 })
const corner = forma.spawn("cafe-corner", [20, 0, -10])   // Cluster: gleicher Aufruf

renderer.setAnimationLoop(() => {
    forma.update(camera)                                   // LOD, Entfernung, Frustum
    renderer.render(scene, camera)
})

forma.move(scooter, [7, 0, 3], { rotation: 0.4 })
forma.remove(bench)
forma.remove(corner)                                       // entfernt alle Mitglieder
forma.dispose()                                            // beim Entladen des Levels
```

| Funktion | Beschreibung |
| --- | --- |
| `createForma(scene, manifest, options?)` | Lädt das Manifest (URL oder Objekt) und hängt `forma.root` an die Szene. Optionen: `baseUrl` (Pflicht, wenn das Manifest als Objekt übergeben wird), `lod {near, far, cutoff}`, `frustum` (Standard `true`), `fade` (Meter vor dem Ausblenden), `load(url)` als eigener Loader, der ein `THREE.Mesh` liefert, `track` (aktive Strecke), `retries` (Standard 2), `retryDelay` (Standard 250 ms, verdoppelt sich je Versuch), `onProgress({loaded, failed, total, url})`, `onError(error)` |
| `forma.spawn(name, position, options?)` | Platziert ein Asset oder einen Cluster. `name`: Alias, Preset-ID, UUID, `UUID@rev` oder Cluster-ID. `options.rotation`: Gierwinkel als Zahl oder Euler `[x, y, z]` in Radiant. `options.scale`: Zahl oder `[x, y, z]`. Gibt ein Handle zurück, sofort und ohne `await` |
| `forma.remove(handle)` | Entfernt eine Instanz oder einen ganzen Cluster. Mehrfaches Entfernen ist harmlos |
| `forma.move(handle, position, options?)` | Neue Transformation, bei Clustern samt Mitgliedern |
| `forma.update(camera)` | Einmal pro Frame vor dem Rendern |
| `forma.dispose()` | Gibt Geometrien, Materialien und Instanzpuffer frei und entfernt `forma.root` |
| `forma.ready` | Promise: alles bisher Platzierte ist geladen. Einzelne Handles haben `handle.ready` |
| `forma.stats()` | `{assets, files, loaded, failed, instances, visible, drawCalls}` |
| `forma.names()` | Alle gültigen Namen: Prop-Schlüssel der aktiven Strecke, Aliase, Preset-IDs, Cluster-IDs |
| `forma.has(name, track?)` | `true`, wenn `spawn(name)` den Namen findet |
| `forma.preload(names, {track, onProgress}?)` | Lädt Assets vorab. Unbekannte Namen werfen sofort `UNKNOWN_NAME`; endgültig fehlgeschlagene Dateien lassen das Promise mit `LOAD_FAILED` scheitern (`error.failed` listet die Assets) |
| `forma.preloadTrack(track, {onProgress}?)` | Lädt alle Assets einer Strecke und macht sie zur aktiven Strecke für Prop-Schlüssel. Unbekannte Strecke: `UNKNOWN_TRACK` |
| `forma.track`, `forma.tracks()`, `forma.props(track?)` | Aktive Strecke, alle Strecken des Packs, Prop-Schlüssel einer Strecke mit `classes` |
| `forma.retry()` | Lädt fehlgeschlagene Dateien erneut |
| `forma.failed()` | `[{key, name, error}]` der Assets, deren Dateien endgültig fehlgeschlagen sind |
| `forma.clear()` | Entfernt alle Instanzen, geladene Geometrie bleibt im Speicher |
| `forma.release()` | Gibt Geometrie und Dateien aller Assets ohne Instanzen frei, zum Beispiel nach einem Streckenwechsel. Liefert die Anzahl |

So arbeitet die API:

- Jede GLB wird höchstens einmal geladen, gleichzeitige Anfragen eingeschlossen.
- Pro Asset-Revision gibt es ein `InstancedMesh` je LOD. Die Zahl der Draw Calls hängt also von den Assets ab, nicht von der Zahl der Instanzen.
- Läuft der Instanzpuffer über, wird er mit doppelter Größe neu angelegt; die Geometrie bleibt dabei geteilt.
- `spawn` blockiert nicht: Instanzen erscheinen, sobald ihre Geometrie geladen ist.
- Fehler sind `FormaError` mit `code`: `UNKNOWN_NAME` (spawn, preload, mit Liste bekannter Namen), `UNKNOWN_TRACK`, `LOAD_FAILED` (nach `retries` Wiederholungen, mit `url` bzw. `failed`), `MANIFEST_FAILED`, `DISPOSED`.
- Eine fehlgeschlagene Datei wird nur auf ausdrücklichen Wunsch erneut geladen: `retry()`, `preload` oder `preloadTrack`. `spawn` auf ein fehlgeschlagenes Asset liefert ein Handle, dessen `ready` scheitert; nach erfolgreichem `retry()` erscheinen die Instanzen.
- Prop-Schlüssel werden in dieser Reihenfolge gesucht: `options.track`, aktive Strecke, flache `props` des Manifests, ein Schlüssel, der in genau einer Strecke vorkommt. Kommt er in mehreren Strecken vor, ist eine Strecke anzugeben.
- `dispose()` ist mehrfach aufrufbar. Geometrie, die erst nach `dispose()` eintrifft, wird sofort freigegeben.

### Streckenwechsel

```js
const forma = await createForma(scene, "./tracks/forma.json", { onError: (e) => console.warn(e.code, e.message) })
await forma.preloadTrack("Monte Sole", { onProgress: ({ loaded, total }) => bar.set(loaded / total) })
forma.spawn("sole-scooter", [12, 0, 40], { rotation: Math.PI / 2 })   // Prop-Schlüssel der Strecke

// später: nächste Strecke
forma.clear()                    // alle Instanzen entfernen
forma.release()                  // GPU-Speicher der alten Strecke freigeben
await forma.preloadTrack("Coast")
```

Alternativ lädt das Spiel nur `track-coast.json` als eigenes Manifest. Dann enthält der Speicher nie Assets anderer Strecken.

## Demo

`demo/runtime/` ist eine eigenständige Three.js-Szene. Sie erzeugt 175 Props und drei Café-Cluster ausschließlich über `createForma`, `spawn`, `remove`, `update` und `dispose`. Die Schaltflächen platzieren weitere Cluster und entfernen sie wieder.

```powershell
npm run demo
```

```powershell
npm run demo:build
```

`npm run demo` startet einen eigenen Vite-Server auf Port 5196 mit dem Demo-Ordner als Wurzel. Der Editor-Server wird nicht benötigt. `npm run demo:build` erzeugt `demo/runtime/props/` neu. Es arbeitet auf einer temporären Kopie der Bibliothek: Die drei Aliase und der Cluster der Demo landen nicht in der echten Bibliothek. `npm run test:demo` prüft die Demo im Browser.

Messung (Headless-Edge mit Software-Rendering): 196 Instanzen aus 10 Assets, 30 GLB-Dateien je einmal geladen, 20 Draw Calls.

### Racing-Integrationsdemo

`demo/racing/` lädt ein Track-Pack mit zwei Strecken (Coast, Monte Sole) und benutzt nur die exportierten Dateien: `preloadTrack` mit Fortschrittsbalken, Prop-Schlüssel mit je drei Instanzen, Streckenwechsel mit `clear` und `release`.

```powershell
npm run demo:racing:build
```

```powershell
npm run demo:racing
```

`demo:racing:build` importiert die Mapping-Kandidaten aus den Racing-Notizen in eine **temporäre** Bibliothekskopie und exportiert das Pack nach `demo/racing/pack/`. Die echte Bibliothek bekommt keine Mappings. Die Demo läuft auf Port 5199. `npm run test:racing-demo` prüft im Browser:

- je Strecke nur deren Assets geladen
- jede Datei einmal geladen, auch nach mehrfachem Wechsel bleibt nur die aktive Strecke im Speicher
- eine abgebrochene GLB erscheint als `LOAD_FAILED`, `retry()` behebt den Fehler
- keine Seitenfehler

## Lade- und Exportmessung (0.5.0)

Gemessen am 2026-12-15 auf dem Entwicklungsrechner, Headless-Edge mit Software-Rendering, lokaler Vite-Server.

| Messung | Ergebnis |
| --- | --- |
| Demo-Pack (2 Strecken, 48 Assets, 149 Dateien, 5,7 MB): Erstexport | 1,1 s |
| Demo-Pack, zweiter Export ohne Änderung | 0,2 s, 149 Dateien unverändert, keine GLB erzeugt |
| Track-Pack aller 21 Strecken (582 Assets, 1.770 Dateien, 70,9 MB): Planung (Dry Run) | 1,1 s |
| dasselbe, Erstexport | 3,9 s |
| dasselbe, zweiter Export ohne Änderung | 0,34 s |
| `preloadTrack("Coast")`, 25 Assets, 75 GLBs, kalt | 95 ms, danach 75 Instanzen in 17 Draw Calls |
| `preloadTrack("Monte Sole")`, 23 Assets, 69 GLBs, nach Wechsel | 67 ms, alte Strecke freigegeben |

Die Ladezeiten gelten für einen lokalen Server. Über das Netz bestimmen Dateigröße und Latenz die Zeit; die Zahl der Anfragen ist 3 × Assets der Strecke.

## Weltpakete

Für `forma.world.pack` liefert der Terrain-Export die Three.js-Module `forma-world.js` und `forma-terrain.js`. Siehe [Laden, Streaming und Freigabe](TERRAIN.md#sicherung-und-spielintegration).

### Prüfen, Lichter und einzelne Props (Paketversion 2)

```js
import { loadWorld } from "./worlds/forma-world.js"
const world = await loadWorld(scene, "/worlds/momiji/", { verify: true })
world.colliders        // aus colliders.json, unverändert aus Forma
world.lights           // eigene Lichter der Welt (bereits in der Szene)
world.prop("sky-d5jun2") // { mesh, index, matrix } einer Instanz, z. B. für einen Laufzeit-Shader
world.dispose()        // Geometrie, Materialien, Lichter; Hintergrund und Nebel zurück
```

Seit 1.3.0 bündelt der Export die Geometrie (siehe [WORLDS.md](WORLDS.md#automatisches-batching-130)). `world.mesh("rock-1a2b3c")` liefert `{mesh, index?, matrix, batch?}` für Blöcke und Meshes, auch innerhalb eines Bündels (`batch: "instanced"` mit `index`, `"merged"`). `world.group(id)` liefert den Knoten einer dynamischen Gruppe (oder `null`); Marker `kind: "object"` nennen ihn in `data.group`, z. B. `for (const m of world.markers.filter((m) => m.kind === "object")) world.group(m.data.group)?.position.x += …`. Texturen sind in `world.glb` eingebettet; `loadWorld(..., {anisotropy: 8})` setzt ihre anisotrope Filterung (Standard 8).

`verify: true` vergleicht jede Datei mit `manifest.hashes` (SHA-256) und bricht bei Abweichungen ab: Exporte werden nicht von Hand verändert. `environment: false` lässt Hintergrund und Nebel der Welt aus. Dieselbe Prüfung gibt es als Op `world_verify_export` ([IMPORT.md](IMPORT.md)).

