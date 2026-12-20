# Game Bridge und Live Sync

Forma 1.2 verbindet Weltrevisionen mit den Spielen, die sie laden. Die Bridge weiß, welche Map welche Welt nutzt, welche Revision im Spiel gepinnt und welche exportiert ist, welche Assets veraltet sind, und überträgt Änderungen inkrementell, geprüft und rücknehmbar. Live Sync zeigt neue Revisionen während der Entwicklung im laufenden Spiel.

## Projekte

`projects.json` (Pfad über `FORMA_PROJECTS`) registriert Spiele portabel:

```json
{"format":"forma.projects","active":"riptide-shooter","projects":[{"id":"riptide-shooter","name":"Riptide","path":"${RIPTIDE_HOME:-../shooter}","env":"RIPTIDE_HOME"}]}
```

Pfade sind relativ zum Forma-Repo; `${VAR}` und `${VAR:-standard}` werden beim Öffnen aufgelöst. Jedes Spiel beschreibt seine Maps in `<root>/forma.config.json` (`maps[].world {id, revision}`, `maps[].pack` oder `directories.worlds/<map>`, `runtimeExceptions`, `dev.url`, `dev.live`).

```jsonl
{"op":"game_register","a":{"id":"riptide-shooter","path":"${RIPTIDE_HOME:-../shooter}","env":"RIPTIDE_HOME","activate":true}}
{"op":"game_register","a":{"id":"riptide-shooter"}}
{"op":"game_list","a":{}}
```

Ohne `path` aktiviert `game_register` nur. Alle anderen `game_*`-Ops nehmen `project` optional; ohne gilt das aktive Projekt.

## Status, Abhängigkeiten, Diff

Für Karten mit KERN setzt `maps[].kern: true` den vollständigen KERN-Export inklusive Oberflächen und Navigation bei Diff, Sync und Reexport voraus. Ohne diese Option bleibt das bisherige Exportprofil erhalten.

| Op | Antwort (kompakt) |
| --- | --- |
| `game_status` | je Map: `head` (neueste Weltrevision), `pinned` (Spiel), `exported` (Paket), Assets / veraltet / fehlend, `pack` (`ok`, `missing`, `modified`, `stale`, `foreign`), letzter Sync, `state` (`ok`, `update-available`, `needs-sync`, `broken`) |
| `game_dependencies` | Asset-Zeilen `[name, id, pinned, latest, approved, instances, state]`; mit `asset` die Rückwärtssuche über alle Projekte und Maps |
| `game_diff` | Elemente je Sammlung (`added`, `removed`, `changed`), geänderte Bereiche (Umgebung, Einstellungen, Boden, Gelände, Materialien) und Paketdateien (`changed`, `skipped`, `removed`) zwischen Pin und `to` (Standard: neueste) |

Antworten enthalten keine Manifeste, Rezepte oder Meshdaten.

## Inkrementeller Sync

```jsonl
{"op":"game_sync","a":{"map":"frostwerk","expectedPinned":5}}
{"op":"game_sync","a":{"map":"momiji","revision":4,"dryRun":true}}
{"op":"game_sync","a":{"map":"momiji","assets":true}}
```

1. Sperre je Map (`output/bridge/<projekt>/<map>/sync.lock`, verwaist nach 10 min).
2. Paket außerhalb von Forma geändert (Hash weicht vom Manifest ab)? → `CONFLICT`, außer mit `force`.
3. Reproduzierbarer Export der Zielrevision mit `runtime` und `target`, Vergleich der Datei-Hashes. Nichts geändert → `unchanged`.
4. Temporärer Ordner: unveränderte Dateien kopieren, geänderte schreiben, `world_verify_export`. Fehler → Abbruch, das Spiel behält seinen Stand.
5. Pin in `forma.config.json` gegen `expectedPinned` prüfen (gleichzeitige Änderung → `CONFLICT`).
6. Sicherung des alten Pakets (`output/bridge/<p>/<m>/backups/`, die letzten 10).
7. Atomarer Tausch (Ordner umbenennen; wenn das nicht geht, dateiweise mit Wiederherstellung).
8. Pin setzen (Einrückung bleibt), Log-Eintrag.

Nur die Map, die sich geändert hat, wird exportiert, und darin nur die Dateien, deren Inhalt sich geändert hat: Eine gedrehte Mast-Instanz schreibt `world.json`, `props.glb` und `manifest.json`; ein verschobener Block `world.json`, `world.glb` und `manifest.json`. `props.glb` enthält keine Weltrevision, damit es bei unveränderten Props gleich bleibt.

