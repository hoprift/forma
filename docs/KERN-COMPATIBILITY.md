# Forma → Kern · Übergabe für Phase 24

Stand 16.12.2026. **Forma liefert statische Weltinhalte.** Kern entscheidet über Figuren, Fahrzeugverhalten, Spawn-Auswahl, Trigger-Ereignisse, Wegfindung und Simulation. Der Stand ist gegen die gelesenen Schnittstellen in `../gameengine/packages/engine-runtime/src/forma/{package,loader,track}.ts` abgeglichen. Der Rust/WASM-Laufzeittest in Kern steht aus.

## Einstieg

[Reproduzierbares Studio-Beispiel mit einem Spawn, drei Zielen und zwei gepinnten Props](STUDIO-PROPS.md)

1. Mit `world_validate` die Quellwelt prüfen. Für einen Spiel-Sync zusätzlich `world_performance` mit `measure:true` verwenden.
2. `world_export` mit folgenden MCP-Argumenten aufrufen. Ohne `out` entsteht ein eigener Ordner unter `output/`.

```json
{"id":"mediterranean-valley","revision":1,"kern":true,"reproducible":true,"runtime":true,"zip":true}
```

3. `world_verify_export` mit `{"dir":"<zurückgegebenes dir>"}` auf den Ordner anwenden. `ok`, `errors` und `warnings` auswerten. Auch die `notes` aus dem Export prüfen.
4. Zum Laden die vorhandene Kern-Pipeline für Manifest, Hashes, `loadWorld`, `convertColliders` und `loadTerrainHeights` beibehalten. Die neuen JSON-Daten über die Paketbasis laden. `world.colliders` und `world.markers` sind bereits verfügbar. Für reine Rust- oder Node-Importer reichen die Daten ohne Browser-Renderer.
5. Für Übergaben Welt-ID, Revision und Manifest-Hash extern pinnen. Der Export synchronisiert keine Spiele. Die [Game Bridge](GAME-BRIDGE.md) behält ihr Standardprofil.

`kern:true` ist optional und erzwingt einen vollständigen reproduzierbaren Export ohne Vorschau und Zeitstempel. `base` ist damit unzulässig. ZIP-Einträge reproduzierbarer Exporte haben das lokale Kalenderdatum 2000-01-01. Gleiche Bytes setzen dieselben aufgelösten Assets, Texturen, Exportoptionen und Toolversionen voraus. Bibliotheksreferenzen möglichst mit `mode:"pinned"` und `revision` pflegen. `latest` und `approved` können sich ändern.

## Versionen und Dateivertrag

| Datei | Inhalt |
|---|---|
| `manifest.json` | `format:"forma.world.pack"`, `version:2`, `kern:{version:1}`, `units:"m"`, `up:"y"`, `world:{id,name,revision}`, `source:{world,revision,worldHash}`, `export`, `files`, `hashes`, `dependencies`, `colliders`, `stats`, `levels`, `player` und ggf. `bounds`, `target`, `terrain` |
| `world.json` | Editierbares Quelldokument `forma.world` v1. Optionale neue Felder in `settings` und an manuellen Collidern. |
| `world.glb` | glTF 2.0 mit Geometrie, Materialgruppen, Licht und Markerknoten. Statische Geometrie kann gebündelt sein. Dynamische Elemente siehe [Worlds](WORLDS.md). |
| `props.glb` | Bei Bibliotheks-Props. LOD0, Instanzen mit `EXT_mesh_gpu_instancing`, gespiegelte Varianten und gebackene Geometrie für Scherungen. |
| `lights.json` | `environment`, erzeugte `lights` und ggf. `authored`. |
| `colliders.json`, `markers.json`, `nav.json` | Physikgeometrie, Marker und Navigationsdaten in Weltkoordinaten. |
| `surfaces.json` | Version 1, Zuordnungen und optionale Materialwerte im Kern-Profil. |
| `terrain/` | Bei Terrain ein eigenes `forma.terrain` v1 mit Manifest, Binärdaten, Straßen, Wasser und Darstellungsdateien. |
| `forma-world.js`, `forma-terrain.js` | Three.js-Lader bei `runtime:true` oder Terrain. |

