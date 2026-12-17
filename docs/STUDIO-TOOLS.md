# World Workshop und Kern Play

Öffne **World** mit Alt+7. Mit **Workshop** bearbeitest du die aktuelle Welt. Änderungen gehen in die Undo-Historie. Speichere die Welt anschließend als Revision. Ein Sync ins Spiel erfolgt separat.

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
| Prefabs | Bauteile mit lokalen Offsets und Winkel kombinieren. Über Match vorhandene Assets auswählen. Für Verschachtelung erst eine Rezeptur speichern, dann als Kind in eine zweite einfügen. Beim Platzieren entstehen editierbare Gruppen. Änderungen der Vorlage gelten für neue Platzierungen. |
| Spline | Punkte in der Ansicht aufnehmen und Koordinaten korrigieren. Die Vorschau zeigt eine Catmull-Rom-Kurve. Der Bau erzeugt einzelne Segmente mit Collider. Erneutes Bauen derselben Pfad-ID ersetzt deren Segmente einschließlich manueller Änderungen. |
| Scatter | Gespeichertes Prefab wählen. Radius, Abstand der Mittelpunkte, Anzahl und Seed bestimmen die Verteilung. Gelände liefert die Höhe. Bei Platzmangel wird der Vorgang verworfen. |
| Lighting | Preset, Nebel, eigenes Licht, Ziel, Farbe, Intensität und Schatten anpassen. Eine vorhandene Licht-ID aktualisiert dieses Licht. |
| Materials | Farbslot wählen oder benennen. Farbe, Rauheit, Metallanteil und Deckkraft bearbeiten. Über From world importierst du einen gespeicherten Slot als Kopie. Bestehende Nutzer desselben Slots ändern sich gemeinsam. |
| Inspect | Prüft Module, Blöcke, Props und Meshes. Berührung zählt nicht als Überlappung. Boxen nutzen orientierte Volumen, komplexe Formen ihre Hüllbox. Treffen können gewollt sein. Die Tiefenangabe ist die kleinste Überlappung entlang einer Weltachse. |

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

## Nachprüfen

- `npm run test:workshop` startet den Browserlauf mit temporärer Bibliothek. Dafür werden das lokale SDK und Edge benötigt.
- `npm test` prüft unter anderem die reproduzierbare Ausgabe nach dem erneuten Öffnen einer Welt. Die WASM-Tests laufen bei installiertem SDK. Bei Bedarf vorher `node tools/kern-sdk.mjs` aufrufen.
- `npm run benchmark:context` misst Eingabe, Antwort und Laufzeit für vier feste Abfragen. Gezählt wird kompaktes JSON mit o200k_base ohne MCP-Hülle. Im lokalen Lauf benötigte die Übersicht von Cala Sol 305 Ausgabetokens, das Licht-Delta seit Revision 1 benötigte 48, acht Treffer im Suchkreis 234 und zwei Asset-Vorschläge 73. Diese Abfragen liefern unterschiedliche Informationen. Die Zahlen sind keine Claude-Abrechnungswerte.
