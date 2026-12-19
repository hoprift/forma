# Studio mit projektgebundenen Welten, Props, Terrain und Texturen

Im Forma-Verzeichnis erzeugt dieser Befehl [das Beispiel](../tools/studio-targets.ts) mit temporären Bibliotheken und temporärem Weltspeicher.

```powershell
node_modules/.bin/tsx tools/export-studio-targets.ts
```

Das Paket bleibt unter `output/studio-targets/`. Ein erneuter Lauf ersetzt das dortige Beispielpaket. Im Studio `manifest.json` als Einstieg verwenden. Der Export führt `world_validate` und dann `world_export` mit `kern:true`, `reproducible:true` und Welt `studio_targets` in Revision 1 aus. Die Freigabe ist ein Testdatensatz. Es werden keine Modelle in die echte Bibliothek übernommen.

| Element | Position in Metern | Referenz oder Funktion |
| --- | --- | --- |
| lamp | −4, 0, 0 | Lantern, freigegeben, `11111111-1111-4111-8111-111111111111@1` |
| seat | 4, 0, 0 | Quay Seat, privat, `1e94e2bb-9a87-8991-aec4-f41a9575cdc3@1` |
| spawn | 0, 0, 4 | Startpunkt |
| target_1, target_2, target_3 | x = −3, 0, 3 bei y = 0 und z = −4 | Je ein `goal` mit Triggerbox 1 × 2 × 1 m |

Die Marker stehen in `markers.json`. In `colliders.json` liegen Boden, zwei Prop-Boxen und drei Trigger. Marker haben keine eigene sichtbare Geometrie. Das Paket enthält die private Geometrie und gehört nur in das jeweilige Projekt. Details zum [Kern-Profil](KERN-COMPATIBILITY.md).

## Auflösung im lokalen Node-Prozess

[resolve-prop.ts](../src/library/resolve-prop.ts) ergänzt die Empfehlungen des Modellierworkflows um eine Entscheidung vor der Neuanlage. Es verwendet die Namenssuche aus `assets_search`, die Größenwertung aus `assets_similar` und die Textvektoren aus `asset_embedding` auf einer eingeschränkten Auswahl. Die normalen CLI- und MCP-Operationen behalten ihren bisherigen lokalen Bibliothekszugriff.

```ts
import { loadProp, projectWorldOps, resolveProp } from "./src/library/resolve-prop"
import { preset } from "./catalog"

// Beide Bibliotheksverzeichnisse müssen bereits existieren.
const ctx = { projectId: "alpha", project: "data/alpha/library", shared: "data/shared" }
const result = await resolveProp(ctx, { query: "Laterne", category: "Urban", size: [0.9, 4.77, 1.04] })
if (result.status === "exact") {
    const { id, revision } = result.hit
    const recipe = loadProp(ctx, id, revision).asset
    const ref = { asset: id, mode: "pinned", revision }
}
const seat = await resolveProp(ctx, { query: "Quay Seat" }, () => ({ ...preset("bench"), name: "Quay Seat" }))
const ops = projectWorldOps(ctx)
```

Der Aufrufer legt eine stabile Projekt-ID und zwei getrennte Verzeichnisse fest. Im Projekt zählt die jüngste Revision je ID. Im gemeinsamen Bestand zählt nur `approvedRevision` aus den Metadaten, archivierte Einträge sind ausgeschlossen. Direkte Lesezugriffe laufen über `loadProp`. Für `world_validate.run` und `world_export.run` nach Änderungen jeweils `projectWorldOps(ctx)` neu aufrufen. Diese beiden Operationen verwenden eine Momentaufnahme der sichtbaren Assets und exportieren ohne Vorschau. Die Welt kommt weiterhin aus dem lokalen Forma-Weltspeicher.

| Status | Bedeutung |
| --- | --- |
| `exact` | Eindeutiger Name, Alias, ID oder gespeicherter Auftrag. „Laterne“ und „lantern“ gelten als gleich. |
| `variant` | Eine eindeutige Vorlage benötigt eine andere Hauptfarbe. `color` ist ein HEX-Wert wie `#cc3344` für `colors[0]`. Keine automatische Änderung. |
| `ambiguous` | Mehrere gleichrangige Treffer oder nur Ähnlichkeit. `candidates` zur Auswahl vorlegen. |
| `missing` | Suche erfolgreich und leer, kein Modellierer übergeben. |
| `search_error` | Bibliothek oder Suche fehlerhaft. Ursache prüfen und erneut suchen. |
| `created` | Nur bei leerer Suche mit Modellierer. Geprüfter Projektentwurf mit Prüfbericht in `audit`. |

