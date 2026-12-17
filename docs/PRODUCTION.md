# Map-Produktion in Forma

Alle Werkzeuge bearbeiten die Welt in Forma. Der Workshop ist im Bereich **World** erreichbar. Speichere den Entwurf anschließend als Revision. Prüfe vor einem Sync die Leistung mit `world_performance` und `measure:true`. Für die Übernahme gelten [Game Bridge](GAME-BRIDGE.md) und die gepinnten Revisionen. Weder ein Vorschauaufruf noch ein Export aktualisiert ein Spiel.

## Vom Entwurf zur begehbaren Karte

1. **Compose** erzeugt mit Seed, Ursprung, Breite, Reihen und Etagen einen Bezirk. Zur Auswahl stehen Hafen, Industrie, Wohnviertel und Markt. Auf ebenem Boden entstehen Straßen, Markierungen, Beleuchtungsmasten und Deckung. Die Hafenvorlage enthält Kräne, Container und einen angedeuteten Kai. Der Wasserstreifen ist Dekoration. Verwende Terrain-Wasser für eine echte Wasserfläche. Bei Höhenfeldern orientieren sich die Fundamente am mittleren Stützpunkt. Plane Straßen und abgeflachte Bauflächen im Terrain-Editor.
2. **Generate terrain layers** kombiniert Küste, Flusstal oder Hochland mit Erosion, Biomen und Flusslauf oder Klippe. Die Aktion ändert den Generator der aktiven Welt. Prüfe bestehende Platzierungen danach. **Plant grove** erzeugt Bäume, Sträucher und Gras mit Abstandsprüfung. Die Windbewegung läuft im exportierten Player.
3. **Furnish rooms** nutzt die Raumfunktion des ausgewählten Raums oder aller Räume. **Arrange at anchor** berücksichtigt Abstände, Türbereiche und vorhandene Hüllboxen. Wähle einen Tisch für Stühle, eine Palette für eine Kiste oder eine längliche Begrenzung für Lampen. Ein ausgewähltes Prefab ersetzt die Standardmöblierung der Platzierungsregel. Bei zu wenig Platz werden weniger Exemplare erzeugt.
4. **Gameplay** zeigt ein begehbares Raster mit mehreren Höhen, enge Durchgänge oder die Dichte der Geometrie in 16-m-Feldern. Lege Ursprung und Ziel fest. Die Linie folgt dem kürzesten Rasterweg nach Schrittzahl. Angezeigt werden Länge, Sichtkontakt sowie Wege vom ersten Spawn zu weiteren Startpunkten. Die Laufzeit verwendet 5 m/s. Die acht Deckungsrichtungen testen auf 90 cm Höhe bis 4 m Entfernung. Große Rasterzellen können schmale Türen verlieren. Für Innenräume sind 0,25 bis 0,5 m sinnvoll. Die Heatmap zeigt die Anzahl der Volumenkörper, keine gemessenen GPU-Zeiten.
5. Mit **Include navigation in export** speicherst du den Bereich. Beim Export berechnet Forma `navmesh.json` aus der gespeicherten Welt neu. Jeder Eintrag `centers[i]` ist das Zentrum einer begehbaren quadratischen Zelle der Kantenlänge `cell`. `neighbors[i]` enthält verbundene Zellindizes. Die Datei ergänzt `nav.json`. Grenzen sind 160.000 Rasterfelder und 240.000 begehbare Zellen. Sichtlinien verwenden Collider-Hüllboxen. Schrägen, Durchgänge, Treppen und dynamische Hindernisse zusätzlich im Play Mode prüfen.
6. **Enable streaming export** erzeugt räumliche Pakete. `tile` ist die Kantenlänge in Metern. `radius` begrenzt die Sichtweite. `near` und `far` steuern die Detailstufen von Bibliotheks-Props und frei platzierten Kit-Möbeln. Das Culling prüft die Ecken eines Pakets gegen große, achsenparallele Wandflächen. Es ersetzt keine GPU-Verdeckungsabfragen.

