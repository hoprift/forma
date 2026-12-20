# Riptide · Umgebung und Modelle

Die sieben Ausgangsrevisionen stehen in inventory.mts. Die Suche mit assets_similar und assets_outline ist dort nachvollziehbar. report.json enthält alle 51 Modelle mit vorheriger Revision, verwendeter Quelle, neuer Revision, Größenänderung und drei geprüften Detailstufen. Zwei Himmel mit eigenen Spielshadern bleiben unverändert.

Die Arbeitsschritte sind historische Migrationsskripte für diese Pins. Bei weiteren Änderungen zuerst neue Basisrevisionen ermitteln. Die Bibliothek und die Weltdateien sind die Quelle. Keine vorhandene Revision ersetzen.

1. models.mts nutzt die Studio-Generatoren, das Audit und die GLB-Rückprüfung der Castaway-Werkzeuge. sheets.mjs erzeugt die Ansichten mit der Forma-Vorschau. Mit --save vergleicht models.mts die Rezepte mit den geprüften Entwürfen und verwendet save mit der erwarteten Bibliotheksrevision. Die Palme wird aus der existierenden Revision 4 geladen.
2. worlds.mts legt die Weltrevisionen an und dokumentiert world_performance und game_diff. publish.mts vergleicht die gespeicherten Bibliotheksrezepte mit den Entwürfen und übernimmt die Pins mit game_sync. leaves.mts führt den abschließenden Wechsel von Momiji 9 auf 10 aus. Der Blättereffekt verwendet damit dieselbe Revision wie die platzierte Blüte.
3. Im Shooter liegen die [Bildvergleiche](../../../shooter/progress/riptide-look/index.html) und die [Messwerte und Pins](../../../shooter/progress/riptide-look/models.md). Die Matchbilder stammen aus dem lokalen Rust-Server mit zwei oder vier Clients und simuliertem Social-Einstieg. Die GPU-Messung lief separat mit denselben Kameras und dem vollständigen Welt-Renderer beider Fassungen.

Der Hafen wurde anschließend in r6 bis r9 vollständig überarbeitet. Siehe ../riptide-props/README.md. Die beiden größten Instanzgruppen der übrigen Karten sind die Sirocco-Kisten und Momiji-Ahorne. Für sie liegen geprüfte Fernmodelle vor. Der aktuelle Welt-Export instanziert die Nahstufe. Automatisches Umschalten wäre eine Erweiterung des gemeinsamen Exporters.
