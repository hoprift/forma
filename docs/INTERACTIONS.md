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
