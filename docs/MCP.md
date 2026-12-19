# CLI, MCP und Browser-API

Alle drei Zugänge nutzen dieselbe Geschäftslogik in `src/agents/ops.ts`. Eine Operation wird einmal mit Zod-Schema definiert und je nach Flag als MCP-Tool (`mcp: true`), als Browser-Endpunkt `POST /api/forma/<op>` (`browser: true`, nur Dev-Server, nur gleiche Origin) und immer über die CLI angeboten.

## Start

```powershell
npm run --silent mcp
```

```powershell
npm run --silent studio -- help
```

| Umgebungsvariable | Wirkung |
| --- | --- |
| `FORMA_LIBRARY` | Bibliotheksordner (Standard `library/`). Für Tests eine Kopie verwenden. |
| `FORMA_SCENES` | Szenenordner (Standard `scenes/`). |
| `FORMA_OUTPUT` | Ausgabeordner für PNG, GLB, ZIP, Berichte (Standard `output/`). |
| `FORMA_MCP_TOOLS` | `core` meldet nur die sechs ursprünglichen Tools. `compact` meldet diese plus `assets_batch`, `cluster_save` und `runtime_export` und schaltet minimale Antworten ein. Alternativ eine kommagetrennte Liste von Toolnamen. Ohne Angabe alle 27 Tools. |
| `FORMA_MCP_COMPACT` | `1` schaltet minimale Antworten bei jeder Tool-Auswahl ein |

## Optionale Ops-Telemetrie

Setze im Forma-Prozess `OPS_INGEST_URL` auf die vollständige HTTPS-Adresse von `/api/ops/ingest` (lokal auch HTTP auf Loopback) und `OPS_INGEST_TOKEN` auf das zugehörige Bearer-Token. Ohne diese Konfiguration bleibt der Versand aus. Das Token gehört nur in den Serverprozess, nie in Tool-Argumente oder `VITE_*`-Variablen.

Für einen Erstellungsauftrag einen eigenen Prozess mit den undurchsichtigen IDs `OPS_GAME_ID`, `OPS_PLAYER_ID` und `OPS_SESSION_ID` starten. Den W3C-Kontext als HTTP-Header `traceparent` oder bei MCP in `params._meta.traceparent` übergeben. CLI und Aufrufe ohne eigenen Kontext verwenden `OPS_TRACEPARENT` oder `TRACEPARENT`. Ohne gültigen Kontext beginnt ein neuer Trace.

Die Spans `http.*` und `mcp.*` erfassen die API-Routen bzw. registrierten Tool-Handler. Darunter erscheinen `function.*` für die aufgerufenen Operationen einschließlich Validierung und verschachtelter Aufrufe. Vom SDK vor dem Handler abgewiesene MCP-Anfragen erzeugen keinen Forma-Span. Forma überträgt Dauer, Ergebnis und IDs, keine Argumente, Antworten, URLs oder Fehlermeldungen. Der Versand läuft gepuffert ohne Ausgabe auf stdout oder stderr. Bei Überlast, Verbindungsfehlern oder abruptem Prozessende können Einträge verloren gehen.

## CLI

Die ursprünglichen Befehle sind unverändert: `search`, `describe`, `validate`, `variant`, `export`, `preview` in der Form `<befehl> <id> [json|@datei]`. Ohne Argumente gibt die CLI wie bisher die Tool-Liste aus.

Alle Registry-Operationen haben die Form `<op> [json|@datei]`:

```powershell
npm run --silent studio -- assets_history '{"id":"97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed","limit":3}'
```

```powershell
npm run --silent studio -- assets_list '{"status":"Approved","limit":20}'
```

Ausgabe ist kompaktes JSON auf stdout. Fehler erscheinen als JSON auf stderr. Der Exit-Code ist 2 bei `CONFLICT`, sonst 1.

## Fehlerformat

```json
{"error":{"code":"CONFLICT","message":"Expected revision 2 but latest is 3","details":{}}}
```

| Code | Bedeutung |
| --- | --- |
| `INVALID` | Eingabe verletzt das Schema. `details.issues` nennt Pfad und Meldung. |
| `NOT_FOUND` | Unbekannte Asset-, Szenen- oder Collection-ID. |
| `CONFLICT` | Erwartete Revision bzw. ETag ist nicht mehr aktuell. Neu lesen und erneut senden. |
| `BUDGET` | Ein ausdrücklich übergebenes Dreiecksbudget wird überschritten. |
| `UNSUPPORTED` | Operation in diesem Kontext nicht möglich (z. B. Preset statt gespeichertes Asset). |
| `INTERNAL` | Unerwarteter Fehler. |

MCP liefert Fehler als Ergebnis mit `isError: true` und demselben JSON.

## Tools

Die sechs ursprünglichen Tools `assets_search`, `assets_describe`, `assets_validate`, `assets_variant`, `assets_export` und `assets_preview` behalten Namen, Schema und Antwortform.