Treffer in `hit` und `candidates` enthalten `source`, `id`, `revision`, `name` und `reason`. Exakte Treffer gehen vor Farbvarianten. Bei gleicher Qualität hat das Projekt Vorrang. `category` filtert nach Forma-Familie oder Generator. Für die optionalen gemessenen Außenmaße [Breite, Höhe, Tiefe] in Metern gelten höchstens 20 % Abweichung pro Achse und eine Größenwertung von mindestens 0,8.

Der optionale Modellierer liefert ein Rezept ohne eigene Schreibzugriffe. Schema, Abmessungen, Farbe, alle drei Detailstufen und GLB-Rückimport werden vor `save` mit Basisrevision 0 geprüft. Fehler bei Eingabe, Modellierung, Prüfung und Speicherung werden als Ausnahmen weitergegeben. Warnungen stehen im Prüfbericht. Eine visuelle Freigabe bleibt separat. Projekt-ID und normalisierte Anfrage bestimmen die Entwurfs-ID. Eine Wiederholung liefert Revision 1 auch nach späterer Bearbeitung.

## Anschluss an Studio

Für den Mehrbenutzerbetrieb ist [studioProps](../src/library/studio-props.ts) der serverseitige Einstieg. Die obigen lokalen Funktionen, die Datenbankverwaltung und die allgemeinen Forma-Operationen bleiben intern. Die Anwendung stellt `StudioIdentity` bereit. `authenticate` prüft die Sitzung und liefert eine stabile Nutzerkennung oder `null`. `membership` liest die aktuelle Berechtigung aus der Projektverwaltung und liefert `{ subject, projectId, role }` oder `null`. Die Tests verwenden simulierte Sitzungen.

```ts
import { sqliteRevisions } from "./src/library/sqlite-revisions"
import { studioProps, type StudioIdentity } from "./src/library/studio-props"

function connectStudio<Session>(identity: StudioIdentity<Session>, persistentDir: string, shared: string) {
    const admin = sqliteRevisions(persistentDir)
    return studioProps(identity, admin.store, shared)
}

// Einmal bei der Projektanlage mit serverseitig bestimmter, stabiler ID
const admin = sqliteRevisions(persistentDir)
admin.create("alpha")

// Im authentifizierten Request
const openProject = connectStudio(identity, persistentDir, shared)
const project = openProject(session, "alpha")
const result = await project.resolve({ query: "Laterne" })
```

Die Projekt-ID darf 1 bis 96 Zeichen aus ASCII-Buchstaben, Ziffern, Bindestrich und Unterstrich enthalten und muss alphanumerisch beginnen. Berechtigungen werden bei jedem Aufruf geprüft. Ein Handle speichert keine dauerhafte Zugriffserlaubnis. Der Server wählt die Verzeichnisse und den Modellierer. Der Transport sollte interne Fehler ohne Dateipfade an den Client weitergeben.

| Operation | reader | editor |
| --- | --- | --- |
| `resolve(request)`, `load(id, revision?)` | ja | ja |
| `listWorlds()`, `loadWorld(id, revision?)`, `exportWorldKern(id, revision?)` | ja | ja |
| `saveWorld(world, base, terrainRevision?)`, `archiveWorldProps()` | nein | ja |
| `exportKern(world, terrainRevision?)` für ein übergebenes Dokument | ja | ja |
| `getTexture(id)`, `listTextures()`, `loadTerrain(worldId, revision?)` | ja | ja |
| `putTexture(png, name?)`, `saveTerrain(worldId, base, terrain, uploads?)` | nein | ja |
| `resolve(request, model)` mit möglicher Neuanlage | nein | ja |
| `revise(id, base, recipe)` mit Prüfung der privaten Basisrevision | nein | ja |

### Vollständige Weltdokumente

[saveWorld](../src/library/project-worlds.ts) speichert eine vollständige `forma.world` im Projekt. Die Kombination aus Projekt-ID, Welt-ID und Weltrevision identifiziert den Stand. Der Aufrufer gibt die erwartete Basisrevision an. Für eine neue Welt beträgt sie 0. Die nächste Nummer vergibt Forma innerhalb der Schreibtransaktion. Hat ein anderer Nutzer inzwischen gespeichert, schlägt der Schreibvorgang mit `World version conflict` fehl. Den aktuellen Stand laden und die Änderungen zusammenführen.

