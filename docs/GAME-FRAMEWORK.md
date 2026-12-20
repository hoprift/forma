# Forma, Kern und Game SDK im Zusammenspiel

## Zweite Migration mit Kern 0.41.0 und Game SDK 1.8.0

Im Studio verwenden generierte Spiele jetzt Kern 0.41.0. Die bisherigen Marker-Runden und das Creator SDK bleiben gepinnt. Der 2D- und Marker-Player beziehen die gemeinsame Steuerung aus dem separaten SDK-Export. Für den lokalen Vergleich der beiden Migrationen in acht benachbarten Checkouts dient `node tools/framework-diff.mjs`. Es liest ausschließlich eingecheckte Änderungen bis HEAD. Die Zahlen umfassen auch Leerzeilen und Kommentare.

| Produktionscode | Stand vor der zweiten Migration | Änderung im zweiten Durchgang | Änderung seit Beginn |
| --- | --- | ---: | ---: |
| Apex Rush | fd9f528 | −257 | −295 |
| Castaway | 2bf9cdf | −369 | −566 |
| Riptide | 1c7d8aa | −368 | −408 |
| Spiele gesamt | | −994 | −1.269 |
| Studio | 604ea2c | −29 | −29 |
| Forma | 95a6204 | +678 | +981 |
| Kern | 59d8742 | +842 | +1.517 |
| Game SDK | 9b34fda | +869 | +1.142 |
| Sandbox | b8aa7bf | +99 | +293 |
| Gesamt | | +1.465 | +2.635 |

Apex nutzt die gemeinsamen Regeln für Drift, Rennereignisse und Rivalen. Riptide verwendet Waffenlogik, Rückstoß, Ausrüstungswahl und Vorhersage aus Kern. Castaway verwendet die gemeinsamen Bau- und Zielprüfungen. Das SDK übernimmt Menü-, Eingabe- und HUD-Funktionen und transportiert in Castaway Spielstände samt Wiederaufnahme. Apex und Riptide nutzen die gemeinsame Paketverarbeitung mit ihren bestehenden autoritativen Serverprotokollen. Das optionale deklarative UI ist für neue Spiele vorgesehen.

Die Arena-Prüfung prüft Eingaben, Pause, Speicherung, Wiederherstellung, Neustart, deterministische Wiederholung und Bot-Ergebnis. Beliebige Skripte können Ziele und Eingaben über einen `// @playtest`-Plan angeben. Ohne Plan bleibt der Starttest. Der lokale Worker v8 wird über den Sandbox-Builder erstellt. Der neu gebaute Rust-Dienst und das Image gehören zusammen. Die Vorschau generierter Multiplayer-Projekte läuft weiterhin mit einem lokalen Spieler.

### Sechs weitere Weltgeneratoren

Alle Befehle akzeptieren eine neue `id`, `name`, `seed` und optional `dryRun: true`. Das Beispiel prüft nur einen Entwurf.

```powershell
npm run studio -- world_parkour '{"id":"demo","name":"Demo","seed":42,"jumps":12,"difficulty":"hard","dryRun":true}'
```

| Operation | Einsatz und Prüfung |
| --- | --- |
| `world_district` | Straßen, Gehwege und zugängliche Gebäude mit bis zu vier Etagen. Prüft den Weg vom Start zu den Zielen vor den Gebäuden. |
| `world_vault` | Dungeon mit Räumen, Einrichtung, Korridoren und erreichbarem Ausgang. |
| `world_arena` | Drei oder fünf Bahnen und bis zu vier Spieler pro Team. Prüft gegnerische Sichtlinien am Start und maximal eine Sekunde Ankunftsunterschied beim Ziel. |
| `world_parkour` | Zwei bis 32 Sprünge. Vor dem Speichern muss die Kern-Figur durchgehend alle Plattformen erreichen. Die Sprungkanten sind markiert. |
| [world_race](RACE-GENERATION.md) | Rundkurs mit Kontrollpunkten und verbundenem Straßennetz. `node --import tsx tools/check-laps.ts` fährt den Referenzkurs mit dem Kern-Fahrzeug in beiden Richtungen. |
| [world_island](ISLAND-GENERATION.md) | Inseln mit vier Biomen, Meer, erreichbaren Zielen und optionalen gepinnten Pflanzen. |

