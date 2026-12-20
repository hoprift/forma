# World Workshop und Kern Play

Öffne **World** mit Alt+7. Mit **Workshop** bearbeitest du die aktuelle Welt. Änderungen gehen in die Undo-Historie. Speichere die Welt anschließend als Revision. Ein Sync ins Spiel erfolgt separat.

Die Anleitung [Map-Produktion](PRODUCTION.md) beschreibt Compose, Gameplay, Surfaces, Physics, Audio und die zugehörigen Agentenbefehle.

## Spielen

Beim Start mit `npm run dev` und beim Build prüft Forma das lokale Archiv `../gameengine/.engine/sdk/kern-runtime-0.11.0.tgz` per SHA-512 und entpackt es nach `public/kern-sdk/`. Setze bei abweichendem Speicherort `FORMA_KERN_SDK` auf die Archivdatei. Ohne Archiv funktioniert der übrige Editor. Der SDK-Ordner ist ein lokales Build-Artefakt. Kern wird weder gebaut noch verändert.

1. Wähle einen Spawn-Marker. Ohne Auswahl verwendet Forma den ersten Spawn, sonst den Kamerazielpunkt über dem Boden.
2. Wähle **Walk** oder **Drive** und starte **Kern Play**. WASD steuert die Figur oder das Fahrzeug. Ziehen dreht den Blick beim Gehen. Umschalt beschleunigt. Die Leertaste springt oder bremst. Die Anzeige zeigt Bildrate und Renderstatistik.
3. **Pause**, **Resume** und **Respawn** steuern die lokale Simulation. **Stop** oder Escape stellt die Editorkamera wieder her. Eine Änderung der Welt beendet den Test.

Die Simulation nutzt Kern-WASM mit 60 Hz, statische Collider und das geladene Höhenfeld. Der Fahrtest verwendet Kerns planares Fahrzeugmodell. Trigger, Spielskripte, bewegliche Plattformen, Multiplayer und Spielregeln bleiben Aufgaben der Spiele. Die Vorschau liest den aktiven Entwurf direkt.

Die drei importierten Riptide-Maps haben eine zusätzliche Bodenregel im Spiel. Bei Riptide-Importen ohne Terrain und mit ausgeblendeter Bodenplatte legt Kern Play deshalb eine unsichtbare Testfläche auf Y = 0 über die eingestellte Bodenfläche. Das HUD zeigt diese aktive Regel an. Gespeicherte Collider und Exporte bleiben unverändert.

## Werkzeuge

| Bereich | Bedienung |
| --- | --- |
| Buildings | Grundriss, Breite, Tiefe, Etagen, Dach, Fassade und Möblierung wählen. Das Ergebnis enthält editierbare Räume, Öffnungen und Treppen. |
| Modules | Bauteil auswählen und positionieren. Anschlussstellen haben Vorrang vor Rasterpunkten. Snap selected nutzt bei freien Blöcken, Props und Meshes die nächste passende Begrenzungsfläche. |
| Prefabs | Bauteile mit lokalen Offsets und Winkel kombinieren. Über Match vorhandene Assets auswählen. Für Verschachtelung erst eine Rezeptur speichern, dann als Kind in eine zweite einfügen. Beim Platzieren entstehen editierbare Gruppen. Neu platzierte Gruppen bleiben mit der lokalen Vorlage verknüpft. Änderungen erreichen auch bestehende Instanzen. Lokal geänderte Felder bleiben erhalten. |
| Spline | Punkte in der Ansicht aufnehmen und Koordinaten korrigieren. Die Vorschau zeigt eine Catmull-Rom-Kurve. Der Bau erzeugt einzelne Segmente mit Collider. Erneutes Bauen derselben Pfad-ID ersetzt deren Segmente einschließlich manueller Änderungen. |
| Scatter | Gespeichertes Prefab wählen. Radius, Abstand der Mittelpunkte, Anzahl und Seed bestimmen die Verteilung. Gelände liefert die Höhe. Bei Platzmangel wird der Vorgang verworfen. |
| Lighting | Preset, Nebel, eigenes Licht, Ziel, Farbe, Intensität und Schatten anpassen. Eine vorhandene Licht-ID aktualisiert dieses Licht. |
| Materials | Farbslot wählen oder benennen. Farbe, Rauheit, Metallanteil und Deckkraft bearbeiten. Über From world importierst du einen gespeicherten Slot als Kopie. Bestehende Nutzer desselben Slots ändern sich gemeinsam. |
| Inspect | Prüft Module, Blöcke, Props und Meshes. Berührung zählt nicht als Überlappung. Die Schnellsuche verwendet orientierte Boxen und Hüllboxen. Inspect world prüft zusätzlich Dreiecke innerhalb eines Rechenbudgets. Treffen können gewollt sein. Die Tiefenangabe ist die kleinste Überlappung entlang einer Weltachse. |