| Tool | MCP | Browser | Zweck |
| --- | --- | --- | --- |
| `assets_list` | ✓ | ✓ | Paginierte Liste mit Filtern (query, status, track, assetType, tag, collection, favorite, includeArchived) und Sortierung. |
| `assets_history` | ✓ | ✓ | Revisionen mit Zeit, Dreiecken und freigegebener Revision. |
| `assets_diff` | ✓ | ✓ | Rezept- und Geometrievergleich zweier Stände (Referenz `{id, revision}` oder Inline-Rezept). |
| `assets_compare` | ✓ |  | Bis zu vier Modelle, Revisionen oder LODs vergleichen. `image: true` rendert ein PNG nach output/. |
| `assets_audit` | ✓ | ✓ | Qualitätsbericht. `mode: "summary"` kompakt, `"detail"` mit allen Befunden. `format: "html"` oder `"json"` schreibt eine Datei, `images: true` rendert Vorschaubilder hinein. |
| `assets_revise` | ✓ | ✓ | Neue Revision eines gespeicherten Assets. `expectedRevision` ist Pflicht, sonst `CONFLICT`. Unterstützt `dryRun`. |
| `assets_approve` | ✓ | ✓ | Eine konkrete Revision freigeben. Spätere Revisionen ersetzen sie nicht automatisch. |
| `assets_collection` | ✓ | ✓ | Collections anlegen, umbenennen, verschieben, löschen, Assets zuordnen. `action: "list"` zeigt Zählungen. Löschen entfernt nie Assets. |
| `assets_variations` | ✓ | ✓ | 4, 8, 12 oder 16 deterministische Varianten (gleicher Seed, gleiche Varianten) mit Stärke, Sperren und Presets. `id` akzeptiert Preset, UUID, `UUID@revision` und `UUID@approved`. `save: true` speichert, `dryRun` zeigt nur. |
| `assets_batch_preview` | ✓ |  | Kontaktbogen-PNG für mehrere Assets. Liefert den Pfad, keine Bilddaten. |
| `assets_batch_export` | ✓ | ✓ | GLB je LOD, Rezept-JSON oder ZIP für mehrere Assets nach `output/batch-<zeit>/`. |
| `scene_create` | ✓ | ✓ | Szene anlegen. Vorlagen `empty`, `promenade`, `plaza`. |
| `scene_edit` | ✓ | ✓ | Stapel von Änderungen (`add_instance`, `update_path`, `set_environment` …) als neue Revision. `expectedRevision` wie bei Assets. `bake` wandelt Pfad- und Streuregeln in Instanzen um. |
| `scene_validate` | ✓ | ✓ | Referenzen, Platzierung und Performance-Budget prüfen. |
| `scene_preview` | ✓ |  | Szene als PNG rendern (gespeicherte oder freie Kamera). |
| `scene_export` | ✓ |  | JSON, Szenen-GLB mit GPU-Instancing und/oder ZIP-Laufzeitpaket. |
| `assets_batch` | ✓ | ✓ | Mehrere Assets anlegen und per Delta ändern, alles oder nichts. Antwort `[{id, revision, triangles}]`, mit `detail: true` samt Rezept. |
| `cluster_save` | ✓ | ✓ | Prop-Cluster als neue Revision speichern (Asset-Referenzen mit relativer Transformation). |
| `cluster_get`, `cluster_list` | ✓ | ✓ | Cluster lesen. |
| `runtime_export` | ✓ | ✓ | Eigenständiges Three.js-Laufzeitpaket für `forma.spawn()` schreiben ([RUNTIME.md](RUNTIME.md)). |
| `assets_outline` | ✓ | ✓ | Kompakte Übersicht statt Rezept: Maße, Dreiecke, Farbslots, Gruppen, Bauteile als Läufe (`"p0-7 cylinder"`). `parts`/`partFields` wählen einzelne Teile und Felder, `fields` die Ausgabefelder, `full: true` liefert zusätzlich das Rezept. Bis 50 Referenzen. |
| `assets_family` | ✓ | ✓ | Mehrere unabhängige Assets aus einer Basis (Preset, Asset, Alias): `shared` gilt für alle, `variants` je Asset, `axes` bildet das Kreuzprodukt (z. B. `{"width":[0.9,1.1],"colors.0":["#a00","#0a0"]}`). `nameTemplate` (`{i}`, `{width}`, `{colors.0#}`), `aliasPrefix`, `tags`, `baseRevision`, `budget`, `dryRun`. Läuft über `assets_batch`: alles oder nichts. |
| `assets_similar` | ✓ | ✓ | Lokale, deterministische Ähnlichkeit (Name, Maße, Bauteil-Mix, Typ, Tags, Generator, Strecke). Ohne externe Dienste. `to` (Asset) oder `query`/`size`/`tags`/`track`. Antwort `[[id, name, score, alias?]]`. |
| `assets_check` | ✓ | ✓ | Stapelprüfung: Audit, Geometrie, Bodenkontakt, Budget, alle drei LODs. Standard: Zählungen und gruppierte Probleme `[[befund, schwere, beispiel, [assets]]]`; `detail: true` liefert alles. Auswahl per `ids` und/oder `tags`. |
| `assets_sheet` | ✓ |  | Beschrifteter Kontaktbogen vieler Assets in Studio-Licht und -Material: Zeilen = Assets, Spalten = Ansichten, Referenzen oben (REF). Gleicher Maßstab, außer `normalize`. Antwort: Pfad und Zusammenfassung. |
| `assets_alias_backfill` | ✓ | ✓ | Fehlende Aliase vorschlagen (Dry Run mit `planHash`, `report` als Datei). Übernahme nur mit `apply: true` und dem `planHash` des Dry Runs. Bestehende Aliase bleiben, Kollisionen werden deterministisch nummeriert (älteres Asset zuerst). Ändert keine Revision. |
| `racing_mappings` | ✓ | ✓ | Mapping-Registry filtern (track, status, source, confidence, missing, asset, query), Abdeckungszahlen; `report: "json"\|"csv"` schreibt einen Bericht. |
| `racing_mapping_save` | ✓ | ✓ | Mappings anlegen, ändern (`null` löscht ein Feld) oder entfernen. `expectedEtag`, `dryRun`, alles oder nichts. |
| `racing_import` | ✓ | ✓ | Kandidaten aus `library/Racing-*.md`, geprüft gegen das Racing Game (nur lesend). Ohne `apply` nur Vorschau. Überschreibt nie bestehende Mappings. |
| `racing_readiness` | ✓ | ✓ | Bereitschaft je Strecke: Abdeckung, Status, fehlende Referenzen, ungültige Revisionen, doppelte Aliase, fehlende Freigaben (`production`), fehlende GLBs (`package`). `report: "md"\|"json"`. |
| `runtime_track_pack` | ✓ | ✓ | Track-Pack für eine oder mehrere Strecken, inkrementell, deterministisch, `production` pinnt freigegebene Revisionen ([RUNTIME.md](RUNTIME.md)). |
| `assets_model` | ✓ | ✓ | Modellier-Schritte auf einem Asset (`ref`) oder Rezept (`asset`): `addMesh`, `convert`, `mesh` (Auswahl plus Extrude, Inset, Loop Cut, Bridge, Merge, Dissolve, Delete, Bevel, Flip, Subdivide, Move mit Proportional Editing), `addModifier`, `updateModifier`, `removeModifier`, `moveModifier`, `applyModifier`, `constraints`, `group`. Antwort: Dreiecke, Maße, Kernel-Bericht, Auswahl, Log, geänderte Teile; `full: true` mit Rezept. Speichert nie. |
| `graph_nodes` | ✓ | ✓ | Node-Katalog der Generatoren, kompakt eine Zeile je Typ; `detail: true` mit allen Sockets ([GENERATORS.md](GENERATORS.md)). |
| `graph_list` | ✓ | ✓ | Eingebaute, lokale und geteilte (`FORMA_GENERATOR_PATH`) Generatoren. |
| `graph_get` | ✓ | ✓ | Generator lesen, `out` schreibt ihn zum Teilen in eine Datei. |
| `graph_edit` | ✓ | ✓ | Node-Graph mit kleinen Operationen ändern und prüfen (`add`, `link`, `set`, `param`, `rule` …), optional auswerten. Speichert nie. |
| `graph_run` | ✓ | ✓ | Generator mit Parametern und Seed auswerten: Rezept, ausgelöste Regeln, Teile je Node; `variants`, `save` als Entwurf oder Revision. |
| `graph_save` | ✓ | ✓ | Neue unveränderliche Generator-Version (`graph` oder `file`), Fork per `name`, `expectedVersion`, `dryRun`. |
| `world_create` | ✓ | ✓ | Neue Welt (`forma.world`), optional aus Vorlage `arena`, `house`, `apartment`, `office`, `street`, `village`, `dungeon` mit `params` ([WORLDS.md](WORLDS.md)). |
| `world_list` | ✓ | ✓ | Gespeicherte Welten mit Zählungen. |
| `world_edit` | ✓ | ✓ | Stapel kleiner Änderungen, alles oder nichts; `snap` richtet Module an Sockets und Raster aus. |
| `world_generate` | ✓ | ✓ | Vorlage in eine bestehende Welt setzen (`origin`, `seed`, `count`, `storeys`, `furnish`). |
| `world_room` | ✓ | ✓ | Raum per `min`, `center` oder `attach`, mit Türen, Fenstern und optional Möbeln. |
| `world_building` | ✓ | ✓ | Gebäude mit Stockwerken, Raumaufteilung nach Typ, Treppen, Fenstern, Eingang und Dach. |
| `world_connect` | ✓ | ✓ | Tür, Korridor oder Weg zwischen Räumen, Gebäuden, Markern, Punkten oder `outside`. |
| `world_furnish` | ✓ | ✓ | Räume nach Funktion möblieren, Türen, Treppen, Marker und Laufwege bleiben frei. |
| `world_region` | ✓ | ✓ | Ausschnitt lesen (Rechteck, Stockwerke, Räume, Gebäude, Felder) oder darauf beschränkt ändern. |
| `world_outline` | ✓ | ✓ | Kompakte Übersicht: eine Zeile je Raum, etwa 5 bis 7 % der Dokumentgröße. |
| `world_validate` | ✓ | ✓ | Maßstab, Kollisionen, Erreichbarkeit, schwebende Teile, fehlende Assets, Budget. |
| `world_preview` | ✓ |  | Kontaktbogen-PNG (Iso, Draufsicht, Grundrisse, Augenhöhe, Raum, Kollision). |
| `world_export` | ✓ |  | Spielpaket `forma.world.pack` in einen Ordner, optional ZIP; `out`, `reproducible`, `runtime`, `target` für Spielprojekte, `batching` (auto/off). |
| `world_performance` | ✓ |  | Draw Calls, Dreiecke, Materialien, Instanzen, Texturen und GPU-Speicher: Schätzung und mit `measure` Messung am Export. Dazu Verursacher und Vorschläge, kompakt; `detail` für Einsparungen und Plan. |
| `texture_list`, `texture_import`, `texture_rename` | ✓ | list, rename | Textur-Assets (PNG, ID = SHA-256), Zuweisung über `world_edit` `set_material`. |

