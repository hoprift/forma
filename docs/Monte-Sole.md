# Monte Sole · Sonnenküste

Pilot vom 18. Dezember 2026 für Apex Rush. Quelle sind die unten angegebenen Forma-Revisionen des ursprünglichen Pakets forma-sync/sole.json. Die neuen Modelle bleiben unter ihren bestehenden IDs. Für die Zypresse, die Villa, den Roller, die Piazza-Möbel und den Obstwagen wurden die Entwürfe der vorherigen Stilproben weiterentwickelt. Die übrigen Modelle bauen auf den vorhandenen Bauteilen auf. Die Fahrbahnmarkierung behält ihre flache Form. Die Villa hat statt der gestreiften Markise einen Balkon mit Blüten, blauen Läden und Bogenfenstern. Licht, Fahrphysik, Platzierungen und Kollisionen blieben unverändert.

Der Racing-Importer liest bei gemeinsam genutzten IDs vorrangig courseApprovals[course]. Nur für Sole Produce Cart und Sole Scooter Courier ist die neue Freigabe auf sole beschränkt. Dubai behält die bisherige Revision. Der Vergleich der beiden frisch erzeugten Streckenpakete mit den Dateien im Spiel war bytegenau. Keine Umstellung der übrigen Strecken.

## Prüfung und Detailstufen

Nahmodelle wurden in der Studio-Vorschau zusammen mit Market Stall, Park Bench und Street Lamp geprüft. Zusätzliche Front- und Seitenansichten der komplexen Modelle dienten der Kontaktprüfung. Alle 31 Nahmodelle blieben unter 5.000 Dreiecken und ohne Audit-Warnung. Geprüft wurden alle 93 GLB-Exporte per Rückimport mit GLTFLoader und Vergleich der Dreieckszahl.

LOD 1 und 2 nutzen die vereinfachte, farblich abgestimmte Ausgangsgeometrie über das eigenständige Rezept distanceModel. Bei der Villa ist auch die Fernfassade angepasst. Nach Vereinfachung wird der Bodenpunkt korrigiert. Die Prüfung deckungsgleicher Flächen ergab 166 entgegengesetzt orientierte Dreieckspaare statt vorher 164, keine gleich orientierten Dubletten. Die Rückseiten bleiben für die einseitige Darstellung erhalten. An den Übergängen verlieren insbesondere Zypressen und Fenster sichtbar Details. Die Studio-Prüfung umfasst die drei Stufen, die Streckenbilder zeigen die tatsächlichen Sichtweiten der Fahrerkamera.

| Modell | Forma-ID | Revision | Nah | Mittel | Fern |
|---|---|---:|---:|---:|---:|
| Mercato Entrance Lettering | ce15ec6c-0305-40eb-976b-e6215cd95135 | 1 → 2 | 612 | 230 | 94 |
| Mercato Hanging Lantern | 84abf237-e63a-4b50-ada2-c838ed1832bc | 1 → 2 | 1540 | 766 | 296 |
| Mercato Produce Counter | 7020f443-1fe7-4d31-b6a6-e2d871e6e6f8 | 1 → 2 | 1600 | 608 | 247 |
| Mercato Roof Truss | 433f36fa-20f2-40e9-ba5a-fec6b9b01f27 | 1 → 2 | 556 | 118 | 48 |
| Mesa Steam Engine | 3d3b1920-3f7f-4bff-a85b-ae9133ffe880 | 1 → 2 | 1816 | 608 | 246 |
| Mesa Trestle Pier | aeae9a84-1302-4cc0-ad5e-f851a63e3116 | 1 → 2 | 928 | 280 | 114 |
| Orchard Tractor | 8ae42f6d-4da3-4cbf-b693-b9917e3eac2e | 1 → 2 | 1980 | 680 | 277 |
| Sole Aerial Tram | 81588a28-4067-4096-b0db-8b61482869fb | 1 → 2 | 712 | 176 | 72 |
| Sole Cable Tower | 2a2fa2cd-5b9b-4a23-bf1e-43e6cdd42298 | 1 → 2 | 1432 | 216 | 88 |
| Sole Cafe Set | 0568cdf7-f0f1-4929-a2a5-de3e522f46ad | 2 → 3 | 1352 | 526 | 214 |
| Sole Farm Cypress | 4f4b8334-200d-4f80-8921-1b13aa6215a8 | 1 → 2 | 2120 | 308 | 96 |
| Sole Festival Fountain | 25f2382d-efb4-4bb8-90c1-ed795b110431 | 1 → 2 | 1928 | 904 | 366 |
| Sole Flower Box | 3571c151-3b93-4701-91bb-8b9789e6bbd6 | 2 → 3 | 1560 | 426 | 174 |
| Sole Fruit Crate | e58ecac5-cb22-4069-814b-86dc48c54d00 | 2 → 3 | 1400 | 564 | 230 |
| Sole Hillside Parapet | 1bfdeaaf-e9ea-4d44-aaa9-3d66f2a33c48 | 1 → 2 | 564 | 58 | 44 |
| Sole Lower Arcade | 4ba0e36a-55e1-459a-8c1e-dbe0fc289791 | 1 → 2 | 816 | 180 | 72 |
| Sole Outskirts Apartments | 95019173-de2b-43cb-a29a-2601ad829c8c | 1 → 2 | 3340 | 974 | 396 |
| Sole Pass Rockfall | 76e551ed-9a6f-4970-a6e5-4f8e9ed1596a | 1 → 2 | 600 | 180 | 70 |
| Sole Piazza Bench | a6912822-3d3f-4ed6-8aee-8588af4b205c | 2 → 3 | 3820 | 304 | 124 |
| Sole Piazza Bollard | 7f8d07d2-6ce6-488d-a9b3-bd0f39d495be | 1 → 2 | 500 | 52 | 24 |
| Sole Piazza Lamp | 86a048e8-2173-46e8-b1f9-38fbe833a7dd | 2 → 3 | 3150 | 414 | 167 |
| Sole Plaza Lift | dab82e1e-28be-44a9-81fb-3ff9ac02c77b | 1 → 2 | 904 | 226 | 92 |
| Sole Produce Cart | c1208e3f-0af3-4c58-b45d-0e40d1cb4d75 | 1 → 2 | 4620 | 706 | 286 |
| Sole Road Chevron | 1e3bee55-9289-4c7b-8c7e-b97dd13ed25d | 2 → 3 | 120 | 64 | 26 |
| Sole Scooter | 97b4ac0a-39e8-4a58-916e-cd2c1b3eb2ed | 2 → 3 | 3926 | 689 | 279 |
| Sole Scooter Courier | 2fe22fdf-b645-4512-8cb7-0d39be8eba21 | 1 → 2 | 1984 | 648 | 264 |
| Sole Summit Campanile | 7ecbc029-6b78-47f2-b299-d7db9442a6d7 | 1 → 2 | 1428 | 287 | 117 |
| Sole Terracotta Villa | ac32c321-4f77-4299-a60b-0221394581af | 1 → 2 | 4544 | 370 | 150 |
| Sole Tricolore Pennants | 129d4549-50a1-4c28-96b5-3df0dc951025 | 1 → 2 | 512 | 146 | 58 |
| Sole Valley Station | d2fa44ac-17cc-49e0-919b-da776a3034a5 | 1 → 2 | 1368 | 414 | 168 |
| Sole Vineyard Row | ca5b6fe7-be40-425b-b930-78b3efc1a564 | 1 → 2 | 1260 | 248 | 100 |

