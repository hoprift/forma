# Forma Studio für das Shooter-Projekt

Alle drei Maps werden aus Forma geladen. Verwende für Cala Sol die vorhandene Welt `sh-hafen`. Lies für einen Bereich zuerst `world_context` mit center und radius oder seit dem letzten Stand mit since. Verwende für mehrere Änderungen `world_macro` mit expectedRevision. [Rezepte, lokale Suche, Vorschauen und Projektgedächtnis](STUDIO-TOOLS.md).

Lies diese Anleitung bei Arbeiten an Props, Maps und Weltpaketen. Forma verwaltet die editierbaren Quellen. Das Spiel lädt versionierte Exporte und ordnet Markern die Spiellogik zu. Ändere generierte GLBs und Paketdateien nur über einen neuen Export. Bewahre die Projektregeln beider Repos.

## Verbindlich

Forma ist die einzige Quelle für statische Umgebungen des Shooters. Neue Props und Maps entstehen nur hier, bestehende Maps werden nur hier bearbeitet, Collider und Platzierungen kommen aus dem Export. Im Spiel bleiben Spiellogik, Netzwerk, Eingabe, UI, Audio, dynamische Effekte und das Laden der Pakete. Die Regeln und ihre Prüfung (`npm run forma:check`) stehen im Shooter in `AGENTS.md` und `docs/FORMA-WORKFLOW.md`. Eine noch nicht migrierte Map übernimmst du mit dem [Importer](IMPORT.md): `npm run capture`, `world_import_preview`, `world_import_mapping`, `world_import`, danach Export und Laden.

## Verbindung und Kontext

- Nutze den verbundenen Forma-MCP-Server im Ultra-Modus. Die JSON-Zeilen unten sind einzelne Aufrufe des Tools `forma`. Ersetze Beispielnamen, IDs, Koordinaten und Revisionen durch die tatsächlichen Werte. Führe nur die benötigten Schritte aus.
- Bei lokaler Einrichtung starte den MCP-Prozess im **Forma-Repo** mit `FORMA_MCP_TOOLS=ultra` und `npm run --silent mcp`. Übernimm die Pfade für `FORMA_LIBRARY`, `FORMA_WORLDS` und `FORMA_OUTPUT` aus der Studio-Konfiguration. Prüfe bei leerer Bibliothek zuerst Arbeitsordner und Pfade.
- Ohne MCP nutze im Forma-Repo `npm run --silent studio -- world_outline @request.json`. Die UTF-8-Datei enthält nur das Objekt aus `a`. Die Session-ID bleibt über CLI-Aufrufe erhalten, wenn sie denselben Session-Ordner verwenden.
- Starte mit dem letzten Übergabevermerk. Fehlt die Welt-ID, nutze einmal `world_list`. Frage unbekannte Signaturen gesammelt ab. Lies die jeweilige Detaildoku nur bei Bedarf.

```jsonl
{"op":"help","a":{"ops":["model","world_edit","world_region"]}}
{"op":"world_outline","a":{"id":"sh-hafen","limit":12},"max":500}
{"op":"world_region","a":{"id":"sh-hafen","region":{"min":[0,0],"max":[12,16]},"fields":["props","markers"]},"max":400}
```

Für importierte Maps genügen Bericht und Abhängigkeiten in Abschnitten statt des Dokuments:

```jsonl
{"op":"world_import_report","a":{"id":"sh-momiji","section":"summary"},"max":500}
{"op":"world_dependencies","a":{"id":"sh-momiji"},"max":400}
{"op":"world_compare","a":{"id":"sh-momiji","revision":3},"max":300}
```

`max` begrenzt die geschätzte Antwortgröße. Bei `more` nur relevante Restdaten mit `{"op":"more","a":{"h":"m3"}}` nachladen. Verwende den zurückgegebenen Handle einmal. Prüfe abgeschnittene Fehlerlisten vor der Freigabe. Vermeide routinemäßige Aufrufe von `world_get`, vollständige Rezepte, Meshdaten und Base64-Bilder.

## Props anlegen oder ändern

1. Suche nach Funktion und Maßen in Metern. Verwende passende Bibliotheksmodelle direkt. Prüfe bei ähnlichen Treffern nur Maße, Farbslots und benötigte Bauteile.

```jsonl
{"op":"assets_similar","a":{"query":"bench","size":[1.8,0.9,0.6],"limit":4}}
{"op":"assets_outline","a":{"ids":["<asset-id>@2"]}}
```

2. Nutze eine eindeutige Session pro Entwurf. Lade die Basis einmal mit `from`. Sende danach nur `s` und Änderungen. Verwende Bauteilnamen aus dem Outline. Für neue Formen nutze Forma Script, Komponenten oder `graph_run`. Für Serien nutze `assets_family` mit gemeinsamem Delta und Variantenachsen.

