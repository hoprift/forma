# Forma, Kern und Game SDK im Zusammenspiel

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