## Messung im Spiel

Edge mit WebGL über ANGLE D3D11 auf RTX 4060 Ti, 1920 × 1080, Grafik Mittel, keine Gegner. Vergleich des alten JSON-Pakets und des synchronisierten Pakets bei gleichem Spielcode. Nach Aufwärmen 14 Durchläufe je Variante, abwechselnd AB und BA. Pro Durchlauf 384 gleichmäßig verteilte Kamerapositionen über 3.667 m bei gesetzten 42 m/s, links an den Verkehrsinseln und durch die unteren Arkaden. Der Test ruft die Renderfunktion einschließlich HUD und Effekten auf und wartet per WebGL-Readback vor und nach jedem Durchlauf. Die Zeiten geben den Durchsatz des Renderpfads an. Fahrphysik, Netzwerk und Bildschirmpräsentation sind ausgenommen.

| Messwert | Original | Sonnenküste |
|---|---:|---:|
| Mittlere Zeit pro Bild | 2,039 ms | 2,164 ms |
| Median der Durchlaufmittel | 2,119 ms | 2,076 ms |
| Mittlere Dreieckszahl pro Bild | 269.329 | 287.310 |
| Mittlere Draw Calls | 189,815 | 189,812 |
| Binärpaket in Bytes | 878.756 | 1.468.876 |
| gzip in Bytes | 221.182 | 469.745 |
| Mittlere reine Binärdekodierung | 0,053 ms | 0,051 ms |

Die mittlere Renderzeit steigt um 6,1 %. Die Streuung ist deutlich größer als die Differenz der Mittelwerte. Im einzelnen lokalen Ladevorgang brauchte das JSON-Paket mit Validierung 56 bzw. 67 ms und der Szenenaufbau 732 bzw. 752 ms. Die alte Datei wurde dabei im Browser-Test eingespielt, die neue direkt über Vite geladen. Die Ladezeiten sind deshalb nur Orientierungswerte. Ein Test auf schwächerer Hardware steht aus.

| Durchlauf | Original in ms pro Bild | Sonnenküste in ms pro Bild |
|---|---:|---:|
| 1 | 2.095 | 2.283 |
| 2 | 2.421 | 1.983 |
| 3 | 2.300 | 2.002 |
| 4 | 1.837 | 1.891 |
| 5 | 1.876 | 2.086 |
| 6 | 2.157 | 2.207 |
| 7 | 2.067 | 2.133 |
| 8 | 2.226 | 2.631 |
| 9 | 2.311 | 2.066 |
| 10 | 1.574 | 1.600 |
| 11 | 2.496 | 1.953 |
| 12 | 1.541 | 1.504 |
| 13 | 1.510 | 3.377 |
| 14 | 2.143 | 2.584 |
