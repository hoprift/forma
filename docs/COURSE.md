# Begehbare Parcours erzeugen

Die Operation `world_course` erstellt eine neue, editierbare Welt aus den vorhandenen Forma-Blöcken. Das Beispiel prüft den Entwurf ohne Speichern.

```powershell
node --import tsx cli.ts world_course '{"id":"courtyard-demo","name":"Courtyard","seed":42,"dryRun":true}'
```

Für die erste Revision `dryRun` entfernen. Eine bereits vergebene ID löst einen Konflikt aus. Über `world_export` mit `reproducible: true` den Stand zu einem eigenständigen Weltpaket exportieren.

| Feld | Bereich | Vorgabe |
| --- | --- | --- |
| seed | 1 bis 4294967295 | erforderlich |
| width, depth | je 3 bis 20 Felder von 5 m | 8 |
| shortcuts | 0 für ein Labyrinth ohne Schleifen bis 1 für einen freien Innenhof | 0.15 |
| goals | 1 bis 4 Ziele auf dem Weg vom Start zu einem weit entfernten Feld | 3 |
| npcs | 0 bis 4 freie Positionen für Figuren | 2 |

Die Welt enthält den Spawn `start`, nummerierte Ziele mit `data.order` und getrennte NPC-Marker. Die Antwort liefert Weglängen in Metern in `legs` und die Anzahl der begehbaren Zellen in `cells`. Der Generator validiert die Welt und prüft nach dem Kompilieren der Collider, ob das Gehnetz zusammenhängt und alle Ziele der Reihe nach erreichbar sind. Die Prüfung umfasst keine Kampfregeln oder Fahrzeugphysik.

Das Manifest verweist über `navmesh` auf `navmesh.json` im Format `forma.nav.cells.1`. Jeder Index in `centers` steht für eine begehbare Position in Weltkoordinaten [x, y, z]. Die Liste `neighbors[index]` enthält die direkt erreichbaren Nachbarindizes. Nach Änderungen in Forma das Paket neu exportieren, damit die Zellen zur aktuellen Geometrie passen. Zellindizes gelten jeweils für eine konkrete Revision.
