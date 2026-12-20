# Lesbarkeit der Spielanzeigen

`node tools/check-ui-readability.mjs` prüft die lokalen Anzeigen von Apex Rush, Riptide und Castaway. Voraussetzungen sind installierte Abhängigkeiten, Microsoft Edge und aktuelle Builds in den benachbarten Verzeichnissen `../racing/dist`, `../shooter/dist` und `../castaway/dist`. Die Prüfung verwendet Playwright und esbuild. Anfragen für die simulierte lokale Seite werden direkt aus dem jeweiligen Build beantwortet. Externe Anfragen sind gesperrt.

Der Test lädt das gebaute HTML und CSS mit festen Beispieldaten. Apex verwendet die vorhandenen Rennanzeigen. Bei Castaway und Riptide wird zusätzlich der HUD-Quelltext aus dem jeweiligen Checkout geladen. Die Riptide-Testumgebung ersetzt die Session-Initialisierung durch den lokalen Waffenkatalog und das Fadenkreuz aus dem SDK. Spielserver, WebGL-Szene und laufende Gefechte sind nicht Teil des Tests.

Die drei Größen in CSS-Pixeln sind 1440 × 900, 390 × 844 und 844 × 390. Die Screenshots und der Bericht `report.json` stehen in `output/readability/`. Bei einer ungültigen Testumgebung bricht der Lauf ab. Mit `--strict` führen auch Warnungen zum Fehlerstatus. Eine künstliche Kontrollansicht prüft vorab, ob alle fünf Fehlerarten erkannt werden.

- `offscreen` und `clipped` prüfen die Grenzen der sichtbaren Gruppen und ihrer Texte gegenüber Fenster und beschneidenden Vorfahren. Die Toleranz beträgt einen Pixel.
- `overlap` kennzeichnet Überschneidungen unabhängiger Gruppen von über zwei Pixeln auf beiden Achsen. Absichtliche Überlagerungen sind visuell zu kontrollieren.
- `small` markiert Texte unter geschätzt elf Pixeln unter Berücksichtigung von Skalierung.
- `contrast` vergleicht die Textfarbe mit drei Hintergrundpunkten je Textzeile aus einem zweiten Screenshot mit transparenter Schriftfüllung. Der niedrigste Wert wird mit 4,5 verglichen, für große Schrift mit 3. Große Schrift beginnt bei 24 Pixeln oder bei 18,67 Pixeln und mindestens Gewicht 700.

Die Kontrastwerte sind Stichproben auf einem einheitlichen Hintergrund. Konturen, Schatten, Filter und wechselnde Spielwelten beeinflussen die tatsächliche Wahrnehmung. Die Prüfung deckt ausgewählte HUD-Gruppen ab und ist kein Nachweis der Barrierefreiheit für alle Spielzustände.