## Agenten

Die Beispiele zeigen JSON für CLI oder MCP. Nutze `npm run --silent studio -- <op> @input.json`. Maße in Metern, yaw im API in Radiant, XZ für Suchkreise und XYZ für Platzierung.

### Nur relevanten Kontext lesen

```jsonl
{"op":"world_context","a":{"id":"sh-hafen","q":"Licht","since":1}}
{"op":"world_context","a":{"id":"sh-hafen","center":[0,0],"radius":8,"limit":8}}
{"op":"asset_match","a":{"query":"Sole Scooter","limit":2}}
{"op":"studio_library","a":{"id":"sh-hafen","key":"imp_7"}}
{"op":"world_feedback","a":{"id":"sh-hafen","limit":3,"visual":true,"min":[-20,-35],"max":[20,25]}}
```

`world_context` kombiniert lokale deutsche und englische Synonyme mit IDs, Typen, Namen, Tags, Material und Gruppennamen. Mehrere Wörter müssen gemeinsam passen. Die Suche ist regelbasiert. Der Radius bezieht sich auf die nächste Stelle der XZ-Hüllbox. `since` vergleicht gespeicherte Revisionen und markiert Treffer mit +, ~ und - für Eintritt, Änderung und Austritt. Für weitere Seiten `next` als `offset` und dieselbe `revision` verwenden. `world_feedback` liefert eine kompakte Prüfung und optional den Dateipfad einer Bildtafel. `visual` benötigt einen lokalen Playwright-Browser. `asset_match` liefert ID, bevorzugt freigegebene Revision, Name und Ähnlichkeit. Prüfe die Revision vor der Übernahme.

### Eine Revision pro Arbeitsschritt

Für eine bestehende Testwelt mit ID demo und Revision 1 an `world_macro` senden. Erst mit dryRun prüfen. Vor dem Schreiben dieselbe Basisrevision angeben.

```json
{
  "id":"demo","expectedRevision":1,"dryRun":true,
  "steps":[
    {"op":"material","name":"oak","item":{"color":"#b27445"}},
    {"op":"define","name":"seat","parts":[{"content":{"type":"kit","kit":"chair","material":"oak"}}]},
    {"op":"define","name":"pair","parts":[{"at":[-1,0,0],"content":{"type":"recipe","name":"seat"}},{"at":[1,0,0],"content":{"type":"recipe","name":"seat"}}]},
    {"op":"place","name":"pair","position":[0,0,0]},
    {"op":"scatter","name":"seat","position":[12,0,0],"radius":5,"spacing":2,"count":5,"seed":4},
    {"op":"match","query":"Sole Scooter","position":[4,0,0]},
    {"op":"building","type":"house","width":12,"depth":10,"floors":2,"position":[0,0,-12],"facade":"brick","roof":"gable","furnish":true},
    {"op":"spline","name":"fence","points":[[-4,0,4],[0,0,6],[4,0,4]],"spacing":1,"width":0.1,"height":1,"material":"oak","closed":false},
    {"op":"light","item":{"id":"porch","kind":"point","position":[0,3,-6],"intensity":8}}
  ]
}
```