Nur im Browser: `library_state`, `assets_meta`, `budgets`, `scene_list`, `scene_get`, `scene_save`, `world_get`, `world_save`.

Die Registry-Ops sind auf allen drei Wegen gleich: `npm run studio -- <op> '<json>'`, `POST /api/forma/<op>` und MCP. Schreibende Ops prüfen Revisionen bzw. ETags und kennen `dryRun`.

## Aliase

Wo eine Asset-ID erwartet wird, gilt auch ein Alias: `sole-scooter`, `sole-scooter@2`, `sole-scooter@approved`. Das betrifft die ursprünglichen Befehle, Felder für UUIDs (`ids`, `id`, `assets`), Referenzen (`ref`, `refs`, `a`, `b`) und Asset-Referenzen in Szenen und Clustern (`{ref: {asset}}`). `call()` in `src/agents/ops.ts` löst Aliase vor der Validierung auf. Szenen und Cluster speichern deshalb immer die UUID. Ein unbekannter Name liefert `NOT_FOUND`. `assets_search` nennt den Alias, wenn einer gesetzt ist. Gesetzt wird er mit `assets_meta` (`patch.alias`), Regeln in [RUNTIME.md](RUNTIME.md).

## Kompaktmodus

`FORMA_MCP_TOOLS=compact` erweitert den Kern-Modus um drei Tools und liefert standardmäßig minimale Antworten. Die Eingaben bleiben gleich. Jedes Tool akzeptiert zusätzlich `detail: true` und antwortet dann wie im normalen Modus.

