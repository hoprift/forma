# Qualitätsprüfung

Der Audit (`src/quality/checks.ts`, `src/quality/audit.ts`) ist reine Geometrie ohne WebGL. Er läuft im Quality-Workspace in einem Web Worker sowie in CLI und MCP (`assets_audit`). Das Ergebnis ist in allen drei Fällen identisch.

## Budgets

Zentral in `src/core/budgets.ts`. Genutzt von Statusleiste, Quality-Workspace, CLI, MCP und Export. Budgets erzeugen nur Warnungen und blockieren nie das Speichern bestehender Assets. Ein bei `validate` oder `export` ausdrücklich übergebenes Budget behält seine bisherige Wirkung (Abbruch bei Überschreitung).

Herleitung, gemessen am 2026-12-15 mit `build` und den Detailstufen:

- Referenzen LOD 0 in Dreiecken: Market Stall 6.796, Park Bench 228, Street Lamp 404, Sole Scooter v2 1.276, Rio Fruit Crate v2 1.048, Sole Piazza Lamp v2 768, Palme 544, Eiche 330, Tanne 106, Sakura 330.
- LOD-0-Budget = 1,5 × größte Referenz der Klasse, auf 250 aufgerundet.
- LOD 1 = 60 %, LOD 2 = 25 % von LOD 0 (gemessene Vereinfachung: 54 % und 22 %).

| Klasse | Referenz | LOD 0 | LOD 1 | LOD 2 | Draw Calls | Materialien |
| --- | --- | --- | --- | --- | --- | --- |
| Small Props | Sole Scooter v2 / Rio Fruit Crate v2 | 2.000 | 1.200 | 500 | 1 | 1 |
| Medium Props | Sole Piazza Lamp v2 / Street Lamp / Park Bench | 1.250 | 750 | 350 | 1 | 1 |
| Large Props | Market Stall | 10.250 | 6.150 | 2.600 | 1 | 1 |
| Vehicles | Sole Scooter v2 | 2.000 | 1.200 | 500 | 1 | 1 |
| Architecture | Market Stall | 10.250 | 6.150 | 2.600 | 1 | 1 |
| Vegetation | Palmengenerator | 1.000 | 600 | 250 | 1 | 1 |
| Hero Assets | 2 × Market Stall | 20.500 | 12.300 | 5.150 | 1 | 1 |

Die Klasse kommt aus den Metadaten (`assetType`). Fehlt sie, wird sie aus Generator, Name und Abmessungen abgeleitet: schlanke, hohe Objekte zählen mit 60 % ihrer Höhe. Ein Budget je Asset lässt sich im Quality-Workspace oder über `assets_meta` (`budget`) setzen.

## Prüfungen

„Heuristisch" bedeutet, dass der Befund ein Hinweis ist. Absichtlich getrennte, überlappende oder offene Teile sind in Low-Poly-Bausätzen üblich und werden deshalb höchstens als Info oder Warnung gemeldet.

| ID | Prüfung | Schwere | Art |
| --- | --- | --- | --- |
| `finite` | NaN und Infinity in Positionen und Normalen | Fehler | exakt |
| `bounds` | Bounding Box, Abmessungen plausibel | Info / Fehler | exakt |
| `triangles`, `vertices` | Dreiecke, Vertices (eindeutig) | Info | exakt |
| `drawcalls`, `materials` | Ein zusammengeführtes Mesh, ein Vertexfarben-Material | Info | exakt |
| `budget` | Dreiecksbudget je LOD | Warnung | exakt |
| `ground` | Bodenkontakt (Unterkante auf y = 0) | Warnung | exakt |
| `pivot` | Ursprung mittig auf der Unterseite | Warnung | exakt |
| `degenerate` | Degenerierte Dreiecke (Fläche nahe 0) | Warnung | exakt |
| `duplicates` | Deckungsgleiche Dreiecke | Warnung | exakt |
| `normals` | Fehlende oder ungültige Normalen | Warnung | exakt |
| `zfighting` | Koplanare überlappende Flächen verschiedener Teile | Warnung | heuristisch |
| `interior` | Verdeckte Innenflächen | Info | heuristisch |
| `overlap` | Sichtbare Durchdringung von Teilen | Info | heuristisch |
| `floating` | Teile ohne Kontakt zu anderen Teilen oder zum Boden | Warnung | heuristisch |
| `components` | Nicht verbundene Komponenten | Info | exakt |
| `manifold` | Nicht-mannigfaltige Kanten | Warnung | exakt |
| `stale` | Vertex-Änderungen ohne passenden Punkt nach Generatoränderung | Warnung | exakt |

