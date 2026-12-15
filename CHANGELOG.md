# Changelog

## 0.4.0 · 2026-12-15 · Runtime & AI Efficiency

Abwärtskompatibel: Bestehende IDs, Revisionen, CLI-Befehle und MCP-Tools bleiben gültig. Bestehende Asset-Revisionen wurden nicht verändert, das Racing Game ebenfalls nicht.

### Aliase

- Eindeutige lesbare Namen (`sole-scooter`) zusätzlich zur UUID. Sie werden in den Metadaten gespeichert und erzeugen keine neue Revision.
- Gültig in Editor-Suche (auch `alias:`), CLI, MCP, allen Registry-Ops, Szenen- und Cluster-Referenzen und im Laufzeitpaket. Gespeicherte Dokumente behalten die UUID.
- Inspector → Metadata → Alias, mit Vorschlag aus dem Namen und Prüfung direkt am Feld.

### Runtime-API

- `forma-runtime.js`: `createForma(scene, manifest)`, `spawn`, `move`, `remove`, `update`, `dispose`, `stats`.
- Jede GLB wird einmal geladen. Pro Asset-Revision gibt es ein InstancedMesh je LOD, über `batchLevels` aus `runtime.js`; dort ist neu die Option `capacity` hinzugekommen.
- Op `runtime_export` schreibt ein eigenständiges Paket: `forma.json`, die GLBs je Detailstufe und die beiden Skripte.

### Prop-Cluster

- Revisionierte Gruppen aus Asset-Referenzen mit relativer Transformation (`library/clusters/`). Ops `cluster_save`, `cluster_get`, `cluster_list`.
- Scene-Workspace: mehrere Instanzen auswählen → „Save as cluster".
- `forma.spawn("cafe-corner", pos)` platziert den ganzen Cluster.

### Kompakter MCP-Modus

- `FORMA_MCP_TOOLS=compact` (oder `FORMA_MCP_COMPACT=1`) liefert minimale Antworten. `detail: true` gibt bei jedem Tool die volle Antwort.
- `assets_batch`: mehrere Assets anlegen und per Delta ändern (Farbslots, Bauteile nach ID), alles oder nichts.
- Messung an derselben Aufgabe: 7.376 → 2.756 Tokens, 10 → 5 Aufrufe.

### Demo und Tests

- `demo/runtime/`: Three.js-Szene mit 175 Props und drei Clustern, nur über die Runtime-API. Befehle `npm run demo`, `npm run demo:build` und `npm run test:demo`.
- 7 neue Unit-Tests (65 insgesamt).

## 0.3.0 · 2026-12-15 · Forma Studio Major Upgrade

Abwärtskompatibel: bestehende Rezepte, Revisionen, Asset-IDs, CLI-Befehle und die sechs MCP-Tools funktionieren unverändert. Alle neuen Rezeptfelder sind optional. Das Quellspiel (../racing, .racing/) wurde nicht verändert.

### Oberfläche

- Neue Shell mit fünf Workspaces (Library, Model, Variants, Quality, Scene), Tabs für mehrere offene Assets mit eigenem Undo-Verlauf, verstellbaren Seitenleisten, Zen-Modus, Statusleiste mit Kennzahlen und Budgetauslastung.
- Befehlspalette (Ctrl+K), Kürzelübersicht (Shift+?), Einstellungen (Ctrl+,). Kürzel in [docs/SHORTCUTS.md](docs/SHORTCUTS.md).
- Geprüft bei 1280×720, 1440×900, 1920×1080 und 2560×1440.

### Library

- Virtualisierte Raster- und Listenansicht, Filter (Status, Typ, Strecke, Tag, Kategorie), Feldsuche (`tag:`, `status:`, `track:`, `type:`, `tris:`, `id:`), Sortierung, Kachelgröße.
- Metadaten getrennt von Revisionen: Status, Tags, Beschreibung, Favoriten, Quelle, Strecke, Typ, Budget je Asset, Freigabe einer konkreten Revision.
- Collections, manuell oder regelbasiert, verschachtelt, Drag & Drop.
- Mehrfachauswahl mit Stapelaktionen: IDs kopieren, Tags, Collection, Export, Archivieren und Wiederherstellen.
- Versionsverlauf mit Rezeptvergleich, Wiederherstellen als neue Revision und Freigabe.
- Speichern mit Revisionskonflikt-Erkennung.
- Entwurfssicherung und Wiederherstellung nach Absturz, je Fenster getrennt.