| Tool | Normale Antwort | Kompakte Antwort |
| --- | --- | --- |
| `assets_search` | `[{id, name, category}]` | `[[id, name]]`, mit Alias `[id, name, alias]` |
| `assets_describe` | `{asset, dna, usedBy, count}` | `{asset, count}` |
| `assets_validate` | Messwerte, LOD, Budget, Warnungen | `{triangles, size, withinBudget}`, Warnungen nur wenn vorhanden |
| `assets_variant` | vollständiger Eintrag mit Rezept | `{id, revision}` |
| `assets_export` | Datei und Messwerte | `{file, triangles}` |
| Registry-Ops | Kurzform (`mode: "summary"`) | unverändert, `detail: true` setzt `mode: "detail"` |

### Stapel und Deltas

`assets_batch` legt in einem Aufruf mehrere Assets an und ändert andere mit Deltas. Alle Einträge werden zuerst geprüft (Schema, Budget, Revision, Alias). Nur wenn alle bestehen, wird geschrieben. Andernfalls kommt `INVALID` mit allen Fehlern je Eintrag in `details.errors`.

```json
{
  "create": [{ "from": "bench", "patch": { "name": "Bench A", "width": 0.9 }, "alias": "bench-a" }],
  "update": [
    { "id": "bench-a", "expectedRevision": 1, "patch": { "colors": { "1": "#2f7d6b" } } },
    { "id": "6f0c…", "patch": { "parts": [{ "id": "p3", "at": [0, 1.2, 0] }, { "id": "p5", "remove": true }] } }
  ],
  "budget": 500
}
```

Delta-Regeln (`src/core/delta.ts`):

- Felder der obersten Ebene ersetzen den Wert, `null` entfernt ein optionales Feld.
- `colors` als Objekt ändert einzelne Farbslots, als Array ersetzt es alle.
- `parts` wird über die Bauteil-ID zusammengeführt (`p<index>`, wenn ein Teil keine eigene hat). Ein Eintrag mit bekannter ID ändert nur die angegebenen Felder, `remove: true` löscht das Teil, ein Eintrag mit unbekannter oder ohne ID wird angehängt.
- Ohne `expectedRevision` wird die neueste Revision geändert. Mit Angabe gibt es bei Abweichung `CONFLICT`.

`assets_revise` bleibt unverändert: `patch` ersetzt dort Felder der obersten Ebene vollständig.

## Ultra-Modus

`FORMA_MCP_TOOLS=ultra` meldet ein einziges Tool `forma {op, a}`. Die Beschreibung nennt nur die Op-Namen. Die Eingaben einer Op liefert `{"op":"help","a":{"op":"assets_family"}}` als kompakte Signatur (`{base:str,shared?:obj,variants?:{name?:str,alias?:str,patch?:obj}[],…}`).

Antworten werden verkleinert:
- Zahlen auf drei Stellen gerundet.
- Leere Felder, `null` und `false` fallen weg.
- Listen von `{id, revision, triangles, alias}` werden zu `[alias ?? id, revision, triangles]`.

