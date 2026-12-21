# Moonbase · Kinderzimmer

Die statische Karte liegt in Forma als `toypanic-bedroom` vor. Die Game Bridge hat Revision 7 in `bedroom/` synchronisiert. Die Kamera blickt zur Tür entlang −Z. Das Zimmer ist 18 × 16 m groß, die Decke liegt bei 4,8 m. Die Simulation nutzt 259 ortsfeste Kollisionsboxen aus `bedroom/colliders.json` über `room-data.json`. Boden und Raumgrenzen behandelt sie separat. Der Tunnel ist bis zum Wandportal begehbar. Die Kiste und der Zug behalten im laufenden Spiel ihre Kollisionskörper in geschlossener beziehungsweise geparkter Stellung.

Die Welt besteht aus editierbaren Forma-Blöcken mit Materialslots. Wandverkleidungen, seitlich befestigte Elemente und die optischen Möbelteile sind als Dekoration gekennzeichnet. Das GLB umfasst 44.884 Dreiecke in 26 Draw Calls. Es gibt keine neuen Bibliotheks-Props und daher keine separaten Prop-LOD-Stufen. Der Reexport der Revision 7 ist bytegleich. Die 16 Ansichten in `media/` zeigen die statische Karte unter Vorschau-Beleuchtung.

Aus dem Forma-Projektverzeichnis erzeugt `node --import tsx demo/toy-panic/room-build.mjs` nach einer Bearbeitung des Generators eine neue Weltrevision, misst die Leistung, ermittelt den Diff, synchronisiert mit geprüftem Pin und validiert den Reexport. Der Generator baut die gesamte Karte neu. Änderungen aus dem Studio vorab in den Generator übernehmen. Das Spiel danach neu starten. `node demo/toy-panic/room-preview.mjs` erzeugt mit Edge die Ansichten erneut.

## Spielwege ab Revision 4

Über drei Buchstufen bei x = ±5 erreichen Spielzeuge die erste Etage des Puppenhauses und der Bücherburg auf 1,16 m. Sechs Stufen bei x = ±6,6 führen aufs Dach (2,32 m). Zwei Stege verbinden die Dächer über das alte Bücherregal. Die Durchgänge im Erdgeschoss führen zu einer versteckten Poststation. Weitere Bücherstapel erschließen Bett und Tisch. Neben dem Bahnhof liegt ein Bücherlabyrinth, hinter der Kiste ein beleuchtetes Deckenzelt.

Die fünf Sternpositionen kommen aus den Forma-Item-Markern und werden als `starSpawns` in `room.js` exportiert. Forma prüft diese Wege mit 12 cm Spielzeugradius und 50 cm Mindesthöhe. Die Simulation nutzt 30 cm Höhe und gestattet 39 cm Stufen. Die Wege sind auf Spielzeuge ausgelegt. Das Kind ist für die Kriechgänge zu groß.

Mit `node --test demo/toy-panic/room.test.mjs` prüft die Spielphysik die fünf Sternwege, die Dachüberquerung in beide Richtungen, beide Zwischenetagen sowie die Aufstiege zum Bett und Schreibtisch.

## Raketenbasis und Rennbahn

Die beiden Wände bei x = −3,231 und x = −1,889 begrenzen die Absprungzone bei z = −5,62. Der Durchlass bei x = 2 und z = −5,4 ist 23 cm hoch und für die Rutschbewegung gedacht. Hinter dem Regal verläuft eine Bahn mit Ziellinie und je drei versetzten Plattformen auf beiden Seiten.

Die Gruppe `train` umfasst 12 Volumen für den Zug, die Gruppe `cage` fünf für die Truhe. Die dynamischen Gruppen stehen in Forma. Die Hüllen vereinfachen runde Teile und kleine Beschläge. Der Vergleich mit den Mesh-Eckpunkten in Grundstellung misst maximal 4,5 cm Überstand an der Lok und 7,2 cm am Schlüsselloch. So bleibt der Befreiungspunkt direkt vor der Kiste frei. Bewegliche Deckel und die Abfahrt nach dem Sieg sind visuelle Animationen. Stofffähnchen, flache Dekoration und Lichtpunkte sind keine Hindernisse.

Die Raumtests vergleichen auch die sichtbaren Mesh-Eckpunkte mit den Kollisionsboxen, testen den Kriechgang, die Rutschhöhe, die Sprungwände und die fünf Sternpositionen. Die Vorschaubilder Lok-Kollision und Kiste-Kollision legen die Volumen über die Modelle.

## Kreisbahn

Auf dem Sonnenteppich fährt eine zweite Lok auf 27 cm Spurweite. `room-rail.mjs` baut die beiden Schienen, 72 Schwellen, das Bahnhäuschen, ein Signal und ein Planetenmobile. Der Marker `rail-loop` enthält den Mittelpunkt, Radius, Geschwindigkeit und Spurweite. Die Gruppe `orbiter` enthält die vier beweglichen Kollisionskörper. Der Export erzeugt `rail-data.json` aus diesem Marker und den vier lokalen Volumen. Die ortsfesten Hindernisse in `room-data.json` bleiben davon getrennt.

Die Lok fährt mit 0,9 m/s auf einem Kreis mit 1,57 m Radius. An den nordwestlichen Bausteinen ist der Platz bis zur Lok zeitweise auf etwa 31 cm begrenzt. Die Tests prüfen die Strecke in 720 Winkelpositionen und kontrollieren Schienenabstand, Höhe und Export der beweglichen Hüllen. Schienen und Schwellen bleiben für Spielfiguren flach begehbar.
