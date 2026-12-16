# Auftrag an den Kern-Agenten · Phase 24

Arbeite im Repository `Projects/gameengine`. Setze Phase 24 vollständig um und teste die Integration mit allen drei unten genannten echten Forma-Welten. Liefere ausführbaren Code, automatisierte Tests, einen geprüften Browserlauf, aktualisierte Dokumentation und lokale Commits. Arbeite nach der Bestandsaufnahme selbstständig weiter, bis die Abnahmekriterien erfüllt sind. Halte mich bei längerer Arbeit mit kurzen Fortschrittsmeldungen auf dem Laufenden.

## Ausgangslage und Grenzen

1. Lies zuerst `AGENTS.md`, `ENGINE-PLAN.md`, `HANDOFF.md`, `TASKS.md`, `docs/forma-integration.md`, `docs/sdk.md` und vollständig **`../agent-threejs-os/docs/KERN-COMPATIBILITY.md`**. Letztere ist der verbindliche Datenvertrag. Forma-Referenzstand ist Commit `661fc9b`. Prüfe, ob seitdem relevante Änderungen vorliegen. Verwende den aktuellen Arbeitsstand ohne fremde Änderungen zurückzusetzen.
2. Prüfe Git-Status, `node tools/engine-cli.ts engine_outline` und bei Bedarf `engine_diff`. Ermittle vorhandene Funktionen, Tests und Lücken in Rust, WASM, Runtime, SDK, CLI/MCP und Playground. Beginne bei `packages/engine-runtime/src/forma/{package,loader,track}.ts`. Phase 23 endet bei M116. Übernimm die folgenden Meilensteine ab M117, sofern die Nummern frei sind.
3. Verändere ausschließlich Kern. Forma, Racing und Shooter bleiben schreibgeschützt. Keine Deployments, externen Veröffentlichungen, kostenpflichtigen Dienste oder destruktiven Git-Befehle. Keine Änderungen an produktiven Welten oder manuellen Änderungen an exportierten Paketen. Statische Geometrie, Collider, Materialien, Marker und Platzierungen stammen ausschließlich aus Forma.
4. Verwende die vorhandenen Lade-, Simulations-, Replay- und Validierungspfade. Bewahre alte Pack-Versionen, bestehende API-Aufrufe, alte Replay-Hashes und bisherige Demo-Szenen. Falls sich das Simulationsverhalten ändert, versioniere den Aufbau und erhalte die bisherige Wiedergabe. Keine zweite Physikimplementierung in TypeScript.
5. Halte `engine-core` plattformunabhängig mit `glam` als einziger Abhängigkeit. Nutze eine dünne WASM-Brücke mit gebündelter Datenübergabe und wiederverwendeten Puffern. Kein JSON im Frame-Loop. Beachte ABI-Version, Speicherwachstum, feste Zeitschritte, Seed und deterministische Reihenfolge. TypeScript bleibt rendererfrei in der Runtime, Darstellung und Eingabe im Playground.
6. Teste jeden Meilenstein, dokumentiere das Ergebnis und erstelle jeweils einen lokalen Commit mit den eigenen Änderungen. Bei einem echten Blocker bearbeite alle unabhängigen Aufgaben weiter. Melde fehlende Forma-Funktionen mit minimalem Reproduktionsfall. Erfinde keine Exportfelder und korrigiere keine Daten im Spiel.

## M117 · Reproduzierbare Testpakete und Ausgangsmessung

Ermittle die vorhandenen Kopien und Pins in `examples/web-demo/forma.config.json`. Momiji und Valley sind dort bereits als ältere Exportvarianten eingetragen. Prüfe das tatsächliche Profil im Manifest. Behalte vorhandene Kopien für Regressionstests. Erzeuge für jede Welt ein neues Kern-Profil in einem eigenen, zuvor unbenutzten Verzeichnis innerhalb von Kern. Verwende getrennte Map-IDs und Pfade für die neuen Kopien. Registriere sie entsprechend der Kern-Projektkonvention. Halte generierte Testausgaben und Caches aus den Commits heraus. Falls Pakete lokal erzeugt werden, liefere einen reproduzierbaren Vorbereitungsschritt für einen frischen Checkout.

| Welt-ID | Revision | Erwartetes count | Erwartetes total | Dateien ohne zusätzliches runtime:true |
|---|---:|---:|---:|---:|
| sh-momiji | 4 | 135 | 135 | 9 |
| sh-frostwerk | 5 | 104 | 104 | 9 |
| mediterranean-valley | 1 | 1915 | 1916 | 90 |