`detail: true` liefert wie in den anderen Modi die volle Antwort. Die ursprünglichen Tools heißen hier `search`, `describe`, `validate`, `variant`, `export`, `preview`. Die Modi `core`, `compact` und der Standardmodus bleiben unverändert.

```json
{ "op": "assets_family", "a": { "base": "rio-fruit-crate", "shared": { "seed": 7 }, "axes": { "width": [0.8, 1, 1.2], "colors.1": ["#e0452b", "#f2b630"] }, "aliasPrefix": "rio-crate", "tags": ["rio-crates"] } }
{ "op": "assets_check", "a": { "tags": ["rio-crates"] } }
{ "op": "runtime_export", "a": { "tags": ["rio-crates"], "dir": "crates" } }
```

## Modellieren mit wenig Kontext (0.6.0)

Diese Ops gibt es in allen Modi. Im Ultra-Modus laufen sie über `forma {op, a, max?}`.

### Forma Script

Eine parametrische Kurzsprache, die serverseitig zu einem normalen Rezept kompiliert wird. Die vollständige Referenz liefert `{"op":"help","a":{"op":"script"}}` (rund 700 Tokens).

- Ein Befehl pro Zeile oder getrennt durch `;`. `//` leitet einen Kommentar ein. `$name` setzt einen Parameter ein.
- Zahlen dürfen Ausdrücke sein (`.4*2`).
- **Winkel sind im Script Grad.** Im Rezept stehen weiterhin Radiant.
- Kopfzeilen: `new`, `name`, `colors`, `style`, `surface`, `seed`, `dims`.
- Primitive: `box`, `bevel`, `cyl`, `cone`, `sphere`, `pipe`, `link`, `lathe`, `extrude`, dazu alle Generator-Arten.
- Fehler nennen die Zeile, zum Beispiel `line 4 (wheel#w r=x): …`.

```text
new Market Cart
colors #c8402f #f2e6c8 #2b2f36
box#frame size=1.3,.07,.72 at=0,.36,0 c=2
planks#bed n=6 len=1.36 w=.11 gap=.014 at=0,.395,0
wheel#w r=.3 w=.07 spokes=8 axis=z at=.2,.3,.43 mirror=z
legs#stand w=.12 d=.6 h=.33 t=.04 at=-.55,0,0
handle#bar w=.6 h=.32 r=.016 dir=z at=-.66,.5,0 yaw=-90
```

### Komponenten

Die eingebauten Komponenten sind `wheel`, `planks`, `legs`, `post`, `bolts`, `window`, `roof`, `handle`, `railing` und `tube`.

- Jede Komponente erzeugt normale, editierbare Bauteile mit Farbslots in einer eigenen Gruppe. Die Bauteil-IDs lauten `<instanz>-<teil>`.
- Platzierung: `at`, `s`, `yaw`, `mirror=x|z` sowie Instanzen mit `rep` und `step`.
- Speichichen und Bolzenkränze nutzen das neue Bauteilfeld `radialCenter`. Damit kreisen sie um eine versetzte Nabe statt um den Ursprung.
- `planks` hat standardmäßig keine Fase (12 statt 108 Dreiecke je Brett). `bevel=1` schaltet sie ein.

Eigene Komponenten verwaltet `components`:

- `{action:"save", name, script, params}` übernimmt ein Script mit `$`-Parametern.
- `{action:"save", name, s, sel}` übernimmt eine Auswahl aus einer Session, verschoben auf ihren Bodenpunkt.
- Komponenten liegen versioniert und unveränderlich unter `library/components/<name>.<version>.json`. Eine neue Version braucht `expectedVersion`, sonst antwortet die Op mit `CONFLICT`.
- Danach ist der Name in jedem Script ein Befehl.

### Semantische Bearbeitung

Selektoren:

- Gruppennamen in Einzahl, Mehrzahl oder auf Deutsch (`wheels`, `räder`, `beine`, `dach`)
- Bauteil-IDs (`#w-tyre`), Muster (`roof*`) und Typen (`type:box`)
- `sel` für die gespeicherte Auswahl, `all` für alles, Kommas für Vereinigungen

Befehle:

- `scale`, `move`, `moveto`, `turn`, `color`, `set`, `remove`
- `replace roof with roof type=shed`
- `align wheels ground`, `align lamp on post`, `align a x center to b`
- `mirror`, `array`, `dup`, `hide`/`show`, `select`, `group … as`

### Session und `model`

Ein Aufruf erledigt Laden, Bearbeiten, Prüfen, Rendern, Speichern und Export:

```json
{ "op": "model", "a": { "s": "cart", "from": "<id>", "script": "scale wheels 1.2\nalign wheels ground", "check": true, "render": "diff", "save": true } }
```

Die Session hält serverseitig Entwurf, Basisrevision, Auswahl, Referenzen, Verlauf und 20 Undo-Schritte. Sie wird unter `FORMA_SESSIONS` (Standard `output/sessions`) gespeichert und übersteht einen Neustart.