`match` bindet nur einen eindeutigen exakten Bibliotheksnamen. Sonst liefert `asset_match` Vorschläge. Weitere Schritte sind `module` mit kind, size und position, `snap` mit id, `environment` mit patch und `edit` mit den edits aus world_edit. Für eine dauerhaft feste Asset-Revision nutze in Rezepten `{"type":"asset","asset":"UUID","revision":2}`. Jeder Aufruf unterstützt höchstens 64 Schritte. Vor dem Sync world_validate, world_performance mit measure, game_diff und game_sync mit expectedPinned verwenden.

### Projektgedächtnis und Makros

```jsonl
{"op":"agent_memory","a":{"project":"demo"}}
{"op":"agent_memory","a":{"project":"demo","expected":0,"key":"style","note":"Warme Putzfarben und dunkles Holz."}}
{"op":"agent_memory","a":{"project":"demo","expected":1,"key":"entry","macro":[{"op":"module","kind":"door","size":[1,2.1,0.2],"position":[2,0,4]}]}}
{"op":"world_macro","a":{"project":"demo","macro":"entry","id":"demo","expectedRevision":1,"dryRun":true}}
```

Der Index enthält nur Schlüssel. Hole einzelne Inhalte per key. Entfernen mit remove und expected. Die Gedächtnisrevision ist unabhängig von der Weltrevision. Projektdateien liegen unter `worlds/agent-memory/<project>/`. Die Notizen werden als Daten gelesen. Makros enthalten ausschließlich validierte Forma-Schritte. Keine Zugangsdaten speichern.

## Vorlagen und Gebäude

- `define` unterstützt einen dauerhaften `key` je Bauteil. Ohne Schlüssel gilt die Position in der Liste. Für Änderungen an der Reihenfolge immer explizite Schlüssel verwenden. Eine Variante mit `{"op":"variant","name":"cafe","base":"seat"}` erbt die Basis. Eigene `parts` ersetzen gleichnamige Bauteile oder ergänzen neue. Verschachtelte Vorlagen und Varianten dürfen keine Zyklen bilden.
- Mit `capture` und `group` eine bestehende Gruppe als Vorlage speichern. Die Quellgruppe bleibt erhalten. Bei einer Instanz setzt `reset` mit `root` die lokalen Anpassungen zurück. `unlink` löst die Verknüpfung. Ältere Platzierungen ohne Verknüpfung bleiben unabhängig.
- Über **List shared prefabs** den Bibliotheksstand laden. **Publish** legt eine unveränderliche Revision unter `worlds/prefabs` an. **Import** übernimmt die Definitionen samt Abhängigkeiten und eigenen Materialien. Gleiche Namen bei abweichenden Inhalten erfordern **Replace local definitions**. Spiele erhalten Änderungen erst beim nächsten freigegebenen Sync.
- Agenten veröffentlichen über `prefab_library` mit `id`, `name`, `publish:true` und `expected` (erstmals 0). Ohne Argumente kommen Namen und Revisionen zurück. Für die kompakte Übernahme reicht ein `world_macro`-Schritt `{"op":"pull_prefab","name":"seat","revision":1}`. Mit `name` und optionaler `revision` kommen `bundle` und `revision` für den Schritt `import_prefab` zurück.
- `building` unterstützt `style` mit `mediterranean`, `industrial`, `modern` oder `japanese`, dazu `seed`, `shell` für reine Außenhüllen und `program` mit einer Liste von Raumfunktionen je Etage. Mit `facade:"facade"` gilt die Stilpalette. Bei Gebäuden mit Stil schaltet der mitgelieferte Runtime-Loader in `world.update(camera,time)` zwischen drei Detailstufen um. `buildingLod:false` lädt nur die volle Geometrie. Collider bleiben unabhängig von der Entfernung.

## Prüfen und gezielt nachladen

