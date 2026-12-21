# Bewegungen und Sounds

## Spielbibliothek

Riptide nutzt seit Kern 0.50.0 das Paket `riptide@6` auf Basis von `riptide@5`. Nur `avatar-motion.js` wurde geändert. Kerns `solveTwoBone` berechnet Ellbogen und Knie mit den bisherigen Bewegungszielen, Längen und Streckgrenzen. Die Trefferberechnung des Servers bleibt unverändert.

Die Quellen liegen in `library/media-packs/<id>@<revision>/`. Die Spiele importieren lokale, fest versionierte Exporte über ES-Module. Ein Spielstart braucht keinen laufenden Forma-Server. Vite bündelt die Module und die zugehörigen Audiodateien. Jedes `forma-pack.json` nennt die Quellrevision des Spiels und die SHA-256-Prüfsumme jeder Datei. Die Dateien in den Exportordnern werden beim Sync erzeugt.

| Paket | Ziel | Inhalt |
|---|---|---|
| `riptide@1` | `../shooter/forma-media` | 6 WAVs, Schuss- und Nachladegeräusche, Schritte, Umgebung, Treffer, Avatar mit Fußpfaden und Gelenklöser, Tanz, Waffengesten, Bajonett, Kamera und Partikeleffekte |
| `riptide-motion@1` | `../shooter/forma-motion` | Lobby-Ruhepose, Trainingsmarke, Waffen-, Treffer-, Punkte- und Gruppenanzeigen |
| `apex-rush@4` | `../racing/forma-media` | 17 WAVs, 12 FLACs, 6 OGGs, Motorprofile, Synthese, Fahrtwind, Fahrbahnbeläge, Überholgeräusche, Driftstufen, Tribünenjubel, Kettenreaktionen, Rennmomente, Medaillen, Musik, Fahrzeug, Lobby, Shows, Podium, Gegenstände, Rauch, Kamera und bewegte Streckenszenen |
| `apex-motion@1` | `../racing/forma-motion` | Strecken- und Stadtteilanimationen, Tiere, Verkehr, Wasser, Brücken, Bruchstücke und Bonusanzeige |

Die beiden Motion-Pakete erhalten ihre Objekte und Zustände als Argumente. Sie können ohne Spielmodule importiert werden. Die Hauptpakete enthalten auch Adapter, die auf die jeweiligen Modelle, das Waffensystem oder Streckendaten zugreifen. Relative Importe mit `../` zeigen dabei in die Spielwurzel. Bei diesen Modulen muss die Integration des Zielspiels passen. Die ursprüngliche Riptide-Bewegung nutzt `bindAvatar(root)` mit der benannten Riptide-Hierarchie. Für anders aufgebaute Skelette gibt es den separaten allgemeinen Clip `run@1`.

Die Spiele bestimmen weiterhin, wann etwas ausgelöst wird, und liefern Zeit, Geschwindigkeit, Treffer, Ausrüstung, Position und Spielzustand. Eingabe, Physik, Netzwerk, Kollisionsregeln, UI-Aufbau, CSS und statische Platzierungen bleiben außerhalb der Medienpakete. Entwicklungsaufnahmen, Klangproben, Screenshots und ungenutzte Entwürfe gehören nicht zum Laufzeitexport.

### Suchen und einzeln übernehmen

Ohne Suchbegriff gibt `media_list` nur die Paket- und Einzel-IDs zurück. `media_list {"query":"gallop"}` findet auch exportierte Funktionsnamen. Mit `media_export` lassen sich einzelne Module und Sounds kombinieren.

```json
{"refs":["apex-motion@1/safari-springbok.js","riptide@1/avatar-motion.js","apex-rush@1/samples/emotes/disco.flac"]}
```

Forma übernimmt hier auch `riptide@1/emote.js`. Die Module lassen sich aus dem Exportordner direkt importieren. Sound-IDs stehen in `media.json` für `loadMedia`, `play` und Bewegungscues bereit. Bei Vite-Globs, URL-Assets oder relativen Spielimporten exportiert Forma das ganze betroffene Paket. Einträge vom Typ `pack-file` wie die Motorprofile sind über das zugehörige Paket verfügbar.

### Revisionen und Sync

Die folgenden Befehle laufen aus der Forma-Wurzel. Die Paketverwaltung kopiert geprüfte lokale Quelldateien. Der Forma-Server führt die Spielmodule nicht aus. Das Werkzeug ist von der Game Bridge für statische Welten getrennt.

```powershell
node --import tsx tools/media-pack.ts check riptide@1 ../shooter/forma-media
node --import tsx tools/media-pack.ts check riptide-motion@1 ../shooter/forma-motion
node --import tsx tools/media-pack.ts check apex-rush@4 ../racing/forma-media
node --import tsx tools/media-pack.ts check apex-motion@1 ../racing/forma-motion
```

Für eine Änderung eine Arbeitskopie des gesamten Pakets anlegen, bearbeiten und prüfen. Beispiel für eine künftige zweite Revision mit Basis 1 und anschließendem Wechsel des Pins:

```powershell
Copy-Item -Recurse -LiteralPath library/media-packs/apex-motion@1 -Destination output/next-motion
# Arbeitskopie bearbeiten und testen
node --import tsx tools/media-pack.ts save apex-motion output/next-motion 1 "Apex Rush, überarbeitete Bewegung"
node --import tsx tools/media-pack.ts sync apex-motion@2 ../racing/forma-motion apex-motion@1
```

Beim ersten Sync für ein fehlendes Ziel heißt der erwartete Pin `new`. Der Sync bricht bei lokaler Abweichung oder falschem Pin ab. Für ein Rollback die Zielrevision und den erwarteten aktuellen Pin tauschen. Danach im jeweiligen Spiel `npm test` und `npm run build` ausführen. `media-integrity.test.js` prüft die Exporte auch ohne Forma.