Dateipfade im Hauptmanifest sind relativ zur Paketwurzel, im Terrain-Manifest relativ zu `terrain/`. JSON ist UTF-8. `files` enthält das Manifest selbst. `hashes` enthält für jede andere Datei SHA-256 als 64 kleine Hexzeichen über die Originalbytes. `source.worldHash` ist der Hash von `world.json`. Hashes schützen gegen unbemerkte Dateiänderungen. Die Vertrauensbasis für das Manifest muss der Verbraucher festlegen.

`dependencies.assets[]` verwendet `id`, bei Bibliotheksobjekten `revision` und `key:"id@revision"`, bei Presets `key:"preset:id"`. Je nach Objekt kommen `approved`, `instances`, `name` und `lods` hinzu. Das Profil löst auch Straßen- und Vegetationsreferenzen auf und meldet mehrere Revisionen derselben ID als mehrdeutig.

**Kompatibilität.** Ohne `manifest.kern` gelten die bisherigen Pack-Regeln. V1 bleibt lesbar mit eingeschränkter Integritätsprüfung. Reguläre V2-Pakete behalten die bisherigen Dateien und die Gesamtzahl in `colliders.count`. Im Kern-Profil zählt `count` alle Einträge außer Heightfields einschließlich Triggern, wie es Kerns `validateWorldPackage` erwartet. `total` enthält alle Einträge. `manual + auto = count`. Unbekannte Profilversionen ablehnen. Der Studio-Standardexport und `game_sync` aktivieren das Profil nicht automatisch.

## Koordinaten und Collider

Rechtshändig, +Y nach oben, X/Z horizontal. Eine Einheit ist ein Meter. Vektoren sind `[x,y,z]`, Kartenpunkte `[x,z]`. Winkel in Radiant, außer ausdrücklich genannten Steigungsgrenzen in Grad. Positive Y-Drehung dreht +Z nach +X. Der Studio-Markerpfeil zeigt bei `yaw:0` nach +Z. Einen Modellachsenversatz legt Kern beim Spawnen fest.

Im Quelldokument gilt die Priorität Quaternion vor XYZ-Eulerrotation vor Yaw. Gruppen verketten `parentWorld · T(position) · R · S · T(-pivot)`. Manuelle Collider haben ihren Ursprung im Zentrum und unterstützen `scale` als Faktor oder Achsentripel. Blöcke stehen auf ihrem Bodenmittelpunkt. Der Export rechnet Transformationen bereits ein. Kein erneutes Skalieren oder Anwenden der Elternmatrix.

```json
{"units":"m","up":"y","colliders":[
  {"id":"barrier","src":"barrier","shape":"box","c":[2,0.5,4],"s":[3,1,0.4],"yaw":0.5,"trigger":false,"level":0,"manual":true},
  {"id":"finish","src":"finish","shape":"box","c":[0,1.5,20],"s":[8,3,2],"yaw":0,"trigger":true,"level":0,"manual":true}
]}
```

`src` ist die Quell-ID, bei manueller Zuordnung ggf. `for`. Automatische `colN` sind paketlokal und können sich nach Umbauten ändern. Für Spielbindungen Marker- oder manuelle IDs verwenden. `q:[x,y,z,w]` ist eine Einheitsquaternion und ersetzt `Ry(yaw) · Rx(tilt)`. Fehlendes `tilt` bedeutet null Radiant.