1. Mit `world_context` eine Aufgabe eingrenzen. `task` priorisiert passende Begriffe. `graph:true` ergänzt Nachbarn, `related` begrenzt auf ein Objekt und seine Beziehungen. `short:true` liefert Kurz-IDs, die `world_macro` in ID-Feldern auflöst. `budget` begrenzt das kompakte Antwort-JSON in o200k-Tokens. Bei knappem Platz bleibt nur der Schlüssel einer Zeile.
2. Für Folgeläufe dieselbe `session` und `resume:true` angeben. Nach der letzten Seite wird der Stand pro Abfrage lokal gespeichert. Die Dateien in `worlds/.context` sind entbehrlich. Änderungen an der Quelldatei oder den Bibliotheksabhängigkeiten lösen einen Neuaufbau aus.
3. **Inspect world** im Workshop prüft unter anderem Spielerfreiheit an Türen und entlang von Splines, Erreichbarkeit, Collider und Bodenabstand. Einen Befund auswählen, die vorgeschlagene Verschiebung in der Ansicht prüfen und bei Bedarf übernehmen. Bewusst aufgehängte Objekte und überlappende Bauteile können Hinweise auslösen. Die Freiraumprüfung nutzt Hüllboxen und ersetzt keinen Lauf im Play Mode. `BOUNDS_ONLY` kennzeichnet unbestätigte Paare bei fehlender Geometrie oder ausgeschöpftem Dreiecksbudget.
4. `world_feedback` liefert Befunde mit Position, Hinweisen und gegebenenfalls einem `fix` für einen `edit`-Schritt. Erst per `dryRun` prüfen. `visual:true` liefert eine nummerierte Bildtafel mit Spielerperspektive. `sheet.pins` ordnet den roten Nummern die Befunde zu, beginnend bei 1.
5. Mit `since` werden zwei gespeicherte Revisionen im selben Ausschnitt verglichen. `maxDiff` ist der zulässige Anteil veränderter Pixel zwischen 0 und 1. Farbunterschiede bis 8 je RGB-Kanal werden ignoriert. `changedOnly:true` beschneidet den Vorher-Nachher-Vergleich je Ansicht. Bei identischen Bildern entfällt die Vergleichsdatei. Ein expliziter XZ-Bereich über `min` und `max` hat Vorrang.

```json
{"op":"world_context","a":{"id":"sh-hafen","task":"Deckung","short":true,"graph":true,"budget":320,"session":"kai","resume":true}}
{"op":"world_feedback","a":{"id":"sh-hafen","revision":2,"since":1,"changedOnly":true,"maxDiff":0.01,"limit":5}}
```

## Gebäude, Quartiere und Spieltests

Im World Workshop unter **Compose** einen freien Ursprung wählen. **Build furnished venue** plant Werkstatt (`studio`), Café (`cafe`), Gasthaus (`inn`) oder Schule (`academy`). Breite, Tiefe, Etagen und Seed steuern den Grundriss. **Furnish with clear aisles** reserviert L-förmige Wege zwischen Türen und Raummitte und beachtet vorhandene Hindernisse. Die Auswahl eines Raums begrenzt die Einrichtung auf diesen Raum. Die Reservierung räumt bestehende Hindernisse nicht weg.

Für ein komplettes Viertel **Theme → mixed** und **Build district** wählen. Die Etagenzahl ist hier eine Obergrenze. Der Generator variiert Gebäudeprogramme und Abmessungen, ergänzt Deckungen und bepflanzt breite Seitenstreifen. Auf flachem Boden entstehen Straßen und Kreuzungen. Für modelliertes Terrain die vorhandenen Landschafts- und Straßenwerkzeuge nutzen.

Beispiel für `steps` in `world_macro` auf einer leeren, ebenen Welt

```json
[
  {"op":"district","theme":"mixed","position":[0,0,0],"seed":7,"span":96,"rows":2,"floors":2},
  {"op":"sky","hour":15,"weather":"rain","mist":0.15,"wind":0.5,"bake":true}
]
```