### Model

- Gizmo für Verschieben, Drehen, Skalieren im lokalen oder globalen Raum, gemeinsamer oder individueller Pivot, ein Undo-Schritt je Zug.
- Auswahl im Viewport und Outliner, Rechteckauswahl, Kontextmenü.
- Outliner mit Gruppen, Sperren, Ausblenden, Isolieren, Umbenennen, Drag & Drop.
- Snapping auf Raster, Winkel, Skalierung, Ecken, Kanten, Oberflächen, Boden und Bounding-Box-Punkte.
- Werkzeuge: Duplizieren, Gruppieren, Ausrichten und Verteilen, Array, Spiegeln je Achse, Bevel-Segmente, Maßband, Material-Pipette, Explosionsansicht.
- Ansichtsmodi und Overlays (Wireframe, Raster, Bounding Boxes).
- Stabile Bauteil-IDs und Dreiecksbereiche je Teil, auch im zusammengeführten Mesh.

### Variants (neu)

- 4 bis 16 deterministische Varianten mit Stärke, Seed, Sperren und Presets. Ähnliche Varianten erzeugen, vergleichen, öffnen, speichern.

### Quality

- Audit mit 19 Prüfungen (exakt und heuristisch gekennzeichnet), läuft im Web Worker. Hervorhebung betroffener Teile.
- Zentrale Budgets je Asset-Klasse, aus den Referenzmodellen abgeleitet ([docs/QUALITY.md](docs/QUALITY.md)).
- LOD Inspector mit Abstand, automatischer Stufenwahl und Silhouettenvergleich.
- Vergleich von bis zu vier Ständen, nebeneinander, geteilt oder überlagert.
- Bericht als JSON und HTML.

### Scene (neu)

- Szenen-Editor mit Drag & Drop aus der Bibliothek, Gizmo, Snapping, Ebenen, Gruppen, Pfad- und Streuregeln, Ausschlusszonen, Kameras, Kamerafahrt, Umgebung.
- Asset-Referenzen auf neueste, feste oder freigegebene Revision.
- Validierung, Export als JSON, Szenen-GLB mit Instancing und ZIP-Laufzeitpaket.
- `runtime.js`: `batchLevels` mit optionalem Frustum-Culling, Bounding Sphere und Überblendung.

### Agenten

- 16 neue Operationen in CLI und MCP: `assets_list`, `assets_history`, `assets_diff`, `assets_compare`, `assets_audit`, `assets_revise`, `assets_approve`, `assets_collection`, `assets_variations`, `assets_batch_preview`, `assets_batch_export`, `scene_create`, `scene_edit`, `scene_validate`, `scene_preview`, `scene_export`.
- Eine gemeinsame Operations-Registry für Browser, CLI und MCP.
- Strukturierte Fehler mit stabilem Code, Exit-Code 2 bei Konflikt, `dryRun`, Paginierung, Feldauswahl, Kurz- und Detailmodus.
- `FORMA_MCP_TOOLS` begrenzt die Tool-Liste. `FORMA_LIBRARY`, `FORMA_SCENES` und `FORMA_OUTPUT` lenken die Ablage um.
- Benchmark misst alle Tools ([docs/MCP.md](docs/MCP.md)).

### Tests

- 58 Unit-Tests (vorher 23).
- `check.mjs` und `lab-check.mjs` starten jetzt einen eigenen Server mit Bibliothekskopie und ändern die echte Bibliothek nicht mehr.
- Neu: `npm run test:e2e` (17 Abläufe), `npm run test:visual` (vier Auflösungen), `npm run test:perf` (1.000 Assets).

### Geändert

- `main.tsx` ist nur noch der Einstieg. Der Editor liegt unter `src/editor/`, `src/library/`, `src/modeling/`, `src/quality/`, `src/variants/`, `src/scenes/`, gemeinsame Logik unter `src/core/` und `src/agents/`.
- Variants, Quality und Scene werden erst bei Bedarf geladen.
- Das Namensfeld im Speichern-Dialog ist jetzt mit „Save as name" beschriftet, damit es sich vom Feld „Asset name" im Inspector unterscheidet.
