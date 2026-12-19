# Marea in Studio testen

Forma und Studio liegen nebeneinander in den Verzeichnissen `agent-threejs-os` und `Studio`. Beide benötigen ihre installierten npm-Abhängigkeiten. Studio lädt den Forma-Code direkt. Ein separater Forma-Server ist dafür nicht nötig.

1. In Studio `npm run dev:island` starten und [Studio lokal](http://127.0.0.1:5394/?local) öffnen. Port 5395 gehört zur Spielvorschau.
2. Im Eingabefeld „Erstelle eine kleine Insel mit einem Dorf, einem Hafen, Laternen, einem Spawnpunkt und drei Zielmarkern.“ abschicken.
3. **Play** drücken und ↑ halten. Wer die drei Tore in Reihenfolge erreicht, gewinnt mit 3 von 3 Punkten.
4. Im Chat „Füge vier weitere Laternen am Hafen hinzu.“ senden. Revision 2 enthält zehn Laternen. Die sechs Häuser, der Startpunkt und die drei Ziele bleiben erhalten.
5. Unter **History** mit **Restore version 1** zur ursprünglichen Beleuchtung zurückkehren.

## Wiederholbare Prüfung

- In Studio führt `npm run test:island` das Beispiel mit Edge auf den Ports 5294 und 5295 in einem temporären Profil aus. Der Test startet beide Entwicklungsserver innerhalb des Testprozesses neu, vergleicht die Exportprüfsummen, spielt beide Runden und prüft die Wiederherstellung.
- In Forma prüft `node --import tsx tools/test-studio-island.mjs` die Weltdokumente und beide Runden mit der Kern-WASM-Version von Studio. Ein fremder Schlüssel und ein veralteter Schreibstand müssen abgewiesen werden.

## Mit zwei Hoprift-Konten

Der Kontotest in Studio läuft mit `npm run test:island:account`. Er braucht die vier benachbarten Checkouts von Forma, Studio, hoprift und gameengine, installierte Abhängigkeiten, Docker mit PostgreSQL 16 Alpine, Edge und Brave sowie eine mit `cargo build --locked` in `gameengine/platform/api` gebaute API. Die Ports 5189 bis 5191 und 5194 bis 5195 müssen frei sein. Die Testkonten und der Datenbankdump liegen im temporären Container.

Die API prüft die Sitzung und wählt das Projekt aus. Der interne Prozess `tools/studio-account.ts` erhält über stdin den Eigentümer, die Archivkennung und bei Änderungen den gesicherten Stand. Er bearbeitet eine temporäre SQLite-Kopie. PostgreSQL übernimmt Archiv, Prüfsumme, Export und Studio-Version in einer Transaktion. Bei einer Kopie gehört der Archivinhalt zum neuen Projekt. Die interne Kennung darf gleich bleiben, da jede Bearbeitung in einem eigenen Verzeichnis läuft. Die API autorisiert Zugriffe immer über die Studio-Projekt-ID.

Für den manuellen Kontobetrieb die Umgebungsvariable `FORMA_ROOT` beim Start der API auf den absoluten Forma-Pfad setzen. Der lokale Test setzt diese Variable selbst. Die Kontoanmeldung erfolgt über Hoprift. Der Studio-Einstieg für Konten verwendet Port 5194 ohne `?local`.

## Lokale Daten und Grenzen

Der lokale Vite-Endpunkt `POST /__studio/island` unterstützt `create`, `edit` und `read`. Studio speichert Projektliste, Versionsverweise, Chat und lokalen Schlüssel im Browser für den jeweiligen Ursprung. Forma speichert Revisionen standardmäßig unter `~/.hoprift-studio/forma`. Ein anderes Verzeichnis lässt sich mit `STUDIO_FORMA_DATA` wählen. Das Löschen der Browserdaten entfernt den Zugangsschlüssel und lässt die Dateien auf dem Rechner zurück.

Die Vorlage erkennt deutsche und englische Inselanfragen mit Dorf oder Hafen und gezielte Änderungen an der Hafenbeleuchtung. Sie nutzt Forma-Generatoren, eine projektgebundene Laterne und einen eigenen lokalen Freigabeordner. Der reguläre Forma-Katalog wird dabei nicht eingelesen. Die [allgemeinen Bearbeitungswerkzeuge](STUDIO-PROPS.md) bleiben separat.