```jsonl
{"op":"model","a":{"s":"sh-bench-01","from":"<asset-id>@2","script":"name Hafenbank","check":true,"render":"sheet"}}
{"op":"model","a":{"s":"sh-bench-01","script":"color #<teil-id> 1","check":true,"render":"diff"}}
```

3. Öffne das gerenderte Bild. Vergleiche Silhouette, Konstruktion, Materialien, Bodenpunkt und Fernwirkung mit den Referenzen in Formas `AGENTS.md`. Prüfe komplexe Formen aus mehreren Richtungen. Nutze für Serien einen gemeinsamen Kontaktbogen mit `assets_batch_preview`.
4. Wähle **genau einen** Speicherweg. Für eine eigenständige Spielvariante einer geteilten Basis verwende `{"op":"model","a":{"s":"sh-bench-01","save":{"asNew":true,"alias":"sh-hafenbank","tags":["sh-hafen"]}}}`. Für eine beauftragte Überarbeitung derselben ID nutze `{"op":"model","a":{"s":"sh-bench-01","save":{"expectedRevision":2}}}`. Übernimm ID und Revision aus `saved`.
5. Prüfe die gespeicherte Revision mit `{"op":"assets_check","a":{"ids":["<asset-id>@3"]}}`. Kläre Warnungen, prüfe alle drei LODs, Dreiecksbudgets, GLB-Rückimport und die Verwendung über die ID im Studio. Dokumentiere Quelle und Abweichungen. Eine Freigabe erfolgt separat nach der Sichtprüfung.

## Map im World Workspace bauen

Öffne in Forma **World** mit Alt+7. Nutze für spielbare Maps `world_*`. Eine Einheit entspricht einem Meter. Positionen verwenden [X,Y,Z], Y zeigt nach oben. Regionen liegen in [X,Z]. Weltrotation `yaw` nutzt Radiant, Forma Script nutzt Grad.

1. Lege eine Welt nur einmal an. Starte für eine eigene Map mit `empty` oder nutze eine Vorlage mit festem Seed. Bei bestehenden Maps beginne mit `world_outline` und einem regionalen Ausschnitt.

```jsonl
{"op":"world_create","a":{"id":"sh-demo","name":"Demo","template":"empty"}}
```

2. Baue zuerst Gelände und grobe Gebäudevolumen. Prüfe Wege, Eingänge, Treppen und Höhen mit der Spielerfigur (P) und der Kollisionsansicht (C). Nutze `world_building`, `world_room`, `world_connect` und `world_furnish` für wiederkehrende Strukturen. Ergänze danach Props und Marker mit stabilen lokalen IDs.
3. Bündele zusammengehörige Änderungen in `world_edit` oder begrenze sie mit `world_region`. Nutze die letzte bestätigte `expectedRevision`. Das Beispiel setzt eine geprüfte Bank auf ebenen Boden. Ersetze die UUID und beide Revisionsnummern unabhängig voneinander.

```jsonl
{"op":"world_edit","a":{"id":"sh-demo","expectedRevision":1,"dryRun":true,"edits":[{"op":"add","coll":"props","item":{"id":"bank-01","ref":{"asset":"<asset-id>","mode":"pinned","revision":3},"position":[4,0,6],"yaw":0,"collider":"auto"}}]}}
```

4. Prüfe die Vorschau der Änderung. Sende denselben Aufruf ohne `dryRun` und übernimm die zurückgegebene Weltrevision. Bei `CONFLICT` lade den relevanten Ausschnitt neu und gleiche Änderungen ab. Nutze für vorhandene Instanzen `update` mit ID und Patch. Fixiere für reproduzierbare Builds alle Bibliotheksreferenzen auf konkrete Revisionen.

### Gelände

Öffne **World → Terrain**. Nutze bei bestehenden Maps zuerst `terrain_outline`, dann `terrain_region` oder einzelne Höhenproben. Terrain und Gebäude teilen sich eine Weltrevision. Ein erfolgreiches Terrain-Batch erhöht deshalb auch die Revision für den nächsten `world_edit`.

```jsonl
{"op":"terrain_outline","a":{"world":"sh-demo"},"max":450}
{"op":"terrain_sample","a":{"world":"sh-demo","points":[[4,6],[8,6]]}}
{"op":"terrain_preview","a":{"world":"sh-demo","views":["map","slope"],"px":320}}
```

Lege Gelände für eine neue Karte einmal mit `terrain_generate` an. Bündele Geländeänderungen wie folgt. Die Zahlen sind Beispiele. Prüfe Höhe, Lage und Revision vor jedem Schreibvorgang.