| `shape` | Interpretation |
|---|---|
| `box` | `c` Zentrum, `s` volle lokale Abmessungen. Für Halbausdehnungen durch zwei teilen. Geschert transformierte manuelle Boxen ergeben eine konvexe Hülle. |
| `cylinder` | `s=[DurchmesserX,Höhe,DurchmesserZ]`, lokale Achse Y. Kern verwendet bei Ellipsen den größeren Durchmesser und Forma meldet eine Warnung. |
| `sphere` | `s=[r,r,r]` mit Radius in Metern. Bei manueller anisotroper Skalierung gilt der größte Faktor. |
| `capsule` | `s=[r,Gesamthöhe,r]`, lokale Achse Y, Höhe mindestens `2r`. Radius mit größtem X/Z-Faktor, Höhe mit Y-Faktor. Der aktuelle statische Kern-Adapter überspringt Kapseln. Forma warnt und erhält die Form für Phase 24. |
| `convex` | `points:[[x,y,z],…]` in Weltkoordinaten direkt zur Hüllenbildung verwenden. `c`, `s` und Winkel nicht nochmals anwenden. Treppen werden zu einer Rampe pro Lauf. |
| `heightfield` | Im Profil genau ein globales Höhenfeld bei Terrain. Geometrie und Löcher siehe unten. |
| `trimesh` | Nur im regulären Terrain-Export mit Öffnungen. `vertices` Float32-XYZ-Tripel in Weltkoordinaten, danach `indices` Uint32-Einträge in Dreiergruppen. Benachbarte Heightfield-Chunks beachten `stride`. |

**Grenzen der Geometrie.** Automatische Collider bleiben vereinfachte Formen. Beispiele sind Zylinder für Kegel, Boxen für ellipsoide Blöcke und Welt-AABBs für editierbare Meshes mit `collider:"box"`. Bibliotheksobjekte verwenden Bounds. Für exakte Sperrflächen bei komplexen Formen automatische Collider abschalten und manuelle Volumen setzen. Scherung ist bei Rundkörpern nicht exakt darstellbar. Trigger vor dem Erzeugen statischer Körper herausfiltern.

## Marker, Zonen und Bearbeitung

`markers.json` enthält `{units:"m",markers:[…]}`. `id` bleibt beim Update unverändert. IDs verwenden 1–64 ASCII-Buchstaben, Ziffern, `_` oder `-`. `position` ist der Fußpunkt. Optional sind `name`, `room`, `tags`, `size` und `data` mit skalaren Strings, Zahlen oder booleschen Werten. Import- und Bodeninformationen können zusätzlich vorkommen. `marker:<id>` in der GLB ist eine Darstellung. Die JSON-Datei führt alle Felder.

| `kind` | Volumen |
|---|---|
| `spawn` | Position und Blickrichtung. Auswahl nach ID oder Metadaten in Kern. |
| `checkpoint` | Punkt, mit `size` eine Boxzone. |
| `goal`, `trigger` | Boxzone, ohne `size` jeweils `[2,2,2]`. |
| `npc`, `interact`, `item`, `waypoint`, `emitter`, `object` | Bestehende Marker bleiben erhalten. |

Eine Zone erhält exakt eine Box mit derselben ID, `trigger:true`, gleicher Drehung und `c=[x,y+sizeY/2,z]`. Manuelle Trigger können unabhängig von Markern vorkommen. Kern sollte für die Überlappungsprüfung die Rohgeometrie behalten, da der bisherige Adapter nur Trigger-IDs sammelt.

Beispiel für `world_edit` an einer eigenen Testwelt. `set_settings` ersetzt die angegebenen Teilfelder flach. Bestehende Einträge in `navigation` und `surfaces` bei Änderungen mitgeben.

```json
{
  "id":"training","expectedRevision":1,
  "edits":[
    {"op":"add","coll":"markers","item":{"id":"start","kind":"spawn","position":[0,0,0],"yaw":0,"data":{"team":"blue"}}},
    {"op":"add","coll":"markers","item":{"id":"cp1","kind":"checkpoint","position":[0,0,10],"size":[8,3,2],"data":{"index":1}}},
    {"op":"add","coll":"markers","item":{"id":"finish","kind":"goal","position":[0,0,20],"size":[8,3,2],"tags":["sprint"]}},
    {"op":"add","coll":"markers","item":{"id":"pit","kind":"trigger","position":[6,0,8],"data":{"zone":"pit"}}},
    {"op":"add","coll":"colliders","item":{"id":"barrier","shape":"box","position":[2,0.5,4],"size":[3,1,0.4],"yaw":0.5,"surface":"concrete"}},
    {"op":"set_ground","ground":{"material":"asphalt"}},
    {"op":"set_settings","settings":{"navigation":{"ground":"both","barrier":"obstacle"},"surfaces":{"asphalt":{"friction":0.9,"rollingResistance":0.015}}}}
  ]
}
```

