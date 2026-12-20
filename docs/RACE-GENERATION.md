# Rennstrecken und verbundene Straßen

`world_race` erzeugt eine geschlossene Strecke mit Startposition, geordneten Kontrollpunkten und Ziellinie. Die Fahrbahn und die angeschlossenen Straßen bleiben Terrain-Splines. Die gemalten Tore und die karierte Ziellinie sind editierbare Blöcke ohne feste Kollision.

```json
{"op":"world_race","a":{"id":"east_trial","name":"East Trial","seed":39,"radius":120,"width":10,"surface":"asphalt","streets":2,"checkpoints":6,"reverse":false,"dryRun":true}}
```

Der Probelauf schreibt keine Welt. Für die erste Revision eine neue ID verwenden und `dryRun` entfernen. Die Operation ist über CLI, MCP und die Studio-API verfügbar. Gleiche Einstellungen und derselbe Seed erzeugen dieselbe Strecke. Beim Export `kern: true` und `reproducible: true` verwenden.

| Feld | Werte | Wirkung |
| --- | --- | --- |
| seed | 1 bis 2147483646 | Krümmung und Streckung |
| radius | 80 bis 300 ganze Meter | Grundradius vor der Verformung |
| width | 7 bis 14 Meter | Breite der Rundstrecke |
| surface | asphalt, dirt, cobble | Oberfläche der Rundstrecke |
| streets | 0 bis 4 | 0 für eine reine Rennstrecke. Sonst eine Hauptachse und je zwei Seitenstraßen pro Querung |
| checkpoints | 3 bis 16 | Anzahl der Kontrollpunkte vor dem Ziel |
| reverse | true oder false | Fahrtrichtung und Ausrichtung der Marker |

Der Generator misst den Kurvenradius an der abgetasteten Mittellinie, prüft Abstand und Ringschluss und verlangt zwei Anschlüsse für jede Nebenstraße. Die Rückgabe enthält die Rundenlänge `meters`, den kleinsten gemessenen Mittellinienradius `minRadius` in Metern und die IDs der Verbindungen `links`.

Im Spiel bei `grid` starten. Die erste Position liegt wenige Meter hinter der Ziellinie. Für die Wertung die Marker aus `markers.json` nach `data.order` durchfahren, zuletzt `finish` vom Typ `goal`. Die Fahrtrichtung entspricht der lokalen positiven Z-Achse nach Y-Drehung um `yaw`. `data.meters` zählt ab der Ziellinie. Die Mittellinie in `terrain/roads.json` beginnt an der Spline-Naht, die unabhängig von der Ziellinie ist. Die Hauptstraße hat die ID `circuit`. Die angeschlossenen Straßen sind befahrbar und ersetzen keine Kontrollpunkte.

Das Gelände ist eben. Der Geometrietest bestätigt die Verbindungen und die Reihenfolge der Tore. Für Aussagen zu Bremswegen und erreichbaren Rundenzeiten braucht es einen Fahrtest mit dem Fahrzeug des jeweiligen Spiels. Nach Änderungen an Splines die Marker und Bodenmarkierungen erneut prüfen.