Unter **Gameplay** die Analysefläche auf das Viertel einstellen, ein Ziel wählen, **Analyze map** und **Race bots to goal** starten. Das Overlay **Contact** zeigt Positionen mit Sichtkontakt. `world_gameplay` nimmt `goal:[0,0,0]` und optional `speed` in m/s an. Bis zu acht Spawns laufen gleichzeitig auf kürzesten Navigationspfaden zum Ziel. Jeder andere Läufer gilt als Gegner. Wer ankommt, bleibt am Ziel sichtbar. Die eigene Expositionszeit endet bei Ankunft. Die Simulation nutzt Collider und berücksichtigt weder Schüsse noch Ausweichmanöver.

## Oberflächen und Bildprüfung

- **Surfaces → Weather** bietet klaren Himmel, Wolken, Regen und Schnee. Niederschlag folgt der Kamera in Studio und Runtime. Er kennt keine Dächer. Der Licht-Bake bleibt separat schaltbar.
- **Bake seamless texture** verbindet ein Muster mit Planken, Mauerwerk oder Paneelen und einer einstellbaren Schmutzschicht. Beispiel für `material_pattern` ist `{"pattern":"grain","substrate":"planks","grime":0.4,"seed":7}`. **Apply finish** bleibt die reine Vertexfarbe.
- **Learn palette** sucht nach Name oder Asset-Typ. Ein Klick auf eine Farbe tönt den angegebenen Materialslot in der gesamten Welt. `style_memory` akzeptiert auch konkrete `ids` und ein optionales `asset` als Entwurf. Die drei Farbslots stammen aus der freigegebenen Palette mit der kleinsten Abweichung vom Mittelwert. Bei einem Entwurf haben Treffer derselben Familie Vorrang. Die Antwort nennt ID und Revision der Vorlage. Individuelle Bauteilfarben bleiben erhalten.
- **CLI/MCP** mit `world_quality` vergleicht Helligkeit, Kontrast und Kanten in vier Ansichten. Der lokale Klassifikator vergleicht jede Ansicht mit der Referenz sowie abgedunkelten, aufgehellten und kontrastarmen Varianten. Ohne `referenceRevision` dient der erste Entwurf als Vergleich für die weiteren Korrekturen. `frames` und `visual` enthalten auch verworfene Versuche. Bei `repairExposure:true` und angegebener Referenz prüft Forma bei Bildfehlern zusätzlich die frühere Belichtung. Nur erfolgreiche Korrekturen können mit `apply:true` gespeichert werden. Den Stil und die Form weiterhin anhand der Bilder beurteilen.

## Art Director und Varianten

Im Arbeitsbereich **Variants** unter **Art director** ein freigestelltes Einzelobjekt als PNG, JPEG oder WebP laden. Bei undurchsichtigem Hintergrund dient die Farbe oben links als Näherung für den Hintergrund. Kameraansicht an die Vorlage anpassen. Forma vergleicht die gerenderten Varianten mit der Silhouette, dem Seitenverhältnis und der Farbverteilung der Vorlage. Die Prozentwerte zeigen Ähnlichkeit. Sie treffen keine Aussage über die konstruktive Qualität. Das Referenzbild bleibt im Browser.

Mit **Prefer** und **Avoid** werden die ausgewählten Varianten als positive oder negative Beispiele vorgemerkt. Die letzten 128 Bewertungen je Generatorfamilie bleiben im lokalen Browserspeicher, bis sie mit **Reset** gelöscht werden. Ähnliche Proportionen, Anzahlen und Farbslots erhalten ähnliche Bewertungen. Liegt ein Bild vor, zählt seine Ähnlichkeit zu 80 Prozent und der gelernte Wert zu 20 Prozent. Ohne Bewertungen zählt nur das Bild.

**Evolve best in budget** merkt den bestplatzierten Entwurf innerhalb des LOD-0-Dreiecksbudgets als Favoriten vor und erzeugt eine weitere Generation mit den aktuellen Sperren. Zur Übernahme weiterhin die Varianten vergleichen, prüfen und explizit speichern.

## Workshop für Architektur und Komposition