## Navigation

- `nav.nodes` enthält `outside` und die Raum-IDs. `rooms[]` enthält `{id,fn,level,y,min,size,voids?}` mit Bodenhöhe und Weltrechtecken `min:[x,z]`, `size:[Breite,Tiefe]`. `voids` sind abzuziehende Weltrechtecke.
- `edges[]` enthält `{a,b,via,kind,at:[x,y,z]}`. Portale verbinden beide Richtungen. Gegenläufige Einträge sind möglich. `via` bezeichnet Öffnungen, offene Seiten oder Treppen bzw. Rampen. Der Graph berücksichtigt Spielermaße für Türen und die Welttransformation von Treppen. `outside` ist ein Sammelknoten.
- `walkable`, `drivable` und `obstacles` sind Arrays von Collider-IDs ohne Trigger. Boden, Bodenplatten, Treppen und Rampen gelten standardmäßig als begehbar, andere Körper als Hindernisse. `settings.navigation` überschreibt je Quell-ID, bei manuellen Collidern je Collider-ID, mit `walk`, `drive`, `both`, `obstacle` oder `ignore`. Raumeinstellungen betreffen Bodenplatten. `ground` bezeichnet die flache Grundfläche.
- Bei Terrain verweist `nav.terrain` auf `walkable` und enthält `slopeLimit,nx,nz,cell,origin`. `corridors.file` verweist auf `terrain/roads.json`. `corridors.roads[]` ordnet `{id,walkable,drivable,obstacle}` zu. Asphalt, Erd-, Pflaster- und Waldwege sind begehbar und befahrbar, Fußwege begehbar. Leitplanken, Zäune und Bordsteine gelten als Hindernisse.
- `roads.json` enthält `roads[]` mit `id,kind,length,width,junctions,points`. Stichproben sind `[x,y,z,Breite,Brücke]` mit Brückenflag 0 oder 1. Straßen sind Korridore. Sie erzeugen keine zusätzlichen Brückencollider. `water.json` beschreibt `sea` als Höhe oder `null`, `bodies` als Wasserflächen mit Umriss und Pegel, `rivers` als Straßen-IDs und `style`.

Die Daten sind kein fertiges Navmesh. Kern muss Durchfahrtshöhe, Agentenradius, Steigung, Hindernisüberlagerung und bewegliche Objekte berücksichtigen. Es gibt kein allgemeines Fahrzeugraster für Offroad-Flächen. Wasserflächen und Straßenbeschränkungen separat auswerten.

## Terrain und Oberflächen

`terrain/manifest.json` beschreibt `nx,nz,cell,origin,range,chunk,grid,chunks,materials,sea,files,walkSlope`. Mit `N=nx*nz` gilt `k=j*nx+i` und `(x,z)=origin+cell*(i,j)`. Binärdaten sind auf den unterstützten Windows/WASM-Plattformen Little Endian.

| Datei unter `terrain/` | Aufbau |
|---|---|
| `heights.bin` | N Float32-Höhen in Metern. `heightfield.file` zeigt auf diese Datei. |
| `holes.bin` | Optional `(nx-1)*(nz-1)` Bytes, 1 bedeutet Loch der Zelle `j*(nx-1)+i`. `heightfield.holes` und `files.holes` zeigen auf dieselbe Datei mit unterschiedlicher relativer Basis. |
| `walkable.bin` | N Bytes, 1 bei zulässiger Steigung aus zentralen Differenzen, keiner dort beginnenden Lochzelle und Höhe mindestens Meeresspiegel. Standardgrenze 40°. |
| `materials.bin` | Drei zusammenhängende Uint8-Ebenen der Länge N für Palettenindex A, Index B und Mischgewicht für B. Gewicht durch 255 teilen. |
| `chunks/<x>_<z>.bin` | Bei Chunkgröße S zunächst `(S+1)²` Float32-Höhen, drei gleich große Byte-Ebenen, dann `S²` Lochbytes. Randwerte sind aufgefüllt. |
| Weitere Dateien | `terrain.glb`, `features.glb`, optional `vegetation.glb` und `vegetation.json`, `biomes.json`, PNG-Höhenkarte, Splatmaps, Texturen und bei Öffnungen ggf. Trimesh-Dateien. |