## Allgemeine Clips und WAV-Dateien

Über CLI und MCP liefert `media_list` kurze Paare aus ID mit Revision und Typ. Mit `{"query":"step"}` lässt sich die Suche eingrenzen. Agenten können direkt `media_export {"refs":["run@1"]}` aufrufen. Das Paket enthält die referenzierten Sounds jeweils einmal. Das Spiel kann dasselbe Paket für alle Figuren laden.

Unter PowerShell im Forma-Verzeichnis:

```powershell
npm run studio -- media_list
'{"refs":["run@1"]}' | Set-Content -Encoding ascii media-request.json
npm run studio -- media_export @media-request.json
```

Der zurückgegebene Ordner enthält das ES-Modul `forma-media.js`, `media.json` und `step-dry-v1.wav`. Das Modul benötigt die Three.js-Installation des Spiels. Die übrigen Dateien können gemeinsam unter `/media/` ausgeliefert werden. Der Export ist unabhängig vom Welt-Export und der Game Bridge.

## Einmal laden, pro Figur binden

```js
import { loadMedia } from "./forma-media.js"

const media = await loadMedia("/media/")
// Den gemeinsamen AudioContext bei einer Nutzeraktion aktivieren.
await ctx.resume()
await media.buffer(ctx, "step-dry@1")

function startRunning(character, names = {}) {
    return media.bind(character, "run@1", {
        names,
        onCue({ sound }) {
            media.play(ctx, sound).catch(console.error)
        },
    })
}
const runner = startRunning(player)
// In jedem Frame mit der vergangenen Zeit in Sekunden aufrufen.
runner.update(deltaSeconds, 1)
// Beim Wechsel in einen anderen Zustand runner.stop() aufrufen.
```

Der zweite Parameter von `update` skaliert das Tempo. Null pausiert. Das Spiel steuert den Vortrieb. Bei langen Pausen werden nur die Kontakte des jüngsten Zyklus gemeldet. `onCue` erhält auch `side` und `phase`. Für verschiedene Untergründe kann das Spiel hier andere exportierte Sounds auswählen. Der dritte Parameter von `play` ist optional ein Web-Audio-Ziel, etwa ein PannerNode. Für räumliche Quellen steht auch `media.soundURL("step-dry@1")` bereit. In Welt-Audiozonen lässt sich der exportierte Dateiname als clip mit passendem URL-Resolver verwenden.

## Voraussetzungen

Die Figur beim Binden in Ruhepose halten. Lokale Achsen der Figur sind +Y nach oben und +Z nach vorn. Einheitliche Skalierung verwenden. Auf beiden Seiten braucht Forma diese Gelenkketten als Bones oder verschachtelte Object3D-Gruppen.

| Links | Rechts |
|---|---|
| leftUpperLeg → leftLowerLeg → leftFoot | rightUpperLeg → rightLowerLeg → rightFoot |
| leftUpperArm → leftLowerArm → leftHand | rightUpperArm → rightLowerArm → rightHand |

Die automatische Suche ignoriert Großschreibung und das Präfix mixamorig mit optionalem Doppelpunkt. Sie kennt auch UpLeg, Leg, Arm und ForeArm. Abweichende Namen einmal je Modell zuordnen, etwa `{ leftUpperLeg: "thigh.L", rightUpperLeg: "thigh.R" }`. Fehlende oder mehrdeutige Gelenke führen zu einem Fehler. Für einen eigenen Mixer liefert `humanoidClip(root, key, manifest[key], names)` einen an die UUIDs dieser Figur gebundenen Three.js-Clip.

Die erste Version überträgt symmetrische Arm- und Beinbewegungen in der Sagittalebene. Sie erhält Gelenkabstände und berücksichtigt die Ruheorientierung. Sie erzeugt kein Skelett, fixiert Füße nicht am Boden und animiert weder Rumpf noch Finger. Schrittlänge und Bodenkontakt am Zielmodell prüfen.

## Weitere Revisionen

Für `media_save` eine JSON-Datei als `@datei.json` übergeben. Neue IDs beginnen mit expectedRevision 0. Bei Änderungen die aktuelle Revision angeben. Ältere Revisionen bleiben unter `library/media` verfügbar.

```json
{"id":"step-gravel","expectedRevision":0,"file":"sounds/gravel.wav"}
```

WAV bis 16 MiB, für Browser vorzugsweise PCM. Eine Bewegung verwendet gleichmäßig verteilte Winkel in Grad ohne wiederholtes Endbild. Oberschenkel und Oberarm drehen von der Senkrechten nach vorne positiv. Unterschenkel und Unterarm sind relativ zum oberen Segment angegeben. Rechts folgt um einen halben Zyklus versetzt. Dauer in Sekunden, Phase im Bereich [0,1).

```json
{"id":"walk","expectedRevision":0,"motion":{
  "duration":1,"thigh":[21,0,-18,8],"shin":[-6,-10,-15,-40],
  "arm":[-18,0,18,0],"forearm":[18,20,25,20],
  "cues":[{"phase":0,"side":"left","sound":"step-dry@1"},{"phase":0.5,"side":"right","sound":"step-dry@1"}]
}}
```

Die mitgelieferten Originale stammen aus [tools/seed-media.ts](../tools/seed-media.ts). `run@1` dauert 0,64 Sekunden, `step-dry@1` ist ein synthetischer Schuhauftritt von 0,2 Sekunden. Das Skript ist nur zur Erzeugung in einer leeren Bibliothek gedacht.