- `from`: eine Asset-ID, Alias oder Referenz, oder `"new"`.
- Weitere Eingaben: `undo: n`, `dryRun`, `full: true` (das ganze Rezept), `export: "glb"|"runtime"`.
- `save: true` legt eine neue Revision auf der Basisrevision an. Hat jemand anderes inzwischen gespeichert, antwortet die Op mit `CONFLICT`. Bei einem neuen Modell entsteht ein neues Asset.
- `save: {asNew: true}` legt ein neues Asset an, statt eine Revision zu speichern.
- `session` zeigt Status, Liste und Cache-Statistik, setzt Auswahl und Referenzen, führt ein Script ohne weitere Schritte aus und schließt Sessions.

**Delta-Antworten.** Die Antwort enthält nur, was sich geändert hat:

- `tris` als `[jetzt, Differenz]`
- `size` nur bei einer Änderung
- `parts` als `{"+":…, "-":…, "~":…}` mit zusammengefassten IDs (`w-{tyre,hub,spokes}`)
- Probleme getrennt nach `new`, `changed`, `fixed` und `open`
- `lods`, `saved`, `render`, `export`

Die Struktur des Modells wird nur beim Laden mitgeschickt. Beispiel: `{"step":2,"tris":[1688,0],"parts":{"~":["w-{tyre,hub,spokes}"]},"status":"passed"}`.

### Token-Budget und Nachladen

Im Ultra-Modus nimmt jede Op `max` (Tokens). Der Server-Standard ist `FORMA_MCP_MAX_TOKENS`.

- Ist eine Antwort zu groß, kürzt der Server die größte Liste und hängt `{"more":"m3","left":n}` an.
- `{"op":"more","a":{"h":"m3"}}` liefert den Rest. Ein Handle gilt einmal, höchstens 64 sind offen.
- `budget` begrenzt die Antwort von `model`.

`help` nimmt mehrere Ops auf einmal (`{ops:[…]}`). Bereits gesendete Dokumentation meldet die Op auf derselben Verbindung nur als `known`; `again: true` erzwingt die volle Antwort. Die Schätzung nutzt Zeichen / 3,2. Sie ist eine Heuristik, keine Tokenizer-Zählung.

### Automatische Kontextauswahl

`{"op":"context","a":{"task":"Holzkarren mit zwei Rädern für den Markt"}}` liefert zur Aufgabe:

- passende Komponenten und Generatoren
- ähnliche gespeicherte Assets (Treffer ohne Punktzahl fallen weg)
- Palette, Stil, Oberfläche, Typ und Dreiecksbudget
- die Qualitätsreferenzen nach AGENTS.md: für kleine Props und Fahrzeuge die zweiten Versionen von Sole Scooter, Rio Fruit Crate und Sole Piazza Lamp, sonst Market Stall, Park Bench und Street Lamp

Deutsche Aufgaben werden über Stoppwörter, ein kleines Wörterbuch und Kompositazerlegung zugeordnet.

### Visuelle Differenzprüfung

`render: "diff"` in `model` oder `assets_visual_diff {a, b, views?, top?}`:

- Beide Fassungen werden im Rezeptraum mit gemeinsamen orthografischen Kameras gerendert.
- Pro Ansicht liefert die Op den Anteil geänderter Pixel und die Box der Änderung.
- Dazu kommt ein PNG mit vorher, nachher und den Änderungen in Rot für die stärksten Ansichten.
- Änderungen bis 0,2 % gelten als unverändert.

`render: "sheet"` rendert einen Kontaktbogen des Entwurfs.

### Cache und Renderer

Geometrie-Snapshots, Prüfungen, Bounding Boxes, Diffs und Bögen werden nach dem Hash des Rezepts zwischengespeichert:

- im Speicher als LRU mit 400 Einträgen je Bereich
- Diffs zusätzlich auf der Platte unter `FORMA_CACHE` (Standard `output/.cache`)
- GLB-Exporte werden pro Rezept-Hash nur einmal geschrieben

Der MCP-Server hält Vite-Server und Browser für Renderings 120 s warm (`FORMA_RENDER_KEEPALIVE`). Ein warmes Rendering dauert 80–250 ms, ein kaltes rund 3,4 s.

## Konflikte und Dry Run

Schreibende Operationen verlangen die Revision bzw. den ETag, auf dem die Änderung beruht. Ist inzwischen eine neuere Revision gespeichert (Editor, anderer Agent), antwortet die Operation mit `CONFLICT` und schreibt nichts. Revisionsdateien werden mit dem Flag `wx` angelegt und nie überschrieben. `dryRun: true` validiert und liefert das Ergebnis ohne Schreibzugriff.

## Token-Messung

`npm run benchmark` misst mit o200k_base nur die serialisierten MCP-Nutzlasten. Systemanweisungen, Bilder und modellinterne Verarbeitung sind nicht enthalten. Stand 2026-12-15 (0.5.0):

| Messung | Tokens |
| --- | --- |
| Tool-Liste, alle 38 Tools (0.5.0) | 8.993 |
| Tool-Liste, `FORMA_MCP_TOOLS=core` (6 Tools, wie bisher) | 1.043 |
| Tool-Liste, `FORMA_MCP_TOOLS=compact` (9 Tools) | 2.097 |
| Tool-Liste, `FORMA_MCP_TOOLS=ultra` (1 Tool) | 204 |
| Teuerstes Tool-Schema (`assets_variations`) | 507 |

