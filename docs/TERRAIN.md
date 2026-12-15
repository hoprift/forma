# Terrain im World Workspace

## Erste Schritte

Starte `npm run dev`, öffne **World** mit Alt+7 und wähle **Terrain**. Zum Ausprobieren die Welt **Forma – Mediterranean Valley** laden. Die Demo umfasst 512 × 512 m mit Dorf, sechs Häusern, See, Brücke, Küste und Bergkette. Unter **Settings → Cameras and regions** liegen die Kameras Piazza, Lago Verde und Valley. Die Demo liegt mit Revision 1 und vier Kacheln unter `worlds/`. `npm run demo:terrain` erzeugt sie in einem frischen `FORMA_WORLDS`. Vorhandene Revisionen bleiben erhalten.

Für eine eigene Karte starte mit einer leeren Welt und **Generate → Create terrain**. Wähle die Zellgröße früh. 512 m bei 1 m Zellgröße ergeben 513 × 513 Höhenwerte. Halbierte Zellgröße vervierfacht näherungsweise deren Zahl. Einheiten sind Meter, Y zeigt nach oben. Der Ursprung der Heightmap ist ihre minimale XZ-Ecke. Ohne Terrain bleibt der flache Boden erhalten.

| Werkzeug | Verwendung |
| --- | --- |
| Generate | Landschaft aus Preset und Seed. Eigene Einstellungen als Preset sichern. Regeneration ersetzt die Basisschicht. |
| Sculpt | Links ziehen. Shift kehrt die Wirkung um. Alt klickt eine Höhe ab. Strg + Mausrad oder [ und ] ändern den Radius. Import mask liest Helligkeit und Alpha als 64 × 64 Pinselmaske. |
| Paint | Material wählen, links malen, mit Shift löschen und mit Alt aufnehmen. Die Palette akzeptiert bis zu vier RGB- oder Graustufen-PNGs mit maximal 1024 × 1024 Pixeln und je 4 MB. Smooth nutzt triplanare Projektion. Low Poly und die reine GLB-Vorschau nutzen Vertexfarben. |
| Layers | Sichtbarkeit, Einfluss, Reihenfolge und Masken ändern. Vor dem Zusammenführen eine Revision speichern. |
| Roads | Kontrollpunkte setzen, mit Enter oder Doppelklick abschließen. Beim Zeichnen löscht Rücktaste den letzten Punkt, Esc bricht ab. Für Brücken in der API Indexpaare in `bridges` angeben. |
| Water | Meer, Seen und Flüsse bearbeiten. Wasserflächen und Geländeöffnungen getrennt prüfen. |
| Biomes und Foliage | Biome auf die Welt oder eine Region anwenden. Dichte, Mindestabstand, Neigung und Ausschlüsse bearbeiten. Einzelne Bibliotheks-Props über das Möbelwerkzeug platzieren. |
| Settings | Raster, Sichtweite, LODs, Fundamente, Höhenlinien, Messwerkzeug, Kameras, Regionen, Kartenimport und Export. Für RAW16 im Studio quadratische Dateien nutzen. Die API unterstützt `rawSize:[w,h]`. |

Aktiviere **Follow ground** im Inspector von Außenobjekten. Bei Props übernimmt **Tilt** die Geländeneigung. Verknüpfte Gebäude bewegen ihre Räume und Einrichtung mit. Mit **Walk on terrain** startest du am Spawn oder Kameraziel. WASD bewegt die Kamera, Ziehen ändert die Blickrichtung und Esc beendet den Test. Das ist eine Bodenprüfung mit einfacher Höhenabfrage. Prüfe Kollisionen und Navigation zusätzlich im Spiel.

## Agenten und versionierte Änderungen

MCP im Ultra-Modus bietet ein Tool namens `forma`. Jede Zeile ist ein separater Aufruf. Ersetze Beispiel-ID und Revisionen durch die Antwort des Servers. Die CLI erhält nur den Inhalt von `a` über `npm run --silent studio -- <op> @request.json`.

