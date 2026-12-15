# Prozedurale Generatoren (Geometry Nodes)

Ein Generator ist ein Node-Graph im Format `forma.graph`. Er erzeugt aus Parametern und einem Seed ein normales Forma-Rezept (`kind: "assembly"`, höchstens 48 Bauteile, höchstens 256 Kopien). Der Node-Editor im Studio (Workspace **Generators**, `Alt+6`) und die Agenten-Ops (`graph_*`) arbeiten auf demselben Dokument und mit demselben Auswerter (`src/nodes/`). Was im Editor entsteht, kann ein Agent über MCP weiterbearbeiten, und umgekehrt.

## Format

```json
{
  "format": "forma.graph",
  "name": "building.townhouse",
  "version": 1,
  "label": "Stadthaus",
  "category": "building",
  "params": [
    { "id": "floors", "type": "int", "default": 3, "min": 1, "max": 8, "label": "Stockwerke", "group": "Form" },
    { "id": "roof", "type": "enum", "default": "gable", "options": ["gable", "hip", "flat"] }
  ],
  "rules": [
    { "if": "floors >= 6", "set": "roof", "to": "'flat'", "note": "Hohe Häuser bekommen ein Flachdach" },
    { "clamp": "bays", "max": "floor(40 / floors)" }
  ],
  "nodes": [
    { "id": "mass", "type": "building_mass", "in": { "floors": "=floors", "width": "=width" }, "xy": [40, 60] },
    { "id": "out", "type": "output", "in": { "geo": [{ "node": "mass" }, { "node": "roof", "out": "geo" }] } }
  ],
  "output": "out"
}
```

- **Eingänge** sind ein Literal, ein Ausdruck `"=expr"` (Vektoren: `"=a, b, c"`), ein Link `{ "node": "id", "out": "port" }` oder bei Multi-Eingängen (`join`, `output`) eine Liste von Links.
- **Ausdrücke** kennen Zahlen, Strings, `true/false`, `pi`, alle Parameter und `seed`, `+ - * / % ^`, Vergleiche, `&& || !`, `?:` sowie `min max clamp floor ceil round abs sqrt sin cos tan atan2 lerp pow sign` und `rand(k)` (deterministisch aus dem Seed). Kein Zugriff auf Eigenschaften oder Host-Funktionen.
- **Regeln** laufen der Reihe nach vor der Auswertung: `set` (optional mit `if`) oder `clamp` mit `min`/`max`. So bleiben Varianten konstruktiv stimmig, z. B. passt die Fensteranzahl zur Breite oder ein Hochhaus erhält kein Satteldach. Jede ausgelöste Regel steht im Ergebnis unter `rules` (alter und neuer Wert, Notiz).
- **Seed** 0–99999 (Standard 42). Gleicher Seed und gleiche Parameter ergeben dasselbe Rezept.
- **Farben**: Die Parameter `c0`, `c1`, `c2` überschreiben die drei Farbslots des Rezepts. Nodes verwenden Slot-Nummern, damit Farbvarianten wie bisher funktionieren.
- **Gruppen**: Jeder geometrieerzeugende Node legt seine Teile in eine eigene Gruppe (Name = Label des Nodes). Bauteil-IDs lauten `<node>-<teil>`. Damit bleibt das Ergebnis im Modell-Workspace editierbar.
- **Budget**: Mehr als 48 Teile ergeben einen `BUDGET`-Fehler mit den größten Nodes. Die Gebäude-Nodes haben eigene Eingänge `budget` und `copies` und lassen Details in fester Reihenfolge weg (Sturz, Läden, Sprossen, Seitenfassaden, Rückseite). Das steht in `notes`.

## Node-Typen

`graph_nodes` liefert die aktuelle Liste mit Signaturen. Kategorien:

| Kategorie | Nodes |
| --- | --- |
| Eingaben, Mathe | `value`, `vector`, `random`, `math` |
| Grundkörper | `box`, `cylinder`, `cone`, `sphere`, `tube`, `lathe`, `extrude` |
| Geometrie | `join`, `transform`, `array`, `radial`, `mirror`, `recolor`, `switch`, `ground`, `bounds` |
| Punkte | `points_line`, `points_grid`, `points_circle`, `points_scatter`, `instance` |
| Komponenten | `component` (eingebaute und gespeicherte Komponenten), `subgraph` (anderer Generator, offene Eingänge = Parameter) |
| Gebäude | `building_mass` (Stockwerke, Gesimse, Ecken), `building_windows` (Rahmen, Glas, Bank, Sturz, Sprossen, Läden), `building_balconies`, `building_shop` (Schaufenster, Tür, Schild, Markise), `building_roof` (Sattel, Walm, Flach mit Attika, Rinnen, Schornstein) |
| Fahrzeuge | `vehicle_body` (Limousine, Schrägheck, Van, Pickup, Kart), `vehicle_wheels`, `vehicle_interior`, `vehicle_attach` (Dachträger, Spoiler, Rammschutz, Leiter, Lichtleiste, Anhängerkupplung) |
| Vegetation | `veg_tree` (Laub, Nadel, Palme, Birke), `veg_bush`, `veg_flowers`, `veg_grass`, `veg_rock` |
| Infrastruktur | `infra_sidewalk`, `infra_guardrail`, `infra_fence`, `infra_bridge`, `infra_powerline` |
| Details | `detail_frame`, `detail_fasteners`, `detail_joints`, `detail_cladding`, `detail_bevel` |

Detail-Nodes arbeiten auf einer Fläche eines Quaders (`face`: front, back, left, right, top) und setzen Rahmen, Schrauben, Fugen und Verkleidungen passend auf die Konstruktion.

## Eingebaute Generatoren

Schreibgeschützt (`source: "builtin"`). Zum Ändern unter neuem Namen speichern (Fork mit `basedOn`).

| Name | Label | Wichtige Parameter |
| --- | --- | --- |
| `building.townhouse` | Stadthaus | width, depth, floors, bays, shop, balconies, roof, chimney, shutters |
| `building.block` | Wohnblock | width, depth, floors, bays, balconies, rail |
| `vehicle.car` | Auto | type, length, width, height, wheelR, spokes, open, roofrack, rear, bullbar |
| `vehicle.kart` | Kart | length, width, wheelR, spoiler |
| `vegetation.tree` | Baum | type, height, crown, trunk, lean, clusters |
| `vegetation.bed` | Beet | w, d, bushes, flowers, kind, rocks |
| `vegetation.rocks` | Felsgruppe | size, flat, pieces, kind, moss |
| `infra.sidewalk` | Gehweg | length, width, tile, rows, bollards |
| `infra.guardrail` | Leitplanke | length, spacing, height, ends |
| `infra.fence` | Zaun | length, height, postGap, style |
| `infra.bridge` | Brücke | span, width, height, piers, railing, markings |
| `infra.powerline` | Stromleitung | length, poles, height, cables, sag, kind |
| `detail.panel` | Technikkasten | w, h, d, boards, bolts |

## Speichern, Versionen und Teilen

- Lokale Generatoren liegen in `library/generators/<name>.<version>.json` (bzw. unter `FORMA_LIBRARY`). Jede Version ist unveränderlich; `graph_save` legt immer eine neue an. `expectedVersion` schützt vor gleichzeitigen Änderungen (`0` = neu, sonst `CONFLICT`).
- **Projektübergreifend teilen**: `FORMA_GENERATOR_PATH` nimmt eine durch `;` (Windows) bzw. `:` getrennte Liste von Ordnern mit `<name>.<version>.json`. Diese Generatoren erscheinen mit `source: "shared"` und sind nur lesbar. Export einer Datei mit `graph_get { name, out: "pfad.json" }`, Import mit `graph_save { file: "pfad.json" }`.
- Namen der eingebauten Generatoren sind reserviert.
- Ein mit `graph_run { save }` erzeugtes Asset ist ein **Entwurf** (Status Draft). Die Metadaten halten die Quelle fest (`generator:<name>@<version> seed=… parameter…`). Für die Freigabe gelten die Vorgaben aus AGENTS.md: gestalterische Überarbeitung, Prüfung in der Studio-Vorschau, Audit und LODs, Speichern mit Basisrevision.

