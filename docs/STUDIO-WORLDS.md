# Welten per Prompt in Studio

Studio öffnet nach der Erstellung den Chat mit spielbarer Vorschau. Die Kartendaten liegen in Forma. Änderungen werden als neue Version gespeichert. Über **History** lässt sich ein früherer Stand wiederherstellen.

Für den lokalen Test im Studio-Projekt `npm run dev:island` starten und [Studio lokal](http://127.0.0.1:5394/?local) öffnen. Der [Kontotest](STUDIO-ISLAND.md) verwendet dieselben Prompts über die Hoprift-API.

## Beispiele

- „Erstelle eine Wüstenwelt mit Oase, Kakteen und vier Toren in beliebiger Reihenfolge.“ lädt Copper Bend. Mit **Play** und gedrückter Pfeiltaste ↑ die Tore durchfahren. Danach „Zwei Tore reichen zum Sieg.“ eingeben und erneut spielen.
- „Erstelle einen verschneiten Bergpass mit Tannen und drei Toren.“ lädt Frostpine Pass. „Füge eine Bank hinzu, 45 Grad gedreht, Größe 1,1 und ohne Kollision.“ ergänzt das Modell.
- „Erstelle eine Welt mit Gras, 80 x 48 Metern, einem Hügel, See und Fußweg.“ erzeugt eine einfache Landschaft. „Füge das Modell „Mesa Flowering Cactus“ hinzu.“ verwendet den exakten Namen einer freigegebenen Revision.

## Umfang

Bis zum KI-Anschluss verarbeitet Forma fest definierte Begriffe und Vorlagen. Das ist keine freie Sprachinterpretation. Unterstützt werden unter anderem Größe, Untergrund, Straße, Fußweg, Hügel, See, eine Bank, ein eindeutig benanntes globales Modell, Toranzahl, Reihenfolge und benötigte Treffer. Die Runde bleibt eine Torfahrt. Die Erreichbarkeit muss im Spiel geprüft werden.

Der interne Entwurf erlaubt 24–120 × 20–96 Meter, bis zu 96 Objekte und 1–12 Tore. Der Server prüft Berechtigungen und leitet den Prompt mit der gespeicherten Basis an Forma weiter. Forma prüft die Geometrie, archiviert genutzte freigegebene Modelle und sichert Terrain und Welt gemeinsam. Der Player lädt das geprüfte Kern-Paket. Die KI ist nicht eingebunden.

## Tests

In Studio prüfen `npm run test:world`, `npm run test:bend` und `npm run test:island` die lokale Verarbeitung. `npm run test:island:account` prüft zusätzlich Konto, PostgreSQL, Backup und Wiederherstellung. In Forma führt `npm test` die Projekt- und Exporttests aus.