Wie in [TerrainData](../forma-terrain.js) an den Rand klemmen und entlang der Diagonalen 00→11 teilen. Bei lokalen Zellkoordinaten `fx >= fz` über 00/10/11 interpolieren, sonst über 00/11/01. Löcher separat testen. Die globale Referenz vermeidet doppelte Kollisionen durch zusätzliche Chunk-Dateien.

`surfaces.json` v1 enthält folgende Daten.

- `materials:[{id,friction?,rollingResistance?}]`. Beide Koeffizienten sind dimensionslos, endlich und nicht negativ. Fehlende Werte lassen Kern die Wahl des Standards. Null ist ein expliziter Wert. Die Beispielwerte oben sind frei gewählt. Render-Rauheit hat keine physikalische Bedeutung.
- `colliders:[{id,surface}]` bindet feste Körper an Material-IDs. Manuelle Collider akzeptieren `surface`. Sonst gelten der erzeugte Materialslot, das Quellmaterial oder `default`. `roads:[{id,surface}]` nutzt Straßenmaterialien, Flüsse verwenden `water`.
- `terrain:{palette,file,water}` bei Terrain. `palette` enthält die Material-IDs in Rasterreihenfolge der Slots. `file` ist `terrain/materials.bin`. Für die dominante Oberfläche wie `materialAt` den nächsten Rasterpunkt und bei Gewicht über 0,5 den Index B wählen. Die Materialliste ist nach ID sortiert und hat eine andere Reihenfolge als die Palette.

## Prüfung und Abnahme

[checkPackage](../src/worlds/verify.ts) prüft beim Kern-Export die serialisierten Daten vor dem Schreiben. Dazu gehören Versionen, Pflichtdateien, Quellidentität, GLB-Header, IDs, Referenzen, positive Abmessungen, Quaternionen, räumliche Hüllen, Markerzonen, Raumgraph, Oberflächen, Straßen, Rasterlängen, Höhen, Paletten und Chunk-Hashes. [world_verify_export](../src/agents/import-ops.ts) berechnet zusätzlich Datei-Hashes neu, vergleicht verfügbare lokale Weltrevisionen und prüft Bibliotheksrevisionen. Fremde Verzeichnisse ohne lokale Welt können eine Warnung ergeben. Eine fehlende benötigte Bibliotheksrevision ist ein Fehler. Die Prüfung deckt weder sämtliche glTF-Accessor-Daten noch die physikalische Spielbarkeit ab.

[Tests](../tests/kern.test.ts) mit `node_modules/.bin/tsx --test tests/kern.test.ts`, Gesamtsuite mit `npm test`, Typprüfung und Produktionsbuild mit `npm run build`. Bei zwei frischen Exporten im Speicher waren alle Dateien je Welt bytegleich.

| Forma-Welt | Revision | Dateien | `count` | `total` |
|---|---:|---:|---:|---:|
| `sh-momiji` | 4 | 9 | 135 | 135 |
| `sh-frostwerk` | 5 | 9 | 104 | 104 |
| `mediterranean-valley` | 1 | 90 | 1915 | 1916 |

Messung mit `kern:true` ohne zusätzliches `runtime:true`. Für Phase 24 diese drei Fälle in Kerns Browser- und Node-Lader vergleichen. Ergänzend eine Testwelt mit Loch, gedrehter Zone, Checkpoint und Kapsel verwenden. Prüfen, dass Höhen und Materialindizes an denselben Punkten übereinstimmen, Zonen keine festen Körper erzeugen, Kapseln explizit verarbeitet oder gemeldet werden und beschädigte Pakete vor dem Simulationsstart scheitern.
