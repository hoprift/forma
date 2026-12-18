# Forma im Spiel

Die Runtime liest ein exportiertes Paket, erstellt Three.js-Objekte, aktualisiert die Szene pro Bild und gibt Ressourcen mit `dispose()` frei. Der Editor und die Bibliothek werden dafür im Spiel nicht benötigt. Die Bewegungs- und Trefferregeln bleiben beim Spiel und Kern.

## Gemeinsame Module

Die Quellen liegen in `src/runtime/game-cache.js`, `racing-codec.js` und `racing-build.js`. Die Spiele enthalten eigenständig baubare Kopien. `node tools/game-runtime.mjs` vergleicht sie im lokalen Aufbau mit den Geschwisterprojekten `../shooter` und `../racing`. `node tools/game-runtime.mjs --sync` überschreibt ausschließlich die vier bekannten JS-Kopien. Lokale Änderungen vorher prüfen. Die gepinnten Weltpakete laufen weiterhin über die Game Bridge.

Jedes Spiel besitzt einen eigenen Cache. Gleichzeitige Leser desselben Schlüssels können einen Download teilen. Der Cache entfernt bei Platzbedarf die am längsten ungenutzten Einträge. Bereits ausgegebene Referenzen bleiben gültig. Das Bytebudget bezieht sich auf die gespeicherten Nutzdaten und begrenzt weder den gesamten JavaScript-Heap noch den Grafikspeicher. Cacheinstanzen nur innerhalb derselben Spielversion und Sitzung verwenden. Bei einem Versionswechsel oder Logout leeren.

## Shooter

Die Imports der gepinnten Maps bleiben erhalten. Vite vergleicht beim Produktionsbuild sämtliche JS-Dateien einer Paketwurzel anhand von Dateinamen und SHA-256. Identische Module teilen eine Implementierung im Bundle. Die Dateien in den einzelnen Paketen bleiben für Prüfung und Rollback erhalten. Bei neuen Loader-Versionen mit weiteren relativen Abhängigkeiten die Gruppierung prüfen.

`arena-registry.js` ist die gemeinsame Liste für Duelle und den Serverexport. Die Range wird separat geladen. Das Spiel nutzt im Produktionsbuild 8 MiB für über `fetch` angeforderte Paketdaten. Die bisherigen GLB-Loader und Live Sync bleiben unabhängig. `boxDimensions` behält die bisherigen achsenparallelen Hüllboxen bei. Gedrehte Boxen sind nur bei den Duellkarten zulässig. Der vollständige Test umfasst `npm run forma:check`, `npm run forma:validate`, `npm run build` und `npm test`.

## Racing

Die synchronisierten JSON-Dateien bleiben die editierbare Eingabe für Entwicklung und Tests. Der Vite-Produktionsbuild ersetzt die literalen Modell-URLs in `forma-assets.js` durch inhaltsadressierte Binärpakete. Die vier ersten Bytes sind FRA1, gefolgt von der Länge der UTF-8-Metadaten als Uint32. Danach folgen auf vier Bytes ausgerichtete Positionen und Farben als Float32 sowie Indizes als Uint16 oder Uint32. Die Typen entsprechen dem Three.js-Upload auf Little-Endian-Systemen. Reihenfolge und Gelenke bleiben erhalten. Für die Standalone-HTML werden Binärdaten als Base64 eingebettet und bei Auswahl dekodiert.

Der Cache verwaltet bis zu 24 MiB Streckenpakete. Fahrzeuge, Werkstatt und gemeinsame Spezialmodelle bleiben separat verfügbar. Bei der JSON-Entwicklung wird die Größe geschätzt. Prüfen mit `npm run build`, `node --test server/tests/assets.test.mjs`, `npm test` und `node browser-test.mjs` im Spielprojekt.

## Streaming

Bei neuen erweiterten Exporten kann das Spiel `loadWorld(scene, base, {streaming:true, assetCache})` mit einer Instanz von `AssetCache` aufrufen. Ein vorhandener Fetch-Adapter wird auch zum Lesen der Kachel-GLBs genutzt. Die Runtime berechnet Sichtbarkeit und Detailstufen bei Positionsänderungen. Eine reine Kameradrehung verändert die Entfernungen und die Verdeckung durch statische Wände nicht. Effekte, Animationen und geladene Aufträge laufen dabei weiter. `world.studio.streamingStats.plans` zählt die Berechnungen. Bei extern geänderten Kachelbudgets erzwingt `world.studio.invalidateStreaming()` die Neuberechnung im nächsten Bild.