Nutze Formas vorhandenes `world_export` über MCP oder die Forma-CLI mit explizitem absolutem `out` innerhalb von Kern. Vermeide Schreibzugriffe auf den Forma-Arbeitsbaum. Der Standardexport und ein regulärer Game-Bridge-Sync aktivieren das Profil nicht automatisch. Beispiel für die Argumente, den Platzhalter vor dem Aufruf ersetzen und ID sowie Revision für jede Zeile anpassen.

```json
{"id":"sh-momiji","revision":4,"kern":true,"reproducible":true,"runtime":true,"out":"<absoluter neuer Paketordner in Kern>"}
```

CLI-Alternative aus dem Forma-Arbeitsverzeichnis mit einer Argumentdatei unter Kern ist `npm run studio -- world_export "@<absoluter Pfad zur Argumentdatei>"`. Prüfe jeden Ordner mit `world_verify_export` und `{"dir":"<Paketordner>"}`. Lies auch die Exportnotizen. Bei Bedarf arbeite mit einer isolierten Arbeitskopie der Forma-Werkzeuge innerhalb des Kern-Testbereichs. Verwende keine veralteten Standardpakete als Ersatz für das Kern-Profil.

Mit `runtime:true` können bei den beiden Welten ohne Terrain zwei JS-Dateien hinzukommen. Die Tabelle enthält Referenzwerte aus Forma. Erfasse tatsächliche Ergebnisse unabhängig davon. Vergleiche je Welt zwei getrennte Exporte mit gleichen Optionen dateiweise und dokumentiere Manifest-SHA-256, Quellhash, Welt-ID, Revision und aufgelöste Asset-Revisionen. Kläre Abweichungen vor einer Aktualisierung der Erwartungen.

## M118 · Import, Versionierung und Integrität

Erweitere die bestehende Paketprüfung und den gemeinsamen Ladeweg für Node und Browser. Lade zuerst das Manifest, prüfe Pins und Datei-Hashes über unveränderte Bytes und erstelle danach die Simulation. Stelle sicher, dass der Browser-Server die Dateien unverändert ausliefert.

- Unterscheide reguläre Pakete v1/v2 von `forma.world.pack` v2 mit `kern.version === 1`. Prüfe `surfaces.json` v1 und gegebenenfalls `forma.terrain` v1. Lehne unbekannte Profile, unvollständige Pakete und alleinstehende Terrain-Patches eindeutig ab.
- Prüfe sichere relative Pfade, Pflichtdateien, Quellidentität, Revisionen, Abhängigkeiten, Einheiten, Achsen, eindeutige IDs je Namensraum, Verweise, zulässige Zahlenwerte und Binärlängen vor Speicherreservierungen. Die gleiche Marker- und Zonen-ID ist beabsichtigt.
- Im Kern-Profil zählt `colliders.count` alle Einträge außer Heightfields einschließlich Triggern. `total` zählt alle. Reguläre V2-Exporte zählen Heightfields in `count` mit. Prüfe beide Varianten mit Tests.
- Liefere stabile, maschinenlesbare Fehlercodes mit Datei und betroffener ID. Unterscheide harte Fehler, unterstützte Näherungen und fehlende optionale Daten. Verhindere teilweise aktive Welten bei Ladefehlern. Erhalte den letzten gültigen Zustand oder räume vollständig auf.

## M119 · Collider und Terrain in Rust/WASM

Verwende die vorhandene Konvertierung und den gemeinsamen Szenenaufbau. Schließe Lücken für Boxen, OBBs, Kugeln, Zylinder, konvexe Hüllen, Kapseln und Heightfields. Implementiere statische Kapseln einschließlich räumlicher Rotation, Kontakt, Raycast und Punktabfrage mit Tests. Keine still verworfenen soliden Collider. Dokumentiere vorhandene Näherungen wie den größeren Durchmesser bei elliptischen Zylindern. Prüfe die bisherige Behandlung regulärer Chunk-Heightfields und Trimeshes und melde nicht unterstützte Varianten explizit.