```ts
import { emptyWorld } from "./src/worlds/schema"

const first = await project.saveWorld(emptyWorld("Hafen", "harbor"), 0)
const current = await project.loadWorld("harbor")
const next = await project.saveWorld({ ...current.world, name: "Nordhafen" }, current.world.revision)
const history = await project.listWorlds()
const original = await project.exportWorldKern("harbor", first.world.revision)
```

- `saveWorld` und `loadWorld` liefern `{ world, subject, at, terrainRevision? }`. Autor und Zeit stammen aus der Sitzung und vom Server. Ohne Revisionsnummer laden und exportieren die Funktionen den jüngsten gespeicherten Stand. `listWorlds` liefert die Metadaten der jüngsten Revision und alle Revisionsnummern je Welt.
- Forma prüft das Weltschema, die verfügbaren Texturen und Kacheln sowie die Platzierungen von Bibliotheksobjekten einschließlich Vegetation und Straßen. Verweise auf `latest` oder `approved` erhalten konkrete Revisionsnummern. Die Eingabe bleibt unverändert. Eingebaute Presets behalten ihren Generatorschlüssel. Bei freigegebenen Bibliotheksobjekten sichert Forma zusätzlich das exakte Rezept in der Projektdatenbank.
- Entwürfe dürfen noch spielerische Validierungsfehler enthalten. `exportWorldKern` lädt die gewünschte Revision, prüft die Welt und liefert das reproduzierbare Kern-Paket im Speicher. `exportKern` bleibt für übergebene Dokumente verfügbar. Studio steuert die Ausgabe des Pakets. Bei fehlenden Projektdaten gibt es keinen Rückgriff auf globale Welt-, Textur- oder Terrainverzeichnisse.
- Ein vorhandenes lokales Weltdokument kann nach Übernahme seiner Abhängigkeiten als neue Projektwelt mit Basis 0 gespeichert werden. Dabei beginnt die projektinterne Historie mit Revision 1. Es findet kein automatischer Import aus globalen Dateien statt.

### Globale Props im Projekt sichern

Beim Speichern einer Welt schreibt Forma jedes verwendete freigegebene Rezept einmal je Projekt, Asset-ID und Revision in `shared_props`. Die Sicherung und die Weltrevision werden gemeinsam übernommen. Das gilt auch für Straßen und Vegetation. Ein späterer Wechsel oder Entzug der Freigabe ändert die gesicherten Daten nicht.

- `exportWorldKern(id, revision)` liest die Referenzen aus der gespeicherten Welt. Sind alle benötigten Revisionen archiviert, funktioniert der Export auch bei nicht erreichbarer globaler Bibliothek. Das Paket enthält die zum Speicherzeitpunkt verwendete Revision. Für einen bytegleichen Neuaufbau müssen auch Generatoren und Exportwerkzeuge gleich bleiben.
- `resolve`, `load`, `revise` und der freie Dokumentexport `exportKern` erhalten keinen Zugriff auf das Archiv. Das gilt auch dann, wenn ein übergebenes Dokument dieselbe ID wie eine gespeicherte Welt hat. Für die Vorschau historischer Welten das gespeicherte Paket verwenden.
- Beim Bearbeiten einer Welt dürfen gesicherte feste Referenzen ihrer Basisrevision erhalten bleiben. Für neue Welten und neu hinzugefügte Referenzen gilt die aktuelle Freigabe. Ein Freigabeentzug löscht keine vorhandenen Projektkopien. Die Archivierung ersetzt keine projektübergreifende Löschfunktion.

Für vorhandene Weltstände aus Format 3 einmal mit Schreibrechten sichern, solange die verwendeten Revisionen noch freigegeben sind.

```ts
const { archived, existing, missing } = await project.archiveWorldProps()
```

Der Aufruf durchsucht alle gespeicherten Weltrevisionen, erzeugt keine neue Weltrevision und kann wiederholt werden. `archived` und `existing` zählen eindeutige Prop-Revisionen. `missing` nennt die nicht mehr verfügbaren oder nicht mehr freigegebenen Referenzen als `id@revision`. Diese Einträge brauchen eine autorisierte Quelle für genau diese Revision. Eine andere Freigabe derselben ID wird nie als Ersatz eingesetzt. Erst bei leerer Liste ist die gesamte Historie unabhängig vom globalen Bestand exportierbar. Danach eine neue Projektsicherung erstellen.

### Terrain und Texturen