## Oberflächen und Modelle

- **Surfaces** setzt Uhrzeit, Sonnenstand, Bodennebel, Wind und ein Schattenlimit. Der Bake speichert eine grobe Himmels- und Sonnenabschattung in den Vertexfarben statischer Volumenkörper. Bodennebel besteht aus transparenten Schichten im exportierten Player. Bei großen Flächen mit wenigen Vertices ist die Abschattung entsprechend grob.
- **Apply finish** ergänzt einen Materialslot um eine prozedurale Farbschicht. **Bake seamless texture** legt ein kachelbares PNG in der Forma-Texturbibliothek an und weist es dem Slot zu. Prüfe vorab den Slotnamen, da alle Nutzer des Slots die Änderung sehen. Die Bibliotheksdatei bleibt bei Undo erhalten.
- **Place decal** legt dünne, editierbare Markierungen ohne Collider an. Wähle waagerecht oder senkrecht und stelle den Winkel ein. Es gibt keine automatische Projektion auf gekrümmte Flächen.
- Im Mesh-Edit-Modus kombiniert **Raised panel** Inset und Extrude, **Recess** vertieft die Fläche. **Repeat** wiederholt den letzten Bearbeitungsschritt auf der aktiven Auswahl. Im Modifier-Stack lassen sich einzelne Modifier duplizieren und komplette Stacks von anderen Teilen übernehmen. Das gilt auch für Boolean, Mirror und Array. Referenzen auf Boolean-Ziele bleiben bestehen.

## Kompakte Agentenaufrufe

JSON für den Forma-Dispatcher. Nutze die tatsächliche Welt-ID und die jeweils aktuelle Revision. Speichere einen Entwurf erst nach Prüfung.

```json
{"op":"world_landscape","a":{"id":"demo","expectedRevision":1,"kind":"river","size":128,"seed":5,"dryRun":true}}
{"op":"agent_memory","a":{"project":"studio","key":"port","expected":0,"macro":[{"op":"district","theme":"harbor","rows":2,"floors":1},{"op":"sky","hour":16,"mist":0.1,"bake":true},{"op":"optimize","settings":{"tile":32,"radius":150}}]}}
{"op":"world_macro","a":{"project":"studio","macro":"port","origin":[0,0,0],"span":96,"seed":8,"id":"demo","expectedRevision":1,"dryRun":true}}
{"op":"world_gameplay","a":{"id":"demo","from":[0,0,-20],"to":[0,0,20],"limit":12}}
{"op":"world_quality","a":{"id":"demo","expectedRevision":1,"steps":[{"op":"grove","position":[12,0,18],"count":8,"radius":6}],"iterations":2,"maxMove":0.3,"maxFixes":4,"maxDrawCalls":350,"maxTriangles":200000,"apply":false}}
{"op":"asset_embedding","a":{"query":"Laterne","limit":3}}
{"op":"material_pattern","a":{"pattern":"rust","seed":4,"resolution":256,"tile":2}}
```

- `world_landscape` unterstützt `coast`, `river` und `highlands`. Standardmäßig läuft die Vorschau. Die Vorlage aus `agent_memory` kann projektübergreifend mit `project` und `macro` abgerufen werden. `origin` verschiebt unterstützte Platzierungs-, Spline-, Licht- und Audioschritte. `span` gilt für Bezirke. `seed` wird um den Schrittindex erhöht. Ein Makro prüft alle Schritte vor der gemeinsamen Speicherung.
- `world_quality` nimmt direkte Workshop-Schritte an. Mit `iterations:0,render:false` liefert die Planung nur Schätzwerte und Befunde. Standardmäßig entsteht pro akzeptiertem Stand eine Bildtafel. Die Schleife bewertet die strukturellen Prüfungen, prüft das Renderbild auf leere Ausgabe und korrigiert nur kleine Höhenabweichungen. Der Bildinhalt wird nicht semantisch interpretiert. Ein Korrekturschritt muss die Zahl der Befunde senken, ohne neue Befundtypen am Objekt einzuführen. Das globale Limit liegt bei 50 Korrekturen und fünf Durchläufen. `apply:true` speichert bei eingehaltenen Budgets und ohne Zunahme von Validierungsfehlern. Prüfe trotzdem die verbleibenden Befunde.
- `asset_embedding` verwendet lokale Begriffsvektoren mit deutschen und englischen Synonymen. `like` nimmt eine Bibliotheks-UUID und vergleicht bei maximal 80 Kandidaten zusätzlich die räumliche Verteilung der Vertices und die Proportionen. Die Reihenfolge ist eine Heuristik. Prüfe die Revision und nutze danach gepinnte Verweise.
- `material_pattern` schreibt direkt ein Textur-Asset, mit Inhalts-Hash gegen Dubletten. Das zurückgegebene `item` passt in einen `material`-Schritt.