- **Compose → Remodel** bearbeitet ein Gebäude anhand seiner ID. Dachform, Neigung, Material je Bauteil, Stufenanzahl, Tiefe generierter Südbalkone und Fensterüberdachungen lassen sich separat ändern. Die Treppen behalten ihre Lauflänge. Nach Änderungen an Balkonen und Vordächern die Abstände zu Nachbargebäuden überprüfen.
- **Gameplay → Review area** teilt den Analysebereich in 36 Felder. Grau bedeutet leer, Orange steht für mindestens drei Objekte mit mindestens 75 Prozent desselben Typs. Die Zahl gibt an, wie viele Objekte das Feld berühren. Ein Klick zeigt den Bereich im Viewport. Ein hohes Objekt kann als Orientierungspunkt dienen. Freie Flächen können gewollt sein.
- **Compose → Compare 4 mixed layouts** vergleicht auf einer freien Fläche vier neue gemischte Viertel mit unterschiedlicher Bebauung und Deckung. Die Analyse unterstützt bis zu 160 m, vier Reihen und vier Geschosse. Sie lässt die offene Welt unverändert. **Build recommended layout** übernimmt den Vorschlag. Unpassierbare Entwürfe und solche mit Validierungsfehlern erhalten keine Wertung. Der Vergleich zieht von 100 Punkten Abzüge für Zeitunterschiede, Sichtkontakt, Wiederholungen, große Leerflächen und fehlende Orientierungspunkte ab. Es werden Wege zum Mittelpunkt simuliert. Kampflogik bleibt bei Kern.
- **Surfaces → Particles** platziert Rauch, Glut oder Glühwürmchen am gewählten Ursprung. **Remove nearest emitter** entfernt den nächsten Effekt innerhalb eines Meters. Maximal 32 Quellen pro Welt. Der Runtime-Loader animiert sie in `world.update(camera,time)`.
- **Gameplay → Streaming & LOD** begrenzt gleichzeitige Ladevorgänge und optional die Summe der GLB-Dateigrößen der gewünschten Kacheln. Null MB hebt das Budget auf. Nahe Kacheln haben Vorrang. Bei Platzmangel wird eine kleinere Detailstufe gewählt oder die Kachel ausgelassen. Residentes Grundmodell, laufende Downloads und tatsächliche GPU-Speicherbelegung sind nicht Teil dieser Schätzung. Beim Laden `streaming:true` setzen. `world.studio.streamingStats` liefert `plannedBytes` und `skipped`.
- Für eine automatische Anpassung an das Gerät den [adaptiven Kachellader](ADAPTIVE-STREAMING.md) aktivieren.

Beispiele für Agenten. `world_composition` liefert mit `compare` einen ausführbaren Schritt in `best`. Ohne `compare` analysiert es die bestehende Welt. Die Beispiel-IDs und Revisionen anpassen.

```json
{"op":"world_composition","a":{"id":"stadt","compare":{"span":96,"seed":7,"rows":2,"floors":2}}}
{"op":"world_macro","a":{"id":"stadt","expectedRevision":1,"dryRun":true,"steps":[{"op":"remodel","id":"b1","roof":"gable","pitch":24,"part":"window","material":"wood","awnings":true},{"op":"particles","kind":"smoke","position":[4,8,2],"scale":0.8}]}}
```

## Nachprüfen

- `npm run test:workshop` startet den Browserlauf mit temporärer Bibliothek. Dafür werden das lokale SDK und Edge benötigt.
- `npm test` prüft unter anderem die reproduzierbare Ausgabe nach dem erneuten Öffnen einer Welt. Die WASM-Tests laufen bei installiertem SDK. Bei Bedarf vorher `node tools/kern-sdk.mjs` aufrufen.
- `npm run benchmark:context` misst Eingabe, Antwort und Laufzeit für vier feste Abfragen. Gezählt wird kompaktes JSON mit o200k_base ohne MCP-Hülle. Im lokalen Lauf benötigte die Übersicht von Cala Sol 305 Ausgabetokens, das Licht-Delta seit Revision 1 benötigte 48, acht Treffer im Suchkreis 204 und zwei Asset-Vorschläge 73. Diese Abfragen liefern unterschiedliche Informationen. Die Zahlen sind keine Claude-Abrechnungswerte.