Eine Terrainrevision gehört zur Kombination aus Projekt und Welt-ID. Ihre Nummer läuft unabhängig von der Weltrevision. Bei `saveWorld` kann die gewünschte Terrainrevision als drittes Argument angegeben werden. Forma übernimmt das entsprechende Terrain in das Weltdokument und vermerkt zusätzlich seine Revisionsnummer. Der spätere Export über `exportWorldKern` verwendet diesen gespeicherten Stand. Ohne Nummer verwendet Forma das im Weltdokument enthaltene Terrain. Ein Aufruf von `loadTerrain` ohne Nummer liefert den jüngsten Stand.

Das folgende Beispiel verwendet die vorhandenen Typen `World`, `TileStore` und PNG-Bytes aus einem autorisierten Projekt. Es legt die erste Terrainrevision an. Bei weiteren Bearbeitungen ist die geladene Revisionsnummer als Basis erforderlich.

```ts
import { terrainHashes } from "../src/terrain/tiles"

const { texture } = await project.putTexture(png, "Basalt")
const terrain = structuredClone(world.terrain!)
terrain.style = "smooth"
terrain.materials[0].texture = texture.hash
const uploads = new Map<string, Uint8Array>()
for (const hash of terrainHashes(terrain)) {
    if (hash !== texture.hash) uploads.set(hash, tiles.bytes(hash))
}
const saved = await project.saveTerrain(world.id, 0, terrain, uploads)
const loaded = await project.loadTerrain(world.id, saved.revision)
const stored = await project.saveWorld(world, world.revision, loaded.revision)
const pack = await project.exportWorldKern(world.id, stored.world.revision)
```

- `texture.id` ist die SHA-256-ID für Weltmaterialien und `getTexture`. `texture.hash` ist der Forma-Hash für Terrainmaterialien. Identische Daten belegen pro Projekt nur einen Binäreintrag. Der erste Name bleibt bei erneutem Upload erhalten. Andere PNG-Inhalte erhalten neue IDs. Welttexturen sind auf 8192 Pixel pro Achse begrenzt. Für Terrain gelten zusätzlich die vorhandenen Grenzen von 1024 Pixeln und 4 MB.
- `uploads` enthält nur referenzierte Daten. Bereits im Projekt gespeicherte Kacheln und PNGs können entfallen. Auch direkt mit dem Terrain übergebene PNGs bleiben über dessen Revision verfügbar. Für einen Eintrag in der Texturliste ist `putTexture` erforderlich.
- `loaded.blobs` enthält alle referenzierten Binärdaten. Für die Bearbeitung eine frische `TileStore`-Instanz mit `putBytes(hash, bytes)` befüllen. Die Prüfung umfasst Höhen, Malebenen, Masken, Löcher und Terraintexturen. Ein ungültiger Verweis oder eine veraltete Basisrevision verhindert die Übernahme der gesamten Terrainänderung.
- Die SQLite-Datenbank wechselt beim ersten erfolgreichen Schreibzugriff von Version 1, 2 oder 3 auf Version 4. Bestehende Props, Terrainrevisionen und Texturen bleiben erhalten. Andere Speicheradapter stellen über `readWorlds` die Welthistorie, über `readMedia` eine konsistente Sicht und über `write` die transaktionalen Operationen aus [project-media.ts](../src/library/project-media.ts) und [project-worlds.ts](../src/library/project-worlds.ts) bereit.

### Speicherung und gleichzeitige Aufträge

[sqliteRevisions](../src/library/sqlite-revisions.ts) verwendet das eingebaute `node:sqlite` und eine Datei pro Projekt. Getestet mit Node 25.8.1. Das Verzeichnis muss auf einem dauerhaften lokalen Datenträger des Dienstes liegen. Fehlende Projekte werden bei Anfragen nicht automatisch angelegt. Bestehende private Rezeptrevisionen lassen sich bei der Erstanlage mit `admin.create(projectId, listAt(privateDir))` übernehmen. Der Import erwartet eine lückenlose Historie ab Revision 1. Er übernimmt weder Alias-Metadaten noch Freigaben. Der freigegebene Bestand bleibt die separate Forma-Dateibibliothek.

Schreibaufträge desselben Projekts laufen nacheinander. Die Suche erfolgt nach dem Erwerb der SQLite-Schreibsperre. Der nächste Auftrag sieht die gespeicherte Revision. Andere Projekte bleiben unabhängig. Die Wartefrist beträgt standardmäßig 60 Sekunden und ist über das zweite Argument von `sqliteRevisions` konfigurierbar. Nach Ablauf schlägt der Auftrag fehl und kann erneut gesendet werden. Modellierer dürfen keine verschachtelten Schreibaufträge für dasselbe Projekt starten. Der Dienst sollte ihre Laufzeit begrenzen. Vor dem Commit wird die Berechtigung erneut geprüft. Bei Abbruch bleibt die bisherige Historie erhalten.