Die Generatoren laufen über die Forma-Operationen in CLI und MCP. Sie verändern keine bestehende Map. Ein produktives Spiel erhält eine Welt erst über die Game Bridge.

## Erste Migration mit Kern 0.40.0 und Game SDK 1.7.0

Auf dem Branch `codex/game-framework` arbeiten Forma, Kern 0.40.0 und Game SDK 1.7.0 zusammen. Die bestehenden Spiele behalten ihre gespeicherten Weltrevisionen. Studio verwendet für generierte Spiele Kern 0.40.0 und für frühere Marker-Runden die bisherige Runtime. Die Studio-Vorschau behält ihr Creator SDK 1.6.0.

## Einstieg

- Für ein generiertes Arenaspiel in der Sandbox genügt `export const arena = {definition: Kern.generateGame(Kern.planGame('Autorennen mit fünf Checkpoints'))}`. Der Worker prüft Sieg und Replay. Freie Skripte mit `frame` behalten ihren Starttest. Der neue Worker muss für laufende Dienste erst gebaut und ausgerollt werden.
- Für eine eigene Welt erstellt `world_course` einen begehbaren Parcours mit Start, Zielen, NPC-Markern und Navigationsnetz. [Interaktionspunkte](INTERACTIONS.md) verbinden gepinnte Platzierungen mit Kern. [Adaptives Streaming](ADAPTIVE-STREAMING.md) ist eine Exportoption.
- Für bestehende Spiele liefern die öffentlichen Kern-Funktionen Inventar, Herstellung, Werkzeugverschleiß, Attributänderungen, Treffer, zeitlich begrenzte Effekte, Abklingzeiten und achsenparallele Platzierungsprüfungen. Das SDK liefert Eingabehilfen, Tastenbelegung und HUD-Bindungen. Das Spiel behält seine Regeln und Darstellung.
- Der Test `node --import tsx tools/framework-check.ts` verbindet alle drei Systeme. Er verwendet einen lokalen Transport mit simuliertem Paketverlust. Produktive Spielserver verwenden weiterhin ihre eigenen Netzwerkprotokolle.

## Gemessene Änderungen

Gezählt wurden eingefügte und entfernte physische Zeilen mit `git diff --numstat BASE HEAD -- <Pfade>`. In den Spielen zählen nur die geänderten produktiven Quelltexte ohne Herstellerkopien, Tests, Konfiguration und Dokumentation.

| Spiel | Basis | Revision | Hinzugefügt | Entfernt | Einsparung |
| --- | --- | --- | ---: | ---: | ---: |
| Apex Rush | df89ecb | fd9f528 | 10 | 48 | 38 |
| Castaway | 110485a | 2bf9cdf | 8 | 205 | 197 |
| Riptide | c5b79b9 | 1c7d8aa | 6 | 46 | 40 |
| Summe | | | 24 | 299 | 275 |

Apex und Riptide umfassen die geänderten Dateien für Eingabe, Kamera, Einstellungen und Middleware. Für Castaway zählen `src` und `server`. Die SDK-Migration übernimmt die Hostnamen unter `hoprift.com`. Bei der Auslieferung müssen die zugelassenen Serveradressen dazu passen.

| Gemeinsamer Produktionscode | Basis | Umfang | Netto |
| --- | --- | --- | ---: |
| Forma | 031299f | src | +303 |
| Kern | 00d4a6a | packages/engine-runtime/src | +675 |
| Game SDK | ceffff1 | JavaScript ohne Tests | +273 |
| Sandbox | abac70f | worker und src/agent.rs vor dem Testmodul | +194 |
| Studio | dc6835a | player | 0 |

In diesen Bereichen kamen netto 1.445 gemeinsame Zeilen hinzu. Nach Abzug der 275 eingesparten Spielzeilen sind das 1.170 zusätzliche Zeilen. Der Vergleich schließt generierte Kopien, Archive, Typdeklarationen, Build-Werkzeuge, Tests und Dokumentation aus. Er misst die aktuelle Wartungsfläche. Die Einsparung für zukünftige Spiele und der Tokenverbrauch sind noch nicht gemessen.