`assets: true` setzt veraltete Asset-Pins bewusst auf die freigegebene (sonst neueste) Revision und speichert das als neue Weltrevision, dann folgt der Sync. Gepinnte Revisionen ändert sonst nichts automatisch.

## Prüfen und Rücknehmen

```jsonl
{"op":"game_validate","a":{"reexport":true}}
{"op":"game_rollback","a":{"map":"frostwerk","list":true}}
{"op":"game_rollback","a":{"map":"frostwerk"}}
{"op":"game_rollback","a":{"map":"frostwerk","backup":"2026-12-16T07-38-04-182Z-r4"}}
```

`game_validate` prüft Hashes, Pin = Manifest, `target`, Paketversion, die Ziele der Laufzeit-Ausnahmen (`prop:<id>`, `marker:<id>` müssen im Export existieren) und mit `reexport` die Byte-Gleichheit eines frischen Exports. `game_rollback` stellt die neueste gültige Sicherung wieder her (Sicherungen eines manipulierten Pakets bleiben zur Ansicht, werden aber nur ausdrücklich gewählt), sichert vorher den aktuellen Stand und setzt den Pin zurück. Ein Rollback lässt sich selbst wieder zurücknehmen.

## Live Sync

Nur für die Entwicklung, ausschließlich lokal:

```jsonl
{"op":"game_watch","a":{"map":"momiji","on":true}}
```

Danach `npm run live` (Port 5199, nur `127.0.0.1`, `--port` oder `FORMA_LIVE_PORT`) oder der Studio-Dev-Server; beide bedienen

- `GET /api/forma-live/events?project=<id>` (Server-Sent Events: `hello`, dann `{type:"world", project, map, revision, signature, changed}`; eine Seite, die nach einer Änderung öffnet, bekommt den Stand sofort mit `initial: true`),
- `GET /api/forma-live/status`,
- `GET /api/forma-live/<project>/<map>/<datei>` (nur beobachtete Maps, Pfadschutz, CORS nur für lokale Origins).

Der Hub prüft jede Sekunde die Signatur aus Weltrevision und neuesten Asset-Revisionen. Bei einer Änderung exportiert er das Live-Paket nach `output/live/<projekt>/<map>/` (nur geänderte Dateien) und meldet die Dateien. Pins und das committete Paket bleiben unberührt; übernommen wird erst mit `game_sync`.

Im Spiel (Riptide: `forma-map.js` + `forma-live.js`) lädt `?forma-live` den Client nur in `import.meta.env.DEV`. Er lädt die neue Welt, ersetzt Collider im selben Array, baut die alte Welt ab und behält Kamera, Spieler und Spielstand. Unterstützt sind alle Paketinhalte: Props, Transformationen, Materialien, Licht und Atmosphäre, Gelände, Collider, Hinzufügen und Entfernen. Gemessen (`progress/forma-live-check.mjs`): Änderung in Forma bis zur Anzeige 2,2 s, GPU-Speicher nach Hin- und Rückänderung gleich (19 Geometrien, 1 Textur).

## Studio

World → **Games**: Projektauswahl, Verbindung, Maps mit Revisionen (`neueste / gepinnt / exportiert`), Assets (gesamt · veraltet · fehlend), Paketzustand, letzter Sync, Validierung. Aktionen: Open World, Compare, Sync Map, Sync Changed Assets, Validate, Export (ZIP der gepinnten Revision), History, Rollback, Start/Stop Live Sync, Open Preview (`dev.url` mit `?forma-live`). Alle Knöpfe rufen dieselben Ops wie MCP und CLI.

## Tokens

`npm run benchmark:game` misst Anfrage und Antwort (o200k_base, minifiziert) auf einer temporären Kopie von Momiji:

| Schritt | Anfrage | Antwort |
| --- | --- | --- |
| Status (Projekt, 3 Maps) | 10 | 123 |
| Abhängigkeiten (19 Assets) | 13 | 827 |
| Einzelne Prop-Änderung: `world_edit` + `game_diff` | 71 | 87 |
| Sync danach | 13 | 75 |
| Map-Änderung (Umgebung, Marker, Collider) + Diff | 100 | 102 |
| Sync danach | 13 | 82 |
| Validierung mit Re-Export | 18 | 42 |
| Rollback | 14 | 68 |

Zum Vergleich: `world.json` des Pakets lesen kostet 147 201 Tokens, `manifest.json` 2 255.