```jsonl
{"op":"terrain_generate","a":{"world":"sh-demo","expectedRevision":1,"preset":"mediterranean","size":512,"seed":42,"water":0}}
{"op":"terrain_batch","a":{"world":"sh-demo","expectedRevision":2,"ops":[{"op":"terrain_flatten","a":{"at":[0,0],"height":5,"size":[24,20],"blend":6}},{"op":"terrain_paint","a":{"at":[0,0],"size":[18,14],"material":"gravel"}}]}}
```

`terrain_sample` liefert Höhe, Neigung, Material und ggf. ein Loch. Nutze für Außenobjekte bei Bedarf `ground: {"offset":0,"align":false}`. Prüfe vor dem Export zusätzlich `terrain_validate` für dieselbe Revision. Details stehen in Formas `docs/TERRAIN.md`.

- Speichere Seed, Größe, Auflösung und Höhenbezug. Trenne Grundform, manuelle Korrekturen, Wege, Fundamente und Vegetation in verfügbaren Layern.
- Bearbeite nur betroffene Regionen. Frage einzelne Höhen oder Ausschnitte ab. Übertrage keine vollständigen Heightmaps oder Instanzlisten in den Chat.
- Prüfe nach Änderungen Bodenkontakt, Eingänge, Übergänge an Chunk-Grenzen, Collider und Navigation. Erhalte bewusst frei platzierte Objekte wie Brücken. Prüfe die Höhen auch im exportierten Spiel.

## Testen, exportieren und übergeben

Verwende für Prüfung, Sichtkontrolle und Export dieselbe gespeicherte Weltrevision.

```jsonl
{"op":"world_validate","a":{"id":"sh-hafen","revision":2,"mode":"summary"}}
{"op":"world_preview","a":{"id":"sh-hafen","revision":2,"views":["top","eye","collision","iso_se"]}}
{"op":"world_export","a":{"id":"sh-hafen","revision":2,"preview":false}}
```

- Öffne den Kontaktbogen vor dem Export. Prüfe Spielerstart, Erreichbarkeit, Maßstab, sichtbare Überlagerungen und Budget. Behebe Fehler und wiederhole die Prüfung für die neue Revision. Teste die Begehbarkeit im verfügbaren Play-Modus oder im Spiel.
- Übernimm das vollständige `forma.world.pack` aus dem zurückgegebenen Pfad gemäß bestehender Projektstruktur. Nutze für eine vollständige Karte `world_export` ohne `base`. Bei `loadWorld` aus `forma-world.js` übernimmt die Runtime das Laden der GLBs. Rufe pro Frame `update(camera)` und beim Kartenwechsel `dispose()` auf. Prüfe im Streaming-Modus vor Höhenabfragen `readyAt(x,z)`. Prüfe Format, Version und Dateien in `manifest.json`. Bei einem eigenen Loader berücksichtige `world.glb` und gegebenenfalls `props.glb` inklusive Instancing. Vermeide doppelte Props, Marker und Lichter. Prüfe Collider, Marker und Terrain im Spiel. Behandle einen Raumgraphen in `nav.json` nur als Raumgraphen.
- Für registrierte Spiele (Riptide) übernimmt die Game Bridge Export, Prüfung, Pin und Sicherung: `{"op":"game_diff","a":{"map":"frostwerk"}}`, dann `{"op":"game_sync","a":{"map":"frostwerk","expectedPinned":5}}`, zurück mit `game_rollback`. Nur geänderte Dateien werden geschrieben. Während der Entwicklung zeigt `game_watch` mit `npm run live` neue Revisionen im laufenden Spiel (`?forma-live`), ohne den Pin zu ändern. Details: [GAME-BRIDGE.md](GAME-BRIDGE.md).
- Direkt (ohne Bridge) schreibst du das Paket in den Spielordner: `{"op":"world_export","a":{"id":"sh-hafen","revision":2,"out":"../shooter/public/worlds/hafen","reproducible":true,"runtime":true,"target":{"project":"riptide-shooter","map":"hafen"}}}` und prüfe es mit `{"op":"world_verify_export","a":{"dir":"../shooter/public/worlds/hafen"}}`. Danach im Shooter `npm run forma:validate`. Gleiche Revision ergibt byte-identische Dateien; verändere sie nie von Hand.
- Prüfe vor der Übergabe `{"op":"world_performance","a":{"id":"sh-hafen","measure":true}}`. Der Export bündelt automatisch. Folge den Vorschlägen in Forma (Materialien zusammenlegen, Entwürfe zu Assets), nicht durch eigenes Zusammenführen im Spiel. Bewegliche Teile markierst du mit `dynamic: true`.
- Teste einen frischen Ladevorgang. Dokumentiere fehlende Tests ausdrücklich. Halte die Übergabe kurz.

```text
Map <id>@<rev> | Region <xz> | Seed <n> | Paket <pfad>
Props <id>@<rev> | Quelle <basis> | LOD0/1/2 <tris> | Abweichungen <kurz>
Geprüft <Studio, Export, Spiel> | Offen <Befund oder keiner>
```