| Aufruf | Anfrage | Antwort |
| --- | --- | --- |
| assets_search | 13 | 28 |
| assets_describe | 13 | 102 |
| assets_validate | 28 | 60 |
| assets_history (3 Revisionen) | 42 | 189 |
| assets_diff | 72 | 485 |
| assets_audit summary | 17 | 153 |
| assets_audit detail | 17 | 1.338 |
| assets_collection list | 12 | 286 |
| assets_variations (4, summary) | 21 | 561 |
| scene_create dryRun | 18 | 61 |

Die erste Fassung der erweiterten Tool-Liste kostete 21.237 Tokens. Große, frei strukturierte Eingaben (`assets_revise.patch`, `assets_diff.assetA/B`, `scene_edit.edits`) werden deshalb im Tool-Schema nur als Objekt beschrieben und serverseitig mit dem vollen Zod-Schema geprüft. Ungültige Eingaben liefern weiterhin `INVALID` mit Pfadangaben.

### Gleiche Aufgabe vorher und nachher

`npm run benchmark` löst zusätzlich eine feste Aufgabe zweimal, jeweils auf einer eigenen temporären Kopie der Bibliothek: Parkbank suchen und beschreiben, fünf Breitenvarianten mit höchstens 500 Dreiecken anlegen, bei einer Variante einen Farbslot ändern, eine andere verbreitern und als GLB exportieren.

| | Vorher: Standardmodus, bisherige Tools | Nachher: `FORMA_MCP_TOOLS=compact` |
| --- | --- | --- |
| Aufrufe | 10 (search, describe, 5 × variant, 2 × revise, export) | 5 (search, describe, 2 × batch, export) |
| Tool-Liste | 8.993 (0.4.0: 6.077) | 2.097 |
| Anfragen und Antworten | 1.300 | 716 |
| Gesamt | 10.293 | 2.813 (−73 %) |
| Ohne Tool-Liste | | −45 % |

Die Antworten enthalten zufällige UUIDs, deshalb schwanken die Zahlen zwischen Läufen um wenige Tokens. Mit `FORMA_MCP_TOOLS=core` wäre die Tool-Liste vorher 1.043 Tokens, dort fehlt aber `assets_revise`: Die Aufgabe ließe sich nur durch fünf weitere neue Assets statt zweier Revisionen lösen.

### 20 verwandte Props: kompakt (0.4.0) gegen ultra (0.5.0)

Aufgabe: eine Basis finden und ansehen, 20 Kisten-Varianten anlegen (gemeinsames Delta plus je Variante Breite und Fruchtfarbe), alle 20 prüfen, ein Laufzeitpaket exportieren. Basis ist Rio Fruit Crate, Budget 1.200 Dreiecke. Jede Messung läuft auf einer eigenen temporären Bibliothekskopie.

| | Kompakt: search, describe, batch, 20 × validate, export | Ultra: 5 × help, similar, outline, family (Achsen, Alias-Präfix, Tag), check per Tag, export per Tag |
| --- | ---: | ---: |
| Tool-Liste | 2.097 | 204 (−90 %) |
| Eingaben | 2.698 | 363 (−87 %) |
| Ausgaben | 3.568 | 1.543 (−57 %) |
| **Gesamt** | **8.363** | **2.110 (−74,8 %)** |
| Ohne Tool-Liste | 6.266 | 1.906 (−69,6 %) |
| Aufrufe | 24 | 10 |

Zur Einordnung:

- Ultra mit 20 einzeln aufgezählten Varianten und 20 UUIDs, also ohne Achsen und ohne Tag-Auswahl: 4.074 Tokens (−51,3 %). Der größte Teil der Ersparnis kommt aus den neuen Ops, nicht aus der Kompression.
- Kompakt ohne die 20 Einzelprüfungen kostet 6.801 Tokens. Ultra spart dagegen 69 % und prüft dabei alle 20 Assets über alle drei LODs.
- Die fünf `help`-Aufrufe sind mitgezählt. Sie kosten zusammen 692 Tokens; ein Agent, der die Signaturen schon kennt, spart diese.
- Die Ausgaben enthalten zufällige UUIDs, Läufe schwanken um wenige Tokens.

### Erweiterte Benchmarks (0.6.0)

`npm run benchmark:workflow` misst vier Aufgaben über echte MCP-Verbindungen, jede auf einer eigenen temporären Bibliothek. Gezählt wird mit o200k_base; die Zahlen von `npm run benchmark` (oben) bleiben daneben gültig.

Die Spalten: *Liste* = Tool-Liste, *Aufrufe* = vom Agenten geschriebene Tool-Aufrufe, *Antworten* = Antworten des Servers. Stand 2026-12-15.