Für getrennte Server mit unabhängigen Datenträgern implementiert ein gemeinsamer Speicherdienst `RevisionStore`. Dessen `write` muss die Schreibenden projektweit koordinieren, danach aktuell lesen, die Basisrevision prüfen und erst bei erfolgreicher Rückkehr alle Änderungen gemeinsam veröffentlichen. Die Auflösungslogik bleibt gleich.

### Sicherung und Wiederherstellung

```ts
const checksum = admin.backup("alpha", backupFile)
const recovery = sqliteRevisions(emptyRecoveryDir)
recovery.restore("alpha", backupFile, checksum)
```

Sicherungen im Format 4 enthalten alle Welt-, Prop- und Terrainrevisionen des Projekts, archivierte globale Prop-Rezepte, Texturmetadaten und die referenzierten Binärdaten einschließlich PNGs. Sie sind unverschlüsselt und werden vollständig im Arbeitsspeicher erstellt. Sicherungen aus den Versionen 1 bis 3 bleiben lesbar. Das Ziel muss neu sein. Datei geschützt und getrennt vom Projekt ablegen, die zurückgegebene Prüfsumme separat aufbewahren. Wiederherstellung prüft die Prüfsumme, das Format, die Projektzuordnung und die Revisionsfolge. Ein bestehender Projektbestand wird nie überschrieben. Nach Prüfung des wiederhergestellten Bestands kann der Betreiber die Anwendung auf den neuen Speicher umstellen. Zeitplan, Aufbewahrung, externe Ablage und Zugriffsschutz liegen beim Betreiber. Die freigegebene Bibliothek und die Nutzerverwaltung separat sichern.

Der [Inseltest in Studio](STUDIO-ISLAND.md) verbindet Chat, Forma-Projektspeicher, Kern-Vorschau und Versionsverlauf für Marea. Der Kontotest verwendet die Hoprift-Sitzung, die Projektzuordnung der Rust-API und PostgreSQL. Er prüft zwei Konten, gleichzeitige Wiederholung eines Auftrags, Projektkopie, Löschung und Wiederherstellung aus einem Datenbankdump bis zum spielbaren Paket.

## Was über die Inselvorlage hinaus noch fehlt

1. **Backend und Projektlebenszyklus.** Den serverseitigen Einstieg in den Studio-Backendprozess einbinden oder über eine interne Schnittstelle aufrufen. Bei Projektanlage den Speicher genau einmal anlegen und die stabile Studio-Projekt-ID zuordnen. Sitzungsprüfung und aktuelle Projektrollen über `StudioIdentity` liefern. Die allgemeinen Vite-Endpunkte verwenden lokale Verzeichnisse und sind kein Ersatz für diese Zuordnung.
2. **Editor und Agent.** Suche, Modellierung, Weltliste, Speichern, Konfliktbehandlung, PNG- und Kachelübertragung an die Projektmethoden anschließen. Für fehlende Props einen vertrauenswürdigen Modellierer serverseitig bereitstellen. Studio muss Binärdaten übertragen und Fehler wie fehlende Berechtigung und Revisionskonflikte verständlich anzeigen.
3. **Vorschau und Spiel.** Eine Weltrevision auswählen, `exportWorldKern` aufrufen und die Paketdateien projektgebunden an die Laufzeit liefern. Historische Vorschauen mit Markern, Kollisionen, Terrain und Texturen prüfen.
4. **Betrieb und Abnahme.** Einen persistenten Speicherort und die globale Bibliothek konfigurieren. Sicherung, Zugriffsschutz, Aufbewahrung und Wiederherstellung einrichten. Bei mehreren Servern mit getrennten Datenträgern einen gemeinsam koordinierten Speicher verwenden. Vor Freigabe zwei echte Studio-Konten mit unterschiedlichen Projekten, Rechteentzug, parallel bearbeitete Welten und Wiederherstellung bis zum spielbaren Paket testen.

## Tests

`node_modules/.bin/tsx --test tests/resolve-prop.test.ts tests/studio-props.test.ts` prüft Rollen und Widerruf, Isolation, parallele Schreibvorgänge, Wartefrist, Migration, vollständige Welthistorien, Wiederherstellung und den reproduzierbaren Weltexport mit Texturen, Höhenfeld und Löchern. Die Gesamtsuite läuft mit `npm test`.
