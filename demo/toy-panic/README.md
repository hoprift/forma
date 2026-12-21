# Toy Panic

Lokaler Desktop-Browser-Prototyp für Maus und Tastatur. Node 25, Three.js und Playwright aus dem Forma-Hauptprojekt. Im Hauptprojekt zunächst bei Bedarf npm ci ausführen. Im Ordner demo/toy-panic mit npm ci WebSocket und Kern installieren. npm start startet das Spiel auf http://127.0.0.1:4321/ und npm run monitor in einem zweiten Terminal die Live-Regie auf http://127.0.0.1:14320/. Beide Dienste sind standardmäßig auf dem eigenen Rechner erreichbar.

## Hoprift und Kern

Toy Panic verwendet das Hoprift Game SDK 1.10.1 (Spiel-ID `toypanic`) und Kern 0.50.0. Der eigenständige Start auf Port 4321 braucht kein Konto. Die Plattform hat eine getrennte Spielsuche und eigene Spielstände.

Die Figuren beziehen Schritthöhe und Vorwärtsbewegung aus `strideTargets`. Toy Panic passt die Dauer des Bodenkontakts an die Beinlänge an. Bewegung und Kollisionen bleiben in der Simulation.

1. Im benachbarten Projekt `gameengine` die lokale Hoprift-Entwicklung wie dort beschrieben einrichten. Für Toy Panic genügt `node platform/dev.mjs toypanic`. Dabei müssen die Frontend-Abhängigkeiten in `hoprift` installiert sein.
2. [Über Hoprift öffnen](http://127.0.0.1:5189/?play=toypanic). Die Plattform übergibt den Start an das Gateway auf Port 5196. Der Spielschlüssel bleibt auf der Serverseite. Die Anmeldung und WebSocket-Tickets sind an das Konto gebunden.
3. Über Party das Social-Menü öffnen, eine Gruppe anlegen und gemeinsam starten. Die Leitung kann im Spiel öffentlich suchen oder privat starten. Ein laufender Spielbeitritt ist nicht möglich. F4 öffnet Social, F7 bis F9 steuern den freiwillig aktivierten Sprachchat. Die Positionsübertragung für räumliche Sprache ist auf die laufende Party-Runde beschränkt. Beim Aufbau versucht das SDK, eine fehlgeschlagene Verbindung erneut herzustellen. Nach einem Verbindungsabbruch während der Runde ist ein neuer Beitritt in der Lobby nötig.
4. Spielzeug, Stummschaltung und Tastenbelegung werden über den SDK-Speicher synchronisiert. Solo-Debug und abgebrochene Runden liefern keine Ranglistenpunkte. Abgeschlossene Mehrspieler-Runden geben 100 Punkte für einen Sieg und bis zu 50 Punkte für den Teamfortschritt (Batterien oder gefangene Spielzeuge).

Kern lädt dieselbe WASM-Runtime für Node und Browser. Die Physikabfragen grenzen Hindernisse für Kamera und Greifen ein. Der Spielcode prüft die exakten Treffer und behält die Bewegungsregeln. Das SDK übernimmt Verbindungsaufbau und Nachrichten, Kern zählt die Datenmenge und misst die Latenz.

Bei einem SDK-Update aus dem Verzeichnis `hoprift-sdk` mit `node export.mjs ../agent-threejs-os/demo/toy-panic game` und `node export.mjs ../hoprift host` exportieren. Die angeheftete Version in den npm-Skripten synchron aktualisieren. Für Integrationstests mit lokalen Testkonten im laufenden Testsystem `node hoprift-test.mjs` im Spiel und `node platform/toypanic-smoke.mjs` im Engine-Projekt ausführen.

## Spiel

- **Öffentlich** startet die Spielsuche auf dem aktuellen Server. Sie verbindet Einzelspieler und ganze Partys in der Reihenfolge der Anmeldung. Die Suche lässt sich abbrechen.
- **Party** öffnet in Hoprift das Social-Menü. Im eigenständigen Spiel erstellt die Option mit leerem Code eine Lobby. Mit dem Button oben rechts den Einladungslink kopieren oder den Code weitergeben. Gäste wählen ein Spielzeug und melden sich bereit. Die Party-Leitung kann öffentlich suchen oder mit mindestens vier Spielern privat starten.
- **Solo · Debug** startet eine eigene Runde mit Bots. Nur hier kannst du gezielt das Kind spielen.

Mehrspieler-Runden brauchen vier bis neun verbundene Spieler. Bots füllen freie Spielzeugplätze und zählen nicht für den Start. Das Kind wird vor jeder Runde unter den echten Spielern ausgelost. Sinkt die Zahl während der Runde unter vier, gehen alle zurück in ihre ursprüngliche Party. Die Spielzeugauswahl bleibt erhalten.

Die Spielsuche ist an eine Serverinstanz gebunden. Auf 127.0.0.1 können nur Browser auf demselben Rechner beitreten. Zum Spielen im eigenen LAN muss der Server über eine erreichbare Adresse laufen (TOY_HOST) und alle müssen dieselbe Serveradresse öffnen.

Nach 10 Sekunden Vorbereitung bleiben vier Minuten für die Jagd. Die Spielzeuge sammeln drei Batterien und bringen sie zum Zug. Die letzte Batterie startet den Abfahrtscountdown. Bei Ablauf muss mindestens ein freies Spielzeug im Umkreis von 1,5 m um den Zug stehen. Sind alle gefangen oder läuft die Jagdzeit vorher ab, gewinnt das Kind. Nach zehn Sekunden geht es zurück in die Lobby. Im Solo-Modus beginnt automatisch eine neue Runde.

WASD bewegt die Figur. Maus dreht die Kamera. Leertaste springt, F halten stellt tot, Q löst die Fähigkeit aus. Linksklick oder G greift und lässt los. Rechtsklick oder R wirft, H schüttelt. Halte Shift zum Sprinten. E nimmt eine Batterie auf, setzt sie am Zug ein oder interagiert mit der Kiste. Nur Escape öffnet das Spielmenü. Die Runde läuft dabei weiter. Unter Tastenbelegung lassen sich für 17 Aktionen je zwei Tasten oder Maustasten wählen. Im eigenständigen Modus bleiben die Einstellungen in diesem Browser gespeichert. Escape ist reserviert.

V öffnet in Hoprift das Sprachmenü. Eigenständig aktiviert V den lokalen räumlichen Sprachchat über direkte WebRTC-Verbindungen ohne TURN. Der Monitor zeigt Aufnahmen aus dem Projektordner media. Im Spiel gibt es keine Aufnahmefunktion mehr.

## Entwicklung

Die Regie liest alle 1,5 Sekunden feed/*.log (ISO-Zeit, senkrechter Strich, Meldung), den Dateistand und Medien aus media/. Sie zeigt die protokollierten öffentlichen Aufträge und Fortschrittsmeldungen. Neue Agentensitzungen müssen ihre Meldungen ebenfalls im Feed ablegen. Keine Zugangsdaten oder privaten Dateien im Projektordner speichern.

npm test prüft Figuren, Simulation, Raumkollisionen und Matchmaking. npm run smoke prüft bei laufendem Spielserver zwei isolierte Solo-Runden. node lobby-test.mjs prüft mit Edge und WebSocket-Clients die Lobby, den Start, die Rückkehr und die öffentliche Suche. node audio-check.mjs prüft WebRTC und die Auslösung der Bewegungstöne. Siehe ROOM.md für die Forma-Welt. Die Spielphysik verwendet vereinfachte Kollisionskörper, prozedurale Gelenkposen und Griffketten.

## Erweiterung des Mondzimmers

Die neue Karte misst 18 × 16 m. Die Spielzeuge laufen über Buchstufen und Stege, können sich in niedrigen Gängen verstecken und pro Runde fünf Sterne entdecken. Sterne zählen pro Browser und Runde, ohne Einfluss auf den Teamsieg. Die Marker kommen aus Forma. Das Kind passt nicht durch alle Wege.

Als Kind ein Spielzeug greifen und T durchgehend 1,4 Sekunden halten, um es auseinanderzuziehen. Loslassen bricht ab. Die Einzelteile sind ein lokaler visueller Effekt. Beim eigenen Ausscheiden zeigt die Kamera die Szene 1,75 Sekunden lang in Zeitlupe vor dem Zuschauerwechsel. Das Bot-Kind zerreißt gegriffene Spielzeuge immer. Menschliche Spieler können mit E an der Kiste einsperren. Wer zerrissen wird, schaut bis zum Rundenwechsel zu. Wer in der Kiste sitzt, schaut bis zur Befreiung durch Teammitglieder zu. Mit den Pfeiltasten links und rechts wechselt man die Perspektive. Sind alle acht Spielzeuge eingeschlossen oder ausgeschieden, gewinnt das Kind.

## Bewegung

Mit Leertaste etwa 44 cm hoch springen (Spielzeuge). Spring zur Wand und halte die Richtung, um bis zu 0,4 Sekunden senkrecht hochzulaufen. An einer erreichbaren Kante zieht sich die Figur automatisch hoch, auch wenn du erneut Springen drückst. Zum Abspringen von der Wand weglenken und Springen drücken. In der freien Luft löst ein zweiter Druck den Doppelsprung aus. Im Lauf Strg drücken, um unter niedrigen Hindernissen durchzurutschen. Ein Sprung aus dem Rutschen übernimmt den Schwung. In der Raketenbasis lassen sich mehrere Wandsprünge verketten.

Bei laufendem Spielserver prüft node grip-test.mjs die Aktion in Edge. node watch-test.mjs prüft die Rutschpassage, den Zug, die Kamera beim Festhalten und den Wechsel zwischen Spielen und Zuschauen. Die Tests verwenden eigene Simulationen mit vorbereiteten Startpositionen. node secrets-test.mjs prüft die Sternsammlung und das Escape-Menü.



## Quak-Express

Die kleine Lok fährt auf dem Sonnenteppich im Kreis. Die Spielfiguren können mitfahren. Seitliche Kontakte schieben sie aus der Spur. Geometrie, Gleise und vier Kollisionskörper kommen aus Forma. Client und Simulation verwenden die gemeinsame Positionsfunktion in train.js und die Zeit der Runde. Der Fluchtzug mit den drei Batterien bleibt das Spielziel.
Bei laufendem Spielserver prüft node camera-test.mjs die Kameraführung und Griffhöhe mit kontrollierten Zeitschritten bei 30, 60 und 144 Hz. Die Messung erfolgt in Edge ohne Bildausgabe.