| Aufgabe | Vergleich | Liste | Aufrufe | Antworten | Gesamt | Ersparnis | ohne Liste | Calls |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Komplexes Einzelmodell: Marktkarren aus 9 Komponenten, prüfen, speichern | kompakt (describe, batch mit vollem Rezept, validate) | 2.097 | 881 | 186 | 3.164 | | | 3 |
| | ultra (help, `model` mit Script, check, save) | 263 | 258 | 1.211 | 1.732 | **−45,3 %** | +37,7 % | 2 |
| Überarbeitung: Räder +20 %, wieder auf den Boden, prüfen, neue Revision | kompakt (describe, batch mit 3 geänderten Teilen, validate) | 2.097 | 394 | 1.024 | 3.515 | | | 3 |
| | ultra (help, `model` mit `scale wheels 1.2; align wheels ground`) | 263 | 85 | 403 | 751 | **−78,6 %** | −65,6 % | 2 |
| Asset-Pack: 6 verschiedene Props, jedes prüfen, ein Laufzeitpaket | kompakt (describe, batch, 6 × validate, export) | 2.097 | 2.858 | 646 | 5.601 | | | 9 |
| | ultra (help, 6 × `model`, export per Tag) | 263 | 969 | 2.286 | 3.518 | **−37,2 %** | −7,1 % | 8 |
| Szene: anlegen, 12 Instanzen platzieren, prüfen | Standardmodus (44 Tools) | 10.433 | 607 | 361 | 11.401 | | | 3 |
| | ultra | 263 | 650 | 572 | 1.485 | **−87,0 %** | +26,2 % | 4 |

Zur Einordnung:

- Die Ultra-Antworten enthalten jedes Mal die `help`-Dokumentation für `model` und Forma Script. Sie macht beim Einzelmodell den Großteil der 1.211 Antwort-Tokens aus. Auf einer Verbindung wird sie nur einmal gesendet. Wer mehrere Aufgaben nacheinander erledigt, zahlt sie einmal. Deshalb liegen das Einzelmodell und die Szene ohne Tool-Liste über dem Vergleich.
- Den größten Vorteil bringen Überarbeitungen: Der Agent schreibt zwei semantische Befehle statt geänderter Bauteile und liest eine Delta-Antwort statt des Rezepts.
- Beim Asset-Pack ist das kompakte Rezept-Patch schon dicht. Script spart vor allem bei den Aufrufen (−66 %). Die Ultra-Antworten sind länger, weil jede Prüfung alle drei LODs und die Dreiecksbudgets meldet.
- Die Bestandsmessung `npm run benchmark` ergibt mit 0.6.0 für die 20 Kisten 8.447 → 2.169 Tokens (−74,3 %). Die Ultra-Tool-Liste ist durch die neuen Ops von 204 auf 263 Tokens gewachsen. Der Standardmodus listet jetzt 44 Tools (10.433 Tokens); `core` und `compact` sind unverändert.

**Claude-Token und Kosten.** Mit Zugangsdaten zählt der Benchmark jede Aufgabe zusätzlich mit `messages.countTokens` des Anthropic SDK. Der Rahmen der Zählanfrage wird abgezogen. Daraus rechnet er US$:

- Tool-Liste und Antworten zählen als Eingabe-Tokens.
- Die Tool-Aufrufe zählen als Ausgabe-Tokens.
- Prompt-Caching und das Denken des Modells sind nicht berücksichtigt.

Das Modell wählt `--claude-model` (Standard `claude-opus-5-5`, $4 / $20 je Million Tokens). Ohne Zugangsdaten steht in der Ausgabe `claude: null` mit einem Hinweis, und es werden nur die o200k-Zahlen berichtet. Anmelden mit `ant auth login` oder `ANTHROPIC_API_KEY` setzen.

## Terrain

19 Terrain-Operationen verwenden dieselbe Weltrevision wie die World-Operationen. Die Ultra-Beschreibung gruppiert Namen unter gemeinsamen Präfixen. `terrain_{outline,sample}` steht für `terrain_outline` und `terrain_sample`. Nutze `terrain_batch` mit `expectedRevision` für mehrere Schritte und lade nur benötigte Bilder oder Punkthöhen. [Beispiele und Export](TERRAIN.md).

## Import von Three.js-Maps

`world_import_preview`, `world_import`, `world_import_report`, `world_import_mapping`, `world_reimport`, `world_compare`, `world_dependencies` und `world_verify_export` lesen ein `forma.capture`-JSON (Pfad oder Dokument) und führen selbst keinen Spielcode aus. Die Aufnahme entsteht getrennt mit `npm run capture` in einem isolierten Prozess. Antworten sind kompakt (Zählungen, erste Zeilen, Seiten mit `offset`). [Ablauf, Regeln und Beispiele](IMPORT.md).


## Game Bridge

Zehn Ops verbinden Weltrevisionen mit registrierten Spielen: `game_register`, `game_list`, `game_status`, `game_dependencies`, `game_diff`, `game_sync`, `game_validate`, `game_preview` (nur MCP), `game_rollback`, `game_watch`. `project` ist optional (aktives Projekt). Ablauf, Konflikte, Rollback und Live Sync: [GAME-BRIDGE.md](GAME-BRIDGE.md).

```jsonl
{"op":"game_status","a":{}}
{"op":"world_edit","a":{"id":"sh-frostwerk","expectedRevision":5,"edits":[{"op":"update","coll":"props","id":"mast-1x2ukt","patch":{"yaw":0.6}}]}}
{"op":"game_diff","a":{"map":"frostwerk"}}
{"op":"game_sync","a":{"map":"frostwerk","expectedPinned":5}}
{"op":"game_rollback","a":{"map":"frostwerk"}}
```

Tokens je Schritt (`npm run benchmark:game`): Status 123, Prop-Änderung mit Diff 87, Sync 75, Validierung 42 Antwort-Tokens.