## Interaktion und Audio

Im Workshop unter **Physics** mit ausgewähltem Block, Mesh oder geeigneter Gruppe Verhalten, Achse, Anker, Weg, Masse, Reibung und Rückprall festlegen. Drehwege werden im Bogenmaß angegeben. Ein Schalter nennt die ID eines zweiten Körpers. Zerstörung arbeitet mit nicht untergeordneten Boxen, die um Y gedreht sein dürfen. Forma bereitet 2 bis 64 quaderförmige Bruchstücke vor. Der Player animiert die Teile acht Sekunden lang. Die einfache Bewegungssimulation verwendet einen Boden bei Y = 0. Für komplexe Kontakte und echte Gelenkkräfte braucht die Spielphysik die exportierten Körperdaten.

**Audio** zeigt die gewählte Zone als Drahtgitter. `room` und `outside` steuern Hall und Lautstärke. Innenräume gehen vor, kleinere Zonen gewinnen bei gleichem Typ. `source` verwendet eine relative WAV-, OGG- oder MP3-Datei. Das Spiel liefert die Audiodateien. Forma speichert Pfad und Parameter. Für Audio muss eine Nutzeraktion den AudioContext starten.

```json
{"op":"world_macro","a":{"id":"demo","expectedRevision":1,"dryRun":true,"steps":[{"op":"body","id":"gate","item":{"kind":"door","joint":"hinge","travel":1.57}},{"op":"body","id":"button","item":{"kind":"switch","target":"gate"}},{"op":"audio","name":"hall","item":{"kind":"room","position":[0,2,0],"size":[12,4,8],"reverb":0.5}}]}}
```

## Laufzeitvertrag

Exportiere reproduzierbar mit `runtime:true`. Die neuen Laufzeitfunktionen stehen in der mitgelieferten `forma-world.js` für Welten mit `studio.json` bereit. Die Spielintegration bleibt separat. Die Beispiel-IDs müssen in der Welt angelegt sein.

```js
const world = await loadWorld(scene, base, { streaming: true })
world.update(camera, 0)
await world.studio.ready()
world.studio.toggle("button")
world.studio.impulse("cart", [5, 0, 0])
world.studio.damage("crate", 100)
playButton.onclick = () => world.studio.startAudio(camera, clip => "/sounds/" + clip)
renderer.setAnimationLoop(time => {
    world.update(camera, time / 1000)
    renderer.render(scene, camera)
})
// Beim Verlassen der Szene
// world.dispose()
```

Der Streaming-Export behält vollständige GLBs als Fallback. `world_performance` misst die volle Auflösung ohne parallel gezählte Kacheln oder alternative Gebäude-Detailstufen. Bei aktiviertem Streaming bleiben Gebäudehüllen, dynamische Objekte, editierbare Meshes und die Collider im Speicher. Statische Detailgeometrie und Bibliotheks-Props werden kachelweise nachgeladen. `world.prop(id)` kann bei entladenen Kacheln null liefern. `world.studio.states` bietet die Zustände für die Spielanbindung. Eine externe Physik-Simulation muss geänderte Collider übernehmen. Der Kern Play Mode führt diese Laufzeitskripte nicht automatisch aus.