Beachte Meter, rechtshändige Achsen, +Y oben, Radiant, Quaternion XYZW vor Yaw/Tilt, volle Abmessungen gegenüber Radien und bereits transformierte Weltpunkte. Wende Elterntransformationen und Skalierung genau einmal an. Prüfe Treppenrampen und gescherte Boxen. Lade bei Terrain das globale Höhenfeld samt optionaler Lochmaske genau einmal. Vergleiche Höhen, Normalen, Raycasts und Löcher an fest definierten Punkten mit Formas TerrainData, auch an Kanten, auf beiden Dreieckshälften und an Chunkgrenzen. Prüfe Fahrzeug- und Figurenbewegung im Rahmen der vorhandenen Controller. Dokumentiere verbleibende Grenzen des planaren Fahrmodells.

## M120 · Marker, Trigger und deterministische Ereignisse

Erweitere die vorhandene Rollenzuordnung. Erhalte stabile IDs, Typen, Fußpunkte, Yaw, Tags, Raumbezug und skalare Metadaten. Unterstütze Spawn-Auswahl nach ID, punktförmige und räumliche Checkpoints, Zielbereiche, generische Zonen sowie manuelle Trigger ohne Marker. Lasse bestehende Markerarten intakt. Halte für rotierte Trigger die Rohgeometrie verfügbar. Vermeide doppelte Zonen und feste Kontakte mit Triggern.

Stelle deterministische Eintritts- und Austrittsereignisse mit Tick, Entity-ID und Zonen-ID bereit. Teste Randkontakt, wiederholtes Betreten, schnelle Durchquerung, mehrere gleichzeitige Zonen, Reset, Szenenwechsel und Replay. Keine erfundenen produktiven Spawnpunkte oder fest verdrahteten Rennregeln. Fehlende Rollen pro Welt kenntlich machen und den bestehenden Fallback dokumentieren.

## M121 · Navigation und Oberflächen

- Lade `nav.json` mit Knoten, Räumen, Aussparungen, Portalen, Treppen, Außenknoten, begehbaren und befahrbaren Collider-IDs, Hindernissen und Straßenkorridoren. Berücksichtige `terrain/walkable.bin`, Löcher, Wasser, Steigungsgrenzen und Brückeninformationen. Halte Fußgänger- und Fahrzeugabfragen getrennt.
- Biete nutzbare, deterministische Abfragen für Begehbarkeit, Befahrbarkeit, Hindernisse und Wege zwischen erreichbaren Punkten an. Nutze vorhandene Navigationsfunktionen. Prüfe blockierte und unerreichbare Ziele, Agentenradius und Durchfahrtshöhe. Behaupte keine vollständige Navmesh- oder Offroad-Abdeckung. Behandle fehlende Informationen explizit.
- Löse `surfaces.json` über Collider-, Straßen- und Terrain-IDs auf. Verwende bei `materials.bin` die drei Byte-Ebenen, Palettenreihenfolge und Gewichte gemäß Vertrag. Teste Asphalt, Gras, Sand, Wasser und benutzerdefinierte Slots. Unterscheide fehlende Koeffizienten von expliziter Null.
- Mache Materialabfragen im SDK verfügbar und nutze vorhandene Reibungs- und Rollwiderstandswerte in der Rust-Simulation dort, wo ein entsprechender Kontakt vorliegt. Definiere die Priorität überlappender Quellen und sichere Standardwerte für Altwelten. Prüfe die Wirkung in kontrollierten Vergleichsläufen. Halte bei Fahrmodelländerungen `vehicle.rs` und `vehicle-reference.ts` synchron. Wasserflächen allein implizieren keine feste Kollisionsfläche.

## M122 · SDK, Werkzeuge, Playground und Abnahme

Integriere die neuen Daten und Abfragen in die vorhandene gemeinsame Sitzungs-API, das offline installierbare SDK sowie die bestehenden CLI-/MCP-Prüfungen. Erweitere `game_validate` sinnvoll. Zeige im Playground alle drei neuen Karten auswählbar an. Ermögliche Debug-Ansichten für Collider, Trigger, Marker, Navigation und Oberflächen sowie kompakte Diagnosewerte. Verwende dieselben Datenpfade in Browser, Node, Replay und Werkzeugen.

Führe die folgende Abnahme tatsächlich aus.

