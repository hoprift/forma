# Adaptive Qualität für gestreamte Welten

Im Workshop **Adaptive streaming** auswählen und das Streaming aktivieren (oder per Makro `{ "op": "optimize", "settings": { "adaptive": true } }` setzen) und das Paket mit `runtime: true` und `reproducible: true` exportieren. Die folgenden Optionen gelten für den mitgelieferten Loader. Bei diesen Paketen aktiviert `streaming: true` die Anpassung automatisch. Mit `adaptiveStreaming: false` bleibt das statische Budget erhalten. Ohne die Exportoption bleibt der bisherige Loader bytegleich.

```js
import { loadWorld } from "./world/forma-world.js"

const world = await loadWorld(scene, "./world/", {
    streaming: true,
    adaptiveStreaming: true
})
// Einmal pro gerendertem Bild aufrufen. Die Zeit läuft in Sekunden.
renderer.setAnimationLoop(ms => {
    world.update(camera, ms / 1000)
    renderer.render(scene, camera)
})
```

Ein Spiel mit eigenem Qualitätsmenü kann statt `true` ein Objekt wie `{ tier: 1, targetFPS: 30, triangles: 120000, drawCalls: 160 }` übergeben. Jedes Feld ist optional. Die Zielbildrate liegt zwischen 15 und 144, standardmäßig bei 60. Bei einem festen Simulationstakt als zweiten Parameter von `update` weiterhin die tatsächliche Bildzeit übergeben oder den Parameter weglassen.

| Maximale Stufe | Radius | LOD-Distanzen | Parallele Abrufe | GLB-MiB | Dreiecke | Zeichenaufrufe |
|---|---:|---:|---:|---:|---:|---:|
| 0 | 55 % | 45 % | 1 | 12 | 90.000 | 90 |
| 1 | 80 % | 75 % | 2 | 32 | 240.000 | 180 |
| 2 | 100 % | 100 % | 4 | 80 | 600.000 | 360 |

Die Tabelle enthält Startwerte für den Kachelplan. Kleinere Limits aus dem Export und dem Spiel haben Vorrang. Ohne explizites `tier` gilt Stufe 0 bei Datensparmodus, höchstens vier logischen Prozessoren oder höchstens vier GiB gemeldetem Gerätespeicher. Ab acht logischen Prozessoren und acht GiB gilt Stufe 2. Sonst gilt Stufe 1, auch wenn beide Angaben fehlen.

Die Laufzeit wertet Bildintervalle bis 250 ms in Fenstern von jeweils mindestens einer Sekunde aus. Zwei aufeinanderfolgende Fenster mit mehr als 120 % der Zielbilddauer reduzieren die Stufe. Sechs Fenster mit höchstens 104 % erhöhen sie bis zur festgelegten Obergrenze. Nach jedem Wechsel plant der Loader auch bei ruhender Kamera neu. Er lädt zuerst die nächsten Kacheln, probiert bei knappen Budgets die gröberen LODs und entfernt nicht mehr benötigte Kacheln.

Der Export misst die GLB-Geometrie jeder Detailstufe einschließlich Instanzen. `world.studio.streamingStats` zeigt `tier`, `frameMs` nach dem ersten Fenster, `plannedBytes`, `plannedTriangles`, `plannedDraws` und `skipped`. Die Zahlen beziehen sich ausschließlich auf die geplanten visuellen Kacheln. Renderpässe, Schatten, laufende Downloads, Terrain und das residente Grundmodell kommen hinzu. Kollisionsdaten und Spielzustand bleiben beim Stufenwechsel erhalten.
