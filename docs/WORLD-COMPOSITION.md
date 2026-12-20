# Inselstadt mit verbundenen Spielbereichen

`world_compose` kombiniert den Inselgenerator, eine Stadt mit begehbaren Gebäuden, ein Bergdorf, einen Hafen und den geschlossenen Rundkurs. Die Stadt liegt auf einer eingeebneten Fläche in der Mitte des Terrains. Eine ansteigende Straße erschließt das Bergdorf. Im Süden führt eine Brücke über die Fahrrinne zum Hafen. Die östliche Zufahrt trifft die Rennstrecke an einem Kontrollpunkt ihrer Kurve.

```powershell
npm run studio -- world_compose '{"id":"costa","name":"Costa","seed":351,"biome":"tropical","style":"mediterranean","columns":2,"summit":5,"checkpoints":6,"dryRun":true}'
```

Der Probelauf gibt die Entfernungen vom Stadtstart zu den Zielen, die Rundenlänge in Metern, die Anzahl der Navigationszellen und die Zahl der Pflanzen zurück. Ohne `dryRun` wird eine neue Weltrevision unter einer freien ID angelegt. Bestehende Welten werden nicht überschrieben.

## Varianten

- Das Terrain misst 320 × 320 Meter. Für `biome` stehen tropical, volcanic, alpine und desert zur Wahl. `seed` steuert Gelände, Gebäudeauswahl und Rundkurs.
- `columns` variiert die Stadtbreite von einem bis drei Grundstücken. `floors` begrenzt die Höhe auf ein bis vier Geschosse. `style` akzeptiert mediterranean, modern, industrial und japanese. `furnish` möbliert Innenräume der Stadt und der Hafenläden. Die Berghäuser sind Außenmodelle.
- `mountain`, `harbor` und `circuit` lassen sich einzeln deaktivieren. `summit` bestimmt die Höhe des Bergdorfs von drei bis sieben Metern über der Stadt. `checkpoints` gilt für drei bis zwölf Tore. `reverse` dreht die Fahrtrichtung um.
- `foliage` nimmt wie bei [world_island](ISLAND-GENERATION.md) eine Liste gepinnter Assets auf. `density` bestimmt die Zahl der Kandidaten pro 100 Quadratmeter. Freiräume um Siedlungen und Verkehrswege bleiben erhalten. Pflanzen sind dekorativ.

## Verwendung im Spiel

Die Terrainregionen heißen `town`, `summit`, `harbor` und `grid`. Für Fußwege dient `start` als Spawn. Für die Fahrt haben die Marker `grid`, `gate_1` bis `gate_N` und `finish` das Tag `race`. Fußziele und Rennziele daher nach Tags getrennt auswerten. Die Reihenfolge der Tore steht in `data.order`.

Das gemeinsame Navigationsnetz umfasst die gesamte Insel und nutzt das geformte Höhenfeld und die gebauten Collider. Zur Brücke gehören eine Fahrbahn und zwei seitliche Kollisionskörper. Die Erzeugung bricht bei unerreichbaren Zielen oder einer verzogenen Fahrbahn ab. Der Wegtest prüft die Erreichbarkeit zu Fuß. Eine Fahrprüfung mit dem gewählten Fahrzeugprofil bleibt separat nötig.

Vor der Übernahme die Welt im Studio prüfen, `world_performance` mit `measure: true` ausführen und reproduzierbar exportieren. Die Tests unter `node --import tsx --test tests/composed-island.test.ts` vergleichen die Exporte einschließlich der Navigationsdaten und prüfen die Wege über die Brücke.