Befunde nennen die betroffenen Bauteil-IDs (Basisgeometrie heißt `base`) und eine Stichprobe von Dreiecken. Im Quality-Workspace hebt ein Klick auf den Befund diese Stellen im Viewport hervor.

Zusätzlich exportiert der Audit jede Detailstufe als GLB, lädt sie wieder und vergleicht Dreiecks- und Vertexanzahl (GLB-Rückimport).

## Quality-Workspace

- **Audit**: Ergebnis, LOD-Tabelle mit Budgetauslastung, Klassifizierung, Befunde mit Hervorhebung.
- **LOD Inspector**: LOD 0–2 nebeneinander oder einzeln, Abstandsschieber mit automatischer Stufenwahl (Schwellen 24, 65, 210 m wie in `runtime.js`), Silhouettenvergleich zur LOD-0-Kontur.
- **Compare**: Bis zu vier Stände (Ausgangsstand, aktueller Entwurf, Revisionen, Referenzmodelle, LODs) nebeneinander, als Split mit Schieber oder als Overlay (Ghost oder Wireframe), mit gemeinsamer Kamera, wahlweise gleichem physischem Maßstab und Kennzahlen.
- **Monte Sole**: Fernansicht am Streckenrand im vorgesehenen Abstand.
- **Report**: HTML-Vorschau, Export als JSON und HTML.

## Ablauf nach AGENTS.md

1. Entwurf im Model-Workspace mit der Studio-Beleuchtung prüfen. Im Compare-Tab gegen Market Stall, Park Bench, Street Lamp bzw. die zweiten Versionen von Sole Scooter, Rio Fruit Crate und Sole Piazza Lamp stellen.
2. Audit: Fehler beheben, Warnungen klären, LOD-Tabelle und Budget prüfen.
3. LOD Inspector und Monte Sole für die Fernansicht. GLB-Rückimport im Audit kontrollieren.
4. Mit Save und der erwarteten Basisrevision speichern. Nach der Sichtprüfung die Revision freigeben (`assets_approve` bzw. Status Approved). Quelle, Version, ID, Detailstufen und Abweichungen in den Metadaten (`source`, `description`) festhalten.

## Automatisierte Tests

| Befehl | Inhalt |
| --- | --- |
| `npm test` | Unit-Tests: Geometrie, GLB-Rückimport, Versionierung, Budgets, Audit, LOD, Varianten, Szenen, MCP-Katalog |
| `npm run build` | Typprüfung und Frontend-Build |
| `node check.mjs` | Browser-Grundablauf mit isolierter Bibliothek (Port 5191) |
| `node lab-check.mjs` | Quality, LOD, Monte Sole, Suche, Vertex, ZIP (Port 5192) |
| `npm run test:e2e` | 17 Playwright-Abläufe im echten Editor (Port 5193) |
| `npm run test:visual` | Screenshots aller Workspaces bei 1280×720, 1440×900, 1920×1080, 2560×1440 mit Layoutprüfung (Port 5194) |
| `npm run test:perf` | Bibliothek mit 1.000 Assets: Laden, Suche, Scrollen (Port 5195) |
| `npm run benchmark` | Token-Messung der MCP-Nutzlasten |

Alle Browsertests starten einen eigenen Dev-Server mit einer Kopie von `library/` in einem temporären Ordner und ändern die echte Bibliothek nicht. `FORMA_CHECK_URL` richtet sie stattdessen auf einen laufenden Server, der ebenfalls eine Testbibliothek verwenden muss.
