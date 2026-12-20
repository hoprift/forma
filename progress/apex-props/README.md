# Apex Rush · Modellrevisionen

Die Quelldaten in `source.json` dokumentieren den Ausgangsstand. Pro Paket
listet die gleichnamige JSON-Datei die erstmalig bearbeiteten IDs mit
Ausgangsrevision, neuer Revision, Abmessungen und drei Studio-Detailstufen.
Mehrfach verwendete Modelle stehen bei ihrer ersten Strecke. Die 25
Prüfwelten binden die jeweiligen Revisionen für Racing. Ihre Raster dienen
der Modellkontrolle und verändern die Positionen auf der Rennstrecke nicht.

`design.mjs` überarbeitet Bauteile nach Form, Funktion und Maßstab.
`coast.mjs` ergänzt Einzelentwürfe. `distance.mts` reduziert feine Details.
`check.mts` prüft Geometrie, Audit und GLB. `sheets.mjs` erzeugt die
Studioansichten. Die Veröffentlichung in `publish.mts` und die nachträgliche
Kontaktkorrektur in `van.mts` sind einmalige Revisionen.

Für weitere Änderungen zuerst die Basisrevision kontrollieren, über save
speichern, die betroffenen Prüfwelten aktualisieren und world_performance
mit measure ausführen. Nach game_diff mit game_sync und expectedPinned
synchronisieren. Danach in Racing `npm run forma:sync` und `npm run test:forma`
ausführen. Der Racing-Export vereinfacht LOD 1 und 2 innerhalb von
Maßtoleranzen und entfernt dabei entartete und doppelte Dreiecke.

Für neue Aufnahmen in Racing `node tools/prop-check.mjs after coast2`
mit den gewünschten Strecken-IDs aufrufen. Aus Forma erzeugt
`node --import tsx progress/apex-props/pack.mjs` den Offline-Vergleich
und die CSV-Dateien in Racing unter `progress/props`. Die 3D-Ansicht
zeigt ganze Rezepte. Die Spielspalten der Modellliste summieren auch
getrennt exportierte bewegliche Teile. Die Streckenwerte zählen gerenderte
Dreiecke an einem festen Kamerapunkt. Die Sichtprüfung entlang der Route
erfasst Modelle im Sichtkegel und prüft keine Verdeckung pro Pixel.
