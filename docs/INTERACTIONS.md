# Interaktionspunkte an Bibliotheksmodellen

Die optionale Eigenschaft `smart` liegt am platzierten Prop oder am Asset-Teil einer Vorlage. Die Bibliotheksrevision bleibt unverändert. `npm run studio -- world_interactions` liefert das JSON-Schema. Mit `id`, optional `revision` und `prop` liest der Befehl eine gespeicherte Welt und berechnet die Positionen in Metern.

Beispiel für `world_macro.steps` (die UUID durch eine vorhandene Bibliotheks-ID ersetzen und die Maße am Modell prüfen)

```json
[
  {"op":"define","name":"stock","parts":[{"content":{
    "type":"asset","asset":"c525329b-5ee3-40c3-9927-210fa49c8c0d","revision":3,
    "smart":{
      "sockets":[{"id":"handle","at":[0,0.6,0.3]}],
      "anchor":"handle",
      "interaction":{"action":"open","range":2},
      "slots":2,"inventory":{"apple":4},"attributes":{"health":50}
    }
  }}]},
  {"op":"place","name":"stock","position":[10,0,2]}
]
```

Jeder Socket hat einen eindeutigen Namen und eine lokale Position. `anchor` wählt den Ursprung für Reichweitenprüfungen. Der Export berücksichtigt Pivot, Skalierung, Spiegelung und verschachtelte Gruppen. Die Reichweite bleibt in Weltmetern. Inventarmengen sind positive ganze Zahlen, Attribute nichtnegative ganze Zahlen. Jeder Gegenstandstyp belegt einen Slot.

`world_export` schreibt nur für Welten mit solchen Props eine zusätzliche Datei `interactions.json`. Das Spiel kann sie über das Manifest laden und an Kern übergeben.

```js
if (world.manifest.files.includes("interactions.json")) {
    const response = await fetch(new URL("interactions.json", packDirectoryURL))
    if (!response.ok) throw Error("Missing interactions")
    const { version, instances } = await response.json()
    if (version !== 1) throw Error("Unknown interactions format")
    const entities = Object.fromEntries(instances.map(({ id, entity }) => [id, entity]))
    const state = createComponents({ version: 1, id: gameRevisionId, entities })
}
```

Die Datei beschreibt den Ausgangszustand. Spieler, Bedienoberfläche, autorisierte Befehle und gespeicherte Laufzeitänderungen verwaltet das Spiel. Die Props bleiben statisch gebündelt. Die Positionen verfolgen keine bewegten Objekte zur Laufzeit.

## Gemeinsame Spieldefinition ab Kern 0.40.0

Mit aktivierter Laufzeit enthält ein Paket mit Smart Props auch `forma-game.js`. Die Funktion `defineGame` führt Platzierungen, Inventare, Interaktionspunkte, Spieler, Rezepte und optional das Navigationsnetz zusammen. Die Spiel-ID enthält die Regelrevision. Das Modul ergänzt den Hash der Welt. Ältere Spielstände mit abweichender Welt oder Regelrevision werden dadurch abgewiesen.

```js
import * as Kern from "@kern/runtime"
import { defineGame } from "./world/forma-game.js"

const game = await defineGame(Kern, {
    manifest, read: readPackJson, id: "harbor.v1",
    entities: { hero: { position: spawn, slots: 8 } },
})
game.advance(1)
game.dispatch({ type: "interact", actor: "hero", target: crateId, take: { apple: 1 } })
const save = game.save()
```

`readPackJson(name)` liest eine JSON-Datei aus demselben geprüften Paket. Übergebe `save` beim nächsten Aufruf für die Wiederherstellung. Bei vorhandenem Navigationsnetz akzeptiert `game.planNpc` die Zellindizes aus `game.navigation.nearest(position)`. Die Simulation führt den nächsten Schritt aus.

Auf einem autoritativen Server erzeugt `game.publisher(streamId, fields)` einen Sender pro Sichtbarkeitsgruppe. `publish(tick)` liefert zuerst einen vollständigen Stand, danach Änderungen. `snapshot()` liefert den letzten Stand zum Wiedereinstieg. Positionen aller Entitäten werden übertragen. Weitere Felder müssen explizit freigegeben werden. Für vertrauliche Positionen ist dieser Sender ungeeignet. Der Client nutzt `Kern.createReplicaClient` und `bindReplica` aus Game SDK 1.7.0. Authentifizierung, Berechtigungsprüfung für Befehle und Netzwerktransport bleiben beim Spiel.

Der Integrationstest `node --import tsx tools/framework-check.ts` verwendet die installierte Kern-Version von Studio und den unveränderten SDK-Export von Apex Rush. Alternativ akzeptiert er zwei Pfade zu `index.js` des Kern-Pakets und `replica.js` des Game SDK. Er prüft Parcours, Patrouille, Inventarübertragung, verlorene Änderungen, Wiederaufnahme und Spielstand ohne Bibliotheksschreibzugriff.