```jsonl
{"op":"terrain_generate","a":{"world":"valley-test","size":512,"preset":"mediterranean","seed":42,"water":0}}
{"op":"terrain_batch","a":{"world":"valley-test","expectedRevision":1,"ops":[{"op":"terrain_flatten","a":{"at":[0,0],"size":[30,24],"height":6,"blend":8}},{"op":"terrain_paint","a":{"at":[0,0],"size":[22,16],"material":"gravel"}},{"op":"terrain_region","a":{"action":"set","name":"Plaza","at":[0,0],"size":[40,40]}}]}}
{"op":"terrain_sample","a":{"world":"valley-test","points":[[0,0],[12,8]]}}
{"op":"terrain_validate","a":{"world":"valley-test"}}
{"op":"terrain_preview","a":{"world":"valley-test","views":["map","height","slope"],"px":320}}
```

- Nutze `terrain_outline` für die Übersicht, `terrain_region` für Ausschnitte und `terrain_sample` für Höhe, Hangneigung in Grad, Material und ggf. Loch. Bilder kommen als Dateipfade.
- `terrain_create` konfiguriert Größe und Raster. `terrain_generate` erzeugt die Basis. Für Details gibt es `terrain_sculpt`, `terrain_stamp`, `terrain_flatten`, `terrain_paint`, `terrain_layer`, `terrain_road`, `terrain_water`, `terrain_scatter` und `terrain_biome`. Frage einzelne Signaturen mit `help` ab.
- Terrain und Gebäude teilen sich **eine Weltrevision**. Bei Konflikten den Ausschnitt neu lesen, dann Änderungen abgleichen. `terrain_import` und `terrain_export` verarbeiten Raster. Das vollständige Spielpaket liefert `world_export`.
- Die Geometry Nodes `terrain_sample` und `terrain_project` nutzen ein lokales, deterministisches Generatorfeld mit 65 × 65 Punkten ohne Erosion. Für die tatsächliche Welt einschließlich manueller Änderungen verwende die gleichnamige MCP-Abfrage mit Welt-ID.

## Sicherung und Spielintegration

Sichere die Revisionsdateien gemeinsam mit `worlds/blobs/`, den referenzierten Bibliotheksrevisionen und den Presets. Beim Ändern der Zellgröße interpoliert Forma Höhen und übernimmt für Masken und Farben die nächste Probe. Kleine Details können bei gröberem Raster entfallen. Prüfe bereits bemalte Gebiete nach einer Auflösungsänderung. Der Spiel-Export allein ist kein vollständiges Editor-Backup.

Das vollständige Paket enthält `forma-world.js`, `forma-terrain.js`, GLBs, Karten, Collider und das Manifest. Stelle die Dateien über HTTP bereit und löse `three` und `three/addons/` im Spiel per Bundler oder Import Map auf.

```js
import { loadWorld } from "./forma-world.js"
const map = await loadWorld(scene, "/maps/valley/", { streaming: true })
function frame(timeMs) {
    map.update(camera, timeMs / 1000)
    // Vor einer Höhenabfrage im Streaming-Modus map.readyAt(x, z) prüfen.
    renderer.render(scene, camera)
}
renderer.setAnimationLoop(frame)
// Bei einem Kartenwechsel zuerst den alten Frame-Callback ablösen, dann map.dispose() aufrufen.
```

Die Runtime verwaltet Gebäude, Props, Vegetation und Gelände. Lade die GLBs deshalb nicht ein zweites Mal. Streaming lädt Höhenkacheln nach Bedarf. CPU-Raster bleiben reserviert. Sichtweite und LOD steuern die GPU-Geometrie. `world_export` mit `base` erzeugt ein Kachel-Delta. Für einen direkt ladbaren Build lasse `base` weg. Der Raumgraph und das Begehbarkeitsraster ersetzen weder eine Physik-Engine noch ein NavMesh.

## Prüfen

- `npm test` prüft unter anderem Pinsel, Layer, Höhe, Material, LOD-Übergänge, Export, Collider und Geometry Nodes.
- `npm run test:terrain` verwendet eine isolierte Bibliothek und Edge. Der Test bearbeitet und speichert eine Karte, öffnet sie erneut, prüft den ZIP-Inhalt und lädt die Runtime mit und ohne Streaming.
- `npm run benchmark:terrain` misst drei Kartengrößen und die Tokenmenge der kompakten Nutzdaten. Siehe [Performance](PERFORMANCE.md).
