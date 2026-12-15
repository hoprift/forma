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

Nur im Browser: `library_state`, `assets_meta`, `budgets`, `scene_list`, `scene_get`, `scene_save`.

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

## Konflikte und Dry Run

Schreibende Operationen verlangen die Revision bzw. den ETag, auf dem die Änderung beruht. Ist inzwischen eine neuere Revision gespeichert (Editor, anderer Agent), antwortet die Operation mit `CONFLICT` und schreibt nichts. Revisionsdateien werden mit dem Flag `wx` angelegt und nie überschrieben. `dryRun: true` validiert und liefert das Ergebnis ohne Schreibzugriff.

## Token-Messung

`npm run benchmark` misst mit o200k_base nur die serialisierten MCP-Nutzlasten. Systemanweisungen, Bilder und modellinterne Verarbeitung sind nicht enthalten. Stand 2026-12-15:

| Messung | Tokens |
| --- | --- |
| Tool-Liste, alle 27 Tools | 6.077 |
| Tool-Liste, `FORMA_MCP_TOOLS=core` (6 Tools, wie bisher) | 1.043 |
| Tool-Liste, `FORMA_MCP_TOOLS=compact` (9 Tools) | 2.038 |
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
| Tool-Liste | 6.077 | 2.038 |
| Anfragen und Antworten | 1.299 | 718 |
| Gesamt | 7.376 | 2.756 (−63 %) |
| Ohne Tool-Liste | | −45 % |

Die Antworten enthalten zufällige UUIDs, deshalb schwanken die Zahlen zwischen Läufen um wenige Tokens. Mit `FORMA_MCP_TOOLS=core` wäre die Tool-Liste vorher 1.043 Tokens, dort fehlt aber `assets_revise`: Die Aufgabe ließe sich nur durch fünf weitere neue Assets statt zweier Revisionen lösen.