## Ops (MCP, CLI, Browser-API)

| Op | Zweck |
| --- | --- |
| `graph_nodes` | Node-Katalog. Standard eine Zeile je Typ `typ(eingang:typ=standard …) -> ausgänge: doc`; `cat` filtert, `detail: true` liefert alle Socket-Angaben. |
| `graph_list` | Eingebaute, lokale und geteilte Generatoren (neueste Version, Versionen, Anzahl Parameter und Nodes). Filter `category`, `query`. |
| `graph_get` | Einen Generator lesen (`name`, `version`), `out` schreibt ihn als Datei. |
| `graph_edit` | Kleine Änderungen anwenden und prüfen: `add`, `remove`, `set`, `link` (`"a.out"` → `"b.in"`, `append`), `unlink`, `rename`, `move`, `param`, `unparam`, `rule`, `unrule`, `output`, `meta`. `new: {name}` beginnt einen leeren Graphen. `run: true` wertet gleich aus (Teile, Dreiecke, Maße, Regeln, Hinweise). Speichert nie. |
| `graph_run` | Auswerten mit `params` und `seed`. Antwort: Parameter nach den Regeln, ausgelöste Regeln, Hinweise, Teile je Node, Dreiecke, Maße, Rezept (`recipe: false` lässt es weg). `variants: n` liefert n Seeds als Zusammenfassung (`recipes: true` mit Rezepten). `save: {name?, id?, base?, tags?}` speichert als neues Asset oder als Revision. |
| `graph_save` | Neue Version speichern (`graph` oder `file`), `name` für einen Fork, `expectedVersion`, `dryRun`. |

Beispiel mit wenig Kontext:

```bash
npm run studio -- graph_run '{"name":"building.townhouse","params":{"floors":5,"shop":true},"seed":7,"recipe":false}'
npm run studio -- graph_edit '{"new":{"name":"my.post"},"edits":[{"op":"param","param":{"id":"h","type":"number","default":2,"min":1,"max":4}},{"op":"add","type":"cylinder","id":"pole","in":{"h":"=h"}},{"op":"link","from":"pole","to":"out.geo"}],"run":true}'
```

## Node-Editor

- Links die Generatorliste und die Node-Palette mit Suche, in der Mitte die Fläche, rechts Vorschau (Studio-Licht und -Material), Parameter, Regeln und der Inspector des gewählten Nodes.
- Ziehen verschiebt Nodes. Ausgang auf Eingang ziehen verbindet (bei Multi-Eingängen wird ergänzt). Alt-Klick auf einen Eingang löst die Verbindung. Entf löscht, Strg+Z/Strg+Y machen rückgängig bzw. wiederholen, Mausrad zoomt.
- Der Inspector zeigt jeden Eingang als Wert, Ausdruck oder Link. ✦ macht einen Eingang zu einem Parameter.
- Die Vorschau aktualisiert sich nach jeder Änderung. Die Teile des gewählten Nodes werden markiert. Unter der Vorschau stehen Teile (von 48), Dreiecke und Maße. **Varianten** zeigt sechs Seeds, ein Klick übernimmt den Seed. **Im Modell öffnen** übergibt das Rezept an den Modell-Workspace, **Als Asset** speichert einen Entwurf.
- **Generator speichern** legt eine neue Version an. Eingebaute Generatoren werden dabei unter einem neuen Namen gespeichert.

## Gelände

Die Nodes `terrain_project` und `terrain_sample` nutzen ein lokales Generatorfeld. Verbinde einen Punkteausgang mit `terrain_project.pts` und dessen Ergebnis mit einem Instanz-Node. Y bleibt als Abstand zur Oberfläche erhalten. Über `maxSlope` lassen sich zu steile Positionen ausschließen. [Abgrenzung zur Weltabfrage](TERRAIN.md).