1. Lade **jede** der drei gepinnten Welten in Node mit echtem WASM und in einem echten Browser mit Rendering. Prüfe sichtbare Geometrie, Texturen, Startpose, Bewegung, Kollision, Debug-Anzeigen, Konsolenfehler und fehlende Netzwerkanfragen. Wechsle wiederholt zwischen allen Welten. Prüfe Aufräumen, Speicher und unabhängige parallele Sitzungen.
2. Vergleiche pro Welt identische Eingaben, Seeds und feste Tickfolgen in Node und Browser. Prüfe Initial- und Endhash sowie Replay-Wiedergabe bei 60 und 120 Hz nach der bestehenden Kern-Testmethodik. Vergleiche nur bei identischem Simulationssetup. Protokolliere tatsächliche Ereignisse und Abfrageergebnisse. Teste das gebaute SDK außerhalb des Quellbaums in einem isolierten lokalen Testprojekt.
3. Verwende ergänzend eine kleine isolierte Testwelt aus dem vorhandenen Forma-Exporter für Fälle, die in den drei Karten fehlen. Nutze temporäre Daten unter Kern und keine produktiven Bibliotheksänderungen. Decke Lochmaske, gedrehte Zone, Checkpoint, Ziel, Kapsel, Scherung, Materialwechsel, Nullwerte und unpassierbare Wege ab. Ergänze Unit-Tests mit synthetischen Eingaben. Trenne diese Ergebnisse von den echten Weltläufen.
4. Teste Fehlerfälle ausschließlich mit Wegwerfkopien oder im Speicher. Prüfe fehlende Dateien, falsche Hashes, unbekannte Versionen, doppelte IDs, falsche Pins, kaputte Geometrie, ungültige Paletten und Referenzen, abgeschnittene Raster und ungültige Float-Werte. Erneuere bei semantischen Negativtests die Datei-Hashes, damit die inhaltliche Prüfung tatsächlich erreicht wird.
5. Miss Ladezeiten, Speicher und Simulationskosten reproduzierbar. Dokumentiere Testumgebung, Buildmodus und Stichprobengröße. Kennzeichne Software-Rendering und nicht verfügbare Hardwaremessungen. Verwende die bestehenden Qualitätsgrenzen und untersuche Regressionen.

Führe mindestens die aktuellen Pflichtprüfungen aus `AGENTS.md` und die folgenden vorhandenen Kommandos aus. Starte für Browserprüfungen den lokalen Server nach Vorgabe des Testskripts und beende selbst gestartete Prozesse anschließend. Prüfe die Exitcodes einzeln.

```powershell
# Kern-Repository
cargo fmt --all
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy -p engine-wasm --target wasm32-unknown-unknown -- -D warnings
node tools/engine-cli.ts engine_dependencies
node --expose-gc tools/quality.ts --quick

Set-Location examples/web-demo
npm run build
npm test
npm run test:browser
npm run test:sdk
node ../../tools/engine-cli.ts game_validate --rust
```

Erwarte bei `engine_dependencies` eine leere Zyklusliste. Prüfe zusätzlich die neuen Integrationsfälle, sofern sie nicht von den genannten Befehlen erfasst werden. Behebe eigene Fehler und wiederhole betroffene Prüfungen. Übersprungene Prüfungen gelten als offen.

## Dokumentation und Abschlussbericht

Aktualisiere `ENGINE-PLAN.md`, `TASKS.md`, `HANDOFF.md`, `CHANGELOG.md`, `docs/forma-integration.md`, `docs/sdk.md` und bei Bedarf `docs/mcp.md` sowie `docs/benchmarks.md`. Dokumentiere Paketvorbereitung, API-Beispiele, Versionierung, Fallbacks, Diagnosecodes, reproduzierbare Testbefehle und konkrete Grenzen. Hinterlege die Ergebnisse je Welt in Kern. Dokumentation und UI auf Deutsch, Code und Kommentare auf Englisch.

Schließe mit einem kompakten deutschen Übergabebericht ab. Zeige pro Welt Revision, Profil, Manifest-Hash, Colliderzahlen, Trigger, Marker, Terrain, Navigation, Oberflächen, Node-/Browser-/SDK-Ergebnis und Replay-Vergleich. Nenne Testzahlen, gemessene Regressionen, lokale Commit-IDs und offene Punkte mit Reproduktionsschritten. Unterscheide geprüft, fehlgeschlagen, blockiert und mangels Daten nicht anwendbar. Bestätige den Git-Stand sowie die unveränderten Fremdprojekte. Erkläre Phase 24 erst dann für vollständig integriert, wenn alle drei echten Welten in Node und Browser erfolgreich gelaufen sind und die übrigen Abnahmekriterien erfüllt sind.
