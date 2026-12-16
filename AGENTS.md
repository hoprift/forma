# Qualitätsstandard für Forma-Assets

Diese Vorgaben gelten für neu importierte und überarbeitete Props. Verwende den ursprünglichen Market Stall, die Park Bench und die Street Lamp als visuelle Referenzen. Bei kleinen Objekten zeigen die zweiten Versionen von Sole Scooter, Rio Fruit Crate und Sole Piazza Lamp das gewünschte Detailniveau.

## Gestaltung

- Übernimm die charakteristische Silhouette, die Funktion und die wichtigsten Streckenfarben. Beachte den Maßstab im Spiel. Behalte vorhandene IDs und lege Überarbeitungen als neue Revision an. Überschreibe keine früheren Revisionen.
- Gestalte die Form auch aus der Nähe. Setze klare, facettierte Flächen, abgestufte Kanten, erkennbare Materialien und gezielte Kontraste ein. Zeige die Konstruktion durch passende Verbindungen, Halter, Beschläge, Bretter oder Felgen. Verzichte auf willkürliche Kleinteile.
- Gib Varianten derselben Familie passende Details. Prüfe, ob sie auch als kleine Vorschau unterscheidbar sind. Belasse einfache Markierungen und andere bewusst flache Elemente gut lesbar.
- Nutze die vorhandenen Generatoren, editierbaren Bauteile und Farbslots. Ein Rohimport aus der Spielgeometrie ist ein Entwurf. Speichere ihn erst nach der gestalterischen Überarbeitung als freigegebene Bibliotheksversion.

## Prüfung vor der Übernahme

1. Prüfe die Entwürfe mit den Materialien und dem Licht der Studio-Vorschau. Vergleiche sie mit den Referenzen in einer gemeinsamen Übersicht und prüfe komplexe Formen zusätzlich groß aus mehreren Richtungen.
2. Prüfe Abmessungen, Bodenpunkt, Ausrichtung, Kontakt der Teile und sichtbare Überlagerungen. Kontrolliere die Ergebnisse von build, audit und den drei Detailstufen. Kläre Warnungen und vermeide unnötige Dreiecke.
3. Beurteile die Fernansicht im vorgesehenen Abstand. Erhalte die Lesbarkeit der Silhouette. Prüfe den GLB-Rückimport und die Verwendung über die Asset-ID.
4. Übernimm die Modelle mit der Bibliotheksfunktion save und der erwarteten Basisrevision. Dokumentiere Quelle, Version, ID, Detailstufen und relevante Abweichungen. Kontrolliere die gespeicherten Modelle im Studio. Verändere das Quellspiel nur im Rahmen eines entsprechenden Auftrags.

## Spielprojekte und Maps

- Forma ist die einzige Quelle für statische 3D-Umgebungen angeschlossener Spiele (Shooter: `../shooter/AGENTS.md`). Props, Maps, Collider und statische Platzierungen entstehen und ändern sich nur hier; das Spiel lädt reproduzierbare Exporte (`world_export` mit `reproducible`).
- Bestehende Three.js-Maps werden über den Importer übernommen ([docs/IMPORT.md](docs/IMPORT.md)): Aufnahme im isolierten Prozess, nie Spielcode im Forma-Server. Erkannte Modelle bleiben gepinnte Referenzen auf ihre IDs und Revisionen, unsichere Treffer werden entschieden, nicht dupliziert. Importierte Rohgeometrie bleibt Entwurf bis zur Überarbeitung nach diesem Standard.
- Exporte kommen über die Game Bridge ins Spiel ([docs/GAME-BRIDGE.md](docs/GAME-BRIDGE.md)): `game_diff`, dann `game_sync` mit `expectedPinned`, bei Bedarf `game_rollback`. Gepinnte Revisionen ändern sich nur durch einen Sync; Live Sync (`game_watch`, `npm run live`) ist nur für die lokale Entwicklung.
- Leistung optimiert der Export selbst ([docs/WORLDS.md](docs/WORLDS.md#automatisches-batching-130)): Vor einem Sync `world_performance` mit `measure` prüfen und Vorschläge in Forma umsetzen, nicht im Spiel zusammenführen. Bewegliche Elemente tragen `dynamic: true`. Canvas-Texturen werden Textur-Assets und nicht im Spiel erzeugt.
- Fehlt eine Funktion, die ein Spiel braucht, wird sie zuerst in Forma ergänzt, nicht im Spiel umgangen.
