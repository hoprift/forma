# Apex Rush · Sonnenküste

Stand 18. Dezember 2026. Auf den [Pilot Monte Sole](Monte-Sole.md) folgen 799 neue Revisionen. Zusammen mit dessen 31 Modellen umfasst die Umstellung 830 verschiedene Forma-IDs. Quellen sind die bisherigen freigegebenen Forma-Rezepte aus den unten aufgeführten Paketen. Die Modelle für die Spielerfahrzeuge und deren Tuning bleiben im unveränderten Paket fleet.

## Umsetzung

Die neuen Varianten nutzen je nach Bauteil eine Fase, eine eingelassene Fläche, Glasrahmen, gedrehte Profile, modelliertes Blattwerk, facettierte Felsen oder gerundete Körper. Farbverläufe stehen in den Vertexfarben. Die Ausgangsgeometrie bleibt für die Fernansicht erhalten oder ist als eigenes vereinfachtes Rezept hinterlegt. Bei 33 Props blieb die Zahl der Dreiecke im Nahmodell gleich, etwa bei flachen Streckenmarkierungen. Sieben Neuentwürfe basieren auf den vorangegangenen Studio-Studien für Rio, Sakura und Jungle. 14 Modelle behalten ihre animierten Gruppen. Alle ID- und Revisionsangaben beziehen sich auf die Forma-Bibliothek.

Der Rollout nutzt die Racing-Synchronisation. Für Sole Produce Cart und Sole Scooter Courier nutzt Dubai jetzt ebenfalls die im Pilot gespeicherten Revisionen. Die temporären Freigaben nur für Monte Sole wurden entfernt. Das Paket sole blieb identisch. Für ein Zurücksetzen gelten die Basisrevisionen der Tabelle und bei den beiden gemeinsam genutzten Sole-Props die im Pilot dokumentierten Vorgänger für Dubai.

## Kontrolle

- Nahmodelle mit den drei Studio-Referenzen verglichen. Alle 799 Nahmodelle ohne Audit-Warnung, höchstens 4.854 Dreiecke. Für komplexe Modelle wurden weitere Ansichten erstellt.
- 2.397 GLB-Rückimporte mit identischen Positions- und Farbattributen. In den vereinfachten Stufen sind 3.195 deckungsgleiche, gegensinnig orientierte Dreieckspaare enthalten. Keine gleichgerichteten Dubletten oder Dreiecke ohne Fläche. Dünne Flächen bleiben im Spiel aus beiden Richtungen sichtbar.
- Das Fehlerlimit der Vereinfachung schützt unter anderem den Bonusstern, Schriftzüge und gestreifte Markisen. Bei einem Modell haben Nah- und Mittelstufe, bei 13 Modellen Mittel- und Fernstufe gleich viele Dreiecke.
- Die 20 weiteren Strecken einschließlich specials wurden mit dem synchronisierten Paket im lokalen Spiel geladen und alle Revisionsnummern verglichen. Für die Werkstatt wurde das Laden der 14 Modelle geprüft. Der Racing-Test reproduziert alle Pakete bytegenau.

## Messung

Edge, RTX 4060 Ti, 1.600 × 900 Pixel, mittlere Grafik, keine Gegner. Je Fassung und Strecke zwei Durchläufe zu je 96 Positionen, abwechselnd Original, neu, neu und Original. Vorgegebene Fahrerkamera bei 42 m/s, 40 Aufwärmbilder und WebGL-Readback je Messblock. Die Zeiten schließen HUD und Effekte ein. Fahrphysik und Bildschirmausgabe sind ausgenommen. Die Messung fand zum Teil gleichzeitig mit anderen Prüfungen statt. Einzelne Streckenzeiten sind anfällig für Ausreißer. Sie erlauben keine verlässliche FPS-Prognose. Der Pilot wurde separat bei anderer Auflösung geprüft.

Im Mittel 276.288 → 286.995 Dreiecke, 199,33 → 199,32 Draw Calls und 2,91 → 2,99 ms pro Bild. Die Summe der 22 geänderten Binärpakete steigt von 21,35 auf 37,13 MB, mit gzip von 5,24 auf 11,35 MB. Streckenübergreifende Modelle zählen pro Paket. Das Spiel lädt die Pakete nach Bedarf.

| Paket | Props | gzip vorher (B) | gzip neu (B) | Dreiecke vorher | Dreiecke neu | ms vorher | ms neu |
|---|---:|---:|---:|---:|---:|---:|---:|
| Cairo | 48 | 552.383 | 978.989 | 624.290 | 658.820 | 3,59 | 4,09 |
| Neon Coast | 69 | 322.485 | 823.458 | 254.863 | 267.123 | 3,52 | 3,37 |
| Glacier Pass | 20 | 77.146 | 186.924 | 206.118 | 210.624 | 2,37 | 2,37 |
| Red Mesa | 41 | 284.556 | 605.352 | 202.376 | 209.933 | 1,76 | 1,74 |
| Midnight Port | 42 | 202.266 | 527.951 | 192.953 | 203.192 | 1,83 | 1,99 |
| Dubai Sunset | 73 | 673.653 | 1.246.388 | 300.336 | 322.512 | 2,82 | 3,24 |
| Sakura Hills | 27 | 130.777 | 356.860 | 267.003 | 300.338 | 3,33 | 2,98 |
| Volcanic Rift | 20 | 100.593 | 203.987 | 198.923 | 202.301 | 2,94 | 3,10 |
| Hawaii Breakers | 22 | 80.408 | 201.931 | 246.181 | 249.487 | 2,68 | 2,44 |
| Afrika Safari | 32 | 261.117 | 589.331 | 777.703 | 781.624 | 5,25 | 5,51 |
| Moon Drift | 21 | 107.858 | 224.454 | 169.631 | 171.281 | 2,71 | 2,92 |
| Santorini Blue | 32 | 168.175 | 382.311 | 176.431 | 179.698 | 2,51 | 2,57 |
| Vegas Jackpot | 37 | 196.297 | 424.064 | 173.171 | 180.697 | 2,69 | 2,94 |
| Jungle Escape | 26 | 155.600 | 366.133 | 229.774 | 235.110 | 2,68 | 2,83 |
| Atlantis | 27 | 205.679 | 394.654 | 184.122 | 189.522 | 1,77 | 1,73 |
| Pirate Bay | 27 | 176.436 | 375.896 | 170.453 | 177.223 | 1,55 | 1,41 |
| Mega Factory | 33 | 163.870 | 393.198 | 186.252 | 195.286 | 2,61 | 2,38 |
| Medieval Madness | 30 | 207.418 | 440.441 | 204.579 | 209.003 | 2,73 | 3,05 |
| Leipzig Stadtring | 113 | 574.638 | 1.264.103 | 249.463 | 254.809 | 4,25 | 4,53 |
| Rio de Janeiro | 70 | 455.828 | 1.076.539 | 511.136 | 541.318 | 4,53 | 4,71 |
| specials | 27 | 91.103 | 181.161 | – | – | – | – |
| workshop | 14 | 53.894 | 109.173 | – | – | – | – |

## Revisionsliste

| Modell | Pakete | Forma-ID | Revision | Nah | Mittel | Fern | Änderung |
|---|---|---|---:|---:|---:|---:|---|
| Cairo Bunting | cairo, dubai | fb9d5c4e-9392-4110-a471-9acd8aac699d | 1 → 2 | 228 | 122 | 51 | Farb- und Lichtdetails |
| Cairo Cafe | cairo, dubai | 066ef299-0702-49f2-a8c5-35d0c25670e7 | 1 → 2 | 2104 | 604 | 246 | Profil und Farbe |
| Cairo Carpet Shop | cairo, dubai | a36d3d9c-b129-4002-8077-3c6c0715bac1 | 1 → 2 | 4084 | 1170 | 476 | Profil und Farbe |
| Cairo Citadel Mosque | cairo | 1d67119f-c701-47b2-9905-c1813d6ece98 | 1 → 2 | 2664 | 746 | 303 | Profil und Farbe |
| Cairo Clay Jars | cairo, dubai | 256eb148-03c8-4d79-83f4-bbb9d79d8c3b | 1 → 2 | 936 | 505 | 203 | Farb- und Lichtdetails |
| Cairo Date Palm | cairo, dubai | 6b348fd2-1dff-4dc4-b09c-12c2982a083f | 1 → 2 | 1380 | 572 | 233 | Profil und Farbe |
| Cairo Desert Falcon | cairo | d4cfacd0-02b1-4e8d-afb1-65f0ec134cd3 | 1 → 2 | 424 | 94 | 38 | Profil und Farbe |
| Cairo Desert Grass | cairo | 0d129f8a-a214-4cb4-8d4e-b123049309a7 | 1 → 2 | 168 | 90 | 36 | Farb- und Lichtdetails |
| Cairo Desert Pavilion | cairo | 48b2802b-e17c-4a8d-9b08-5ef851a6e0ba | 1 → 2 | 1608 | 456 | 186 | Profil und Farbe |
| Cairo Desert Rover | cairo | 806ee517-1470-4eba-817a-742e91122ef0 | 1 → 2 | 1812 | 568 | 230 | Profil und Farbe |
| Cairo Desert Standard | cairo, dubai | c3db034f-47e2-4a45-bb0f-ca3aad85b6fa | 1 → 2 | 536 | 142 | 58 | Profil und Farbe |
| Cairo Dovecote | cairo | 5d847ff4-3e09-42b9-b1da-60728cde08d1 | 1 → 2 | 4420 | 2326 | 946 | Profil und Farbe |
| Cairo Downtown | cairo | 50861c6d-39d8-4ab7-b8ab-6d1ff669fb27 | 1 → 2 | 3072 | 876 | 356 | Profil und Farbe |
| Cairo Dromedary | cairo, dubai | e2338573-617e-4430-961f-7c0944d38b9f | 1 → 2 | 4592 | 1038 | 413 | Profil und Farbe |
| Cairo Felucca | cairo | c38fbf32-287b-471b-bdbf-f46ac7fcbd2e | 1 → 2 | 384 | 154 | 61 | Profil und Farbe |
| Cairo Fishing Jetty | cairo | d0b3533a-fba9-453d-95d1-c607d43ec542 | 1 → 2 | 4760 | 1100 | 446 | Profil und Farbe |
| Cairo Fishing Skiff | cairo | c644047b-0742-43b1-b309-4fe21c40f79d | 1 → 2 | 2044 | 558 | 306 | Profil und Farbe |
| Cairo Giza Pyramid | cairo | 0e734ea0-bd19-4196-9d1a-61dfb1767e41 | 1 → 2 | 428 | 208 | 92 | Profil und Farbe |
| Cairo Great Sphinx | cairo | ccaf9271-0f62-431a-94f3-d7d7a200a547 | 1 → 2 | 4288 | 1812 | 738 | Profil und Farbe |
| Cairo Lantern | cairo, dubai | 61ba39a7-3430-4731-82b1-f6889d6e67e7 | 1 → 2 | 892 | 210 | 85 | Profil und Farbe |
| Cairo Lotus | cairo | 2618071b-8b61-422f-a376-4e38264aa522 | 1 → 2 | 476 | 192 | 78 | Profil und Farbe |
| Cairo Lotus Gate | cairo | df98299d-0295-4855-ac52-1ae7da6190fe | 1 → 2 | 4628 | 1220 | 496 | Profil und Farbe |
| Cairo Metro | cairo | b9399bfd-b007-4024-9224-b6d3e75d7ad9 | 1 → 2 | 1156 | 330 | 134 | Profil und Farbe |
| Cairo Metro Pier | cairo | affd3410-4151-4950-8cd6-f00b14c9f818 | 1 → 2 | 200 | 38 | 14 | Profil und Farbe |
| Cairo Nile Angler | cairo | 0151a12a-90cb-45ba-b205-b9f100615a0e | 2 → 3 | 1008 | 345 | 140 | Profil und Farbe |
| Cairo Nile Fig | cairo | 0ea92adb-2ea7-46b3-8469-9785f0fc63b4 | 1 → 2 | 1220 | 378 | 154 | Profil und Farbe |
| Cairo Nile Heron | cairo | 244a4b2d-6a77-4dea-bb66-3b2688d55856 | 1 → 2 | 1476 | 440 | 178 | Profil und Farbe |
| Cairo Nile Houseboat | cairo | b1b96b2e-8ff6-4012-bf95-21930b9bbe97 | 1 → 2 | 1832 | 773 | 315 | Profil und Farbe |
| Cairo Nubian House | cairo | 711d4cf2-1e96-48c9-8eca-45d7794bb2fc | 1 → 2 | 2732 | 764 | 310 | Profil und Farbe |
| Cairo Oasis Spring | cairo | 4fc2e528-101e-4a4d-8944-87e2e2ae49c2 | 1 → 2 | 1084 | 307 | 125 | Profil und Farbe |
| Cairo Obelisk | cairo | f873c260-528a-4e46-a1db-8d3db00f401e | 1 → 2 | 836 | 278 | 112 | Profil und Farbe |
| Cairo Palm Planter | cairo, dubai | 983e1530-1f81-4fd6-be6e-cfc22c02399b | 1 → 2 | 1352 | 352 | 143 | Profil und Farbe |
| Cairo Papyrus | cairo | 39bc4a39-bfb9-450e-b19e-0aa7fe6aacc6 | 1 → 2 | 532 | 287 | 117 | Farb- und Lichtdetails |
| Cairo Pigeon | cairo, dubai | 2b6666f0-cb33-4b5f-a45c-380dfa2ab398 | 1 → 2 | 960 | 226 | 92 | Profil und Farbe |
| Cairo Reed Bed | cairo | 53008d45-551b-4f3d-a98a-ddccc6577f8b | 1 → 2 | 1844 | 588 | 240 | Profil und Farbe |
| Cairo Rope Barrier | cairo, dubai | 78ba5e08-dd71-4439-8bfa-5bd7807fb8be | 1 → 2 | 476 | 122 | 50 | Profil und Farbe |
| Cairo Rug | cairo | b6f7b8a0-12bc-419b-9401-0a6e3242e11e | 1 → 2 | 262 | 141 | 57 | Farb- und Lichtdetails |
| Cairo Ruined Wall | cairo | 74cb1bc6-b83f-44e8-9feb-0089954ed6f6 | 1 → 2 | 1836 | 990 | 402 | Farb- und Lichtdetails |
| Cairo Sandstone Stack | cairo | 719c5a15-2ce3-4a2d-bee2-3720e9db307d | 1 → 2 | 168 | 160 | 54 | Farb- und Lichtdetails |
| Cairo Spectator | cairo, dubai | 33b683d5-8164-407c-99bc-3d9cdd10b2da | 1 → 2 | 1176 | 264 | 107 | Profil und Farbe |
| Cairo Spice Stall | cairo, dubai | b4845e4a-1ade-4623-9c2d-f305a45590fb | 1 → 2 | 4028 | 1164 | 858 | Profil und Farbe |
| Cairo Sunrise Balloon | cairo, dubai | 96ea2f5d-5e71-4599-aeb3-da611ed82d9f | 1 → 2 | 904 | 279 | 114 | Profil und Farbe |
| Cairo Taxi | cairo, dubai | bf3be074-5156-447a-b607-98fd3df0f080 | 1 → 2 | 1660 | 542 | 220 | Profil und Farbe |
| Cairo Terrace | cairo | 085d9f68-fe47-4c57-8d45-1ab8b8ce3758 | 1 → 2 | 1696 | 410 | 166 | Profil und Farbe |
| Cairo Tower | cairo | 357d7cdc-830a-43db-96a0-eaffedb26b08 | 1 → 2 | 3840 | 1148 | 468 | Profil und Farbe |
| Cairo Vendor | cairo, dubai | 383700d4-1356-4249-937b-4d25fa982a1c | 1 → 2 | 1612 | 364 | 147 | Profil und Farbe |
| Cairo Viaduct | cairo | cb4a6c84-9f1d-438d-baa7-c8aee3b21252 | 1 → 2 | 424 | 194 | 78 | Profil und Farbe |
| Cairo Visitors | cairo, dubai | 6397387a-8162-48a8-83f6-f4ad412ad99f | 1 → 2 | 3200 | 746 | 304 | Profil und Farbe |
| Bay Bridge Beacon Pier | coast2 | 98384766-0e33-4c16-8f52-82ee64c0dd24 | 1 → 2 | 368 | 72 | 28 | Profil und Farbe |
| Bay Bridge Leaf | coast2 | 5ffc24e4-d60d-4965-95aa-63a257d3a8bc | 1 → 2 | 1352 | 400 | 162 | Profil und Farbe |
| Bay Bridge Side Beam | coast2 | d7576678-4f37-4206-b152-ab7f4e9357e8 | 1 → 2 | 296 | 142 | 58 | Profil und Farbe |
| Bay Hotel Exit Beam | coast2 | 7bbf6748-8b55-41b6-bcfc-2f96a13e0183 | 1 → 2 | 976 | 284 | 116 | Profil und Farbe |
| Bay Jump Abutment | coast2 | 6cff0aea-c52f-4e63-8bf2-437f6a051c7c | 1 → 2 | 428 | 110 | 44 | Profil und Farbe |
| Coast Agave | coast2 | f73cd7e2-54cc-4752-9d00-8baf575a32ec | 1 → 2 | 740 | 200 | 200 | Profil und Farbe |
| Coast Aquarium Tunnel | coast2 | 38bace76-ac16-4de6-8377-177cf493d7a7 | 1 → 2 | 888 | 258 | 104 | Profil und Farbe |
| Coast Banner Plane | coast2, dubai | 536948c7-856e-41f9-b789-64f67b78bfe9 | 1 → 2 | 1168 | 336 | 136 | Gelenke erhalten |
| Coast Bougainvillea Apricot | coast2, dubai | efab4a2d-c4cd-46b0-82cf-e90781021ce0 | 1 → 2 | 460 | 220 | 48 | Profil und Farbe |
| Coast Bougainvillea Rosa | coast2, dubai | 42d9becf-8c8d-4b82-a265-1e2f339cbe68 | 1 → 2 | 460 | 220 | 48 | Profil und Farbe |
| Coast Boulevard Planter | coast2 | 77ca5483-bf36-479f-9603-03ea8226272b | 1 → 2 | 452 | 96 | 76 | Profil und Farbe |
| Coast Bypass Hotel Bay | coast2 | 43c05976-3bf2-48c3-b99e-8fdd987a1aa6 | 1 → 2 | 908 | 264 | 108 | Profil und Farbe |
| Coast Cabana | coast2 | 632beb5c-64d9-46ce-bebd-fc1a81354012 | 1 → 2 | 636 | 182 | 74 | Profil und Farbe |
| Coast Cafe Set | coast2, dubai | 1658aeda-3822-46a1-99e6-a1e388b2a4c7 | 1 → 2 | 1196 | 364 | 147 | Profil und Farbe |
| Coast Club Gallery | coast2 | 98da4838-8a01-4120-9c79-88305dbf8200 | 1 → 2 | 468 | 148 | 60 | Profil und Farbe |
| Coast Club Locker | coast2 | 3cdfda76-ee78-4338-8596-a3e2e559b5b9 | 1 → 2 | 380 | 84 | 34 | Profil und Farbe |
| Coast Coral Fins | coast2 | 9e1e1d5d-0fc3-4844-89b3-bd10b012c132 | 1 → 2 | 612 | 174 | 70 | Profil und Farbe |
| Coast Dancer Azure | coast2, dubai | a6ce50e3-70a1-4f89-be5f-b32a57bb3a0e | 1 → 2 | 1028 | 232 | 94 | Gelenke erhalten |
| Coast Dancer Berry | coast2, dubai | c21cd7d7-6266-402a-aedf-6e170df50012 | 1 → 2 | 1036 | 234 | 94 | Gelenke erhalten |
| Coast Dancer Lime | coast2 | be8f54a0-33da-4ddc-84c8-548aae884cb6 | 1 → 2 | 900 | 232 | 94 | Gelenke erhalten |
| Coast Dancer Mango | coast2 | 82bb565b-fc05-4b08-ad6b-77c124d20acd | 1 → 2 | 1036 | 234 | 94 | Gelenke erhalten |
| Coast Day Sailer | coast2, dubai | 0224144f-5440-43b8-b9fc-22f18eab8109 | 1 → 2 | 2124 | 606 | 246 | Profil und Farbe |
| Coast Dolphin | coast2 | c453d0c9-eb95-46ad-b2f7-c566e0631d30 | 1 → 2 | 948 | 251 | 102 | Profil und Farbe |
| Coast Drum Hotel | coast2 | 46cdb20f-e282-409e-9487-acd81fb83ca3 | 1 → 2 | 1548 | 442 | 180 | Profil und Farbe |
| Coast Festival Deck | coast2, dubai | 4d311269-2b9f-4f28-b692-62cef753f774 | 1 → 2 | 88 | 16 | 16 | Profil und Farbe |
| Coast Festival Lights | coast2, dubai | 841d9176-bf6e-4b61-9ff0-e45979cf8295 | 1 → 2 | 1524 | 448 | 182 | Profil und Farbe |
| Coast Flight Banner | coast2 | 9c68cb30-cb2a-4ec0-bd0d-8fe2d6d627a2 | 1 → 2 | 2392 | 686 | 278 | Profil und Farbe |
| Coast Fuel Plaza | coast2 | 3a221883-3489-41fe-8ed1-f7697934ab34 | 1 → 2 | 828 | 238 | 96 | Profil und Farbe |
| Coast Fuel Pump | coast2 | f5b274aa-cc1f-4ce3-b701-a7adecf64dec | 1 → 2 | 928 | 240 | 98 | Profil und Farbe |
| Coast Gas Pylon | coast2 | 092f5092-1130-4157-a7ca-b3645de0511d | 1 → 2 | 704 | 206 | 84 | Profil und Farbe |
| Coast Hotel Porte Cochere | coast2 | f1d2b2ce-f1d5-44b3-ac2e-fd8c78e98ba5 | 1 → 2 | 600 | 172 | 70 | Profil und Farbe |
| Coast Jet Rider | coast2 | 47350d69-c98d-43fb-b831-a36bbb8830ad | 1 → 2 | 464 | 192 | 54 | Profil und Farbe |
| Coast Jet Ski | coast2 | 6702cadf-75a4-4b86-92f6-985bf430c807 | 1 → 2 | 592 | 172 | 70 | Profil und Farbe |
| Coast Lap Pool | coast2 | d6fda092-5589-4913-a383-926cfe4db5a5 | 1 → 2 | 672 | 228 | 92 | Profil und Farbe |
| Coast Lowrider Cherry | coast2 | 5c6cf143-4bbe-4166-a925-ee3eef14eb87 | 1 → 2 | 2324 | 676 | 274 | Gelenke erhalten |
| Coast Lowrider Honey | coast2 | e810a89c-b9f2-4064-97d2-bf2b11471980 | 1 → 2 | 2368 | 682 | 278 | Gelenke erhalten |
| Coast Lowrider Lagoon | coast2 | f8a7cbd8-fbd0-4720-851c-12508fe50c37 | 1 → 2 | 2368 | 682 | 278 | Gelenke erhalten |
| Coast Lowrider Mint | coast2 | 9ac84134-8b1c-4ac0-bbdd-fb490b8555af | 1 → 2 | 2324 | 676 | 274 | Gelenke erhalten |
| Coast Lowrider Sunset | coast2 | ec0ccf4e-9f34-4838-8086-dde543a2edea | 1 → 2 | 2324 | 676 | 274 | Gelenke erhalten |
| Coast Lowrider Violet | coast2 | 400cd0bd-313b-4746-b5d4-a3238f9d67b2 | 1 → 2 | 2368 | 682 | 278 | Gelenke erhalten |
| Coast Mint Apartment Block | coast2 | 2b7bf352-b7e5-4aed-aee1-6f55233d20d5 | 1 → 2 | 1464 | 436 | 176 | Profil und Farbe |
| Coast Ocean Coral | coast2 | 3042d2b5-6100-4f8f-abdc-b57e586c4882 | 1 → 2 | 1900 | 576 | 234 | Profil und Farbe |
| Coast Ocean Drive Sign | coast2 | a2b76e76-b655-48b1-993f-cd2bfc621823 | 1 → 2 | 840 | 246 | 100 | Profil und Farbe |
| Coast Ocean Lagoon | coast2 | 8352ec04-e0d0-4b9a-8244-df34eb1db602 | 1 → 2 | 2276 | 688 | 280 | Profil und Farbe |
| Coast Ocean Lilac | coast2 | ccf24a92-76f2-44ac-89bd-d351b0237fe6 | 1 → 2 | 2096 | 596 | 242 | Profil und Farbe |
| Coast Ocean Mango | coast2 | d0d43629-71ad-4247-9eb0-add48e2aea2e | 1 → 2 | 1216 | 340 | 146 | Profil und Farbe |
| Coast Ocean Palm | coast2 | aa049d3f-7278-4b46-b33a-6b0bcb37d440 | 1 → 2 | 1592 | 380 | 166 | Profil und Farbe |
| Coast Ocean Pearl | coast2 | d2a10d3f-a4fc-4cdf-9f88-29f8bd30772e | 1 → 2 | 1564 | 446 | 182 | Profil und Farbe |
| Coast Ocean Rose | coast2 | 18f0ef57-72b5-4e4c-a61d-b093739b0336 | 1 → 2 | 1724 | 446 | 182 | Profil und Farbe |
| Coast Ocean Sun | coast2 | 036785c6-b23e-4adc-8352-926900c56912 | 1 → 2 | 1756 | 500 | 204 | Profil und Farbe |
| Coast Party Yacht | coast2, dubai | 5af32c03-86dd-4d25-932b-d811ab8cd26b | 1 → 2 | 1704 | 515 | 210 | Profil und Farbe |
| Coast Pearl Rotunda | coast2 | 103c1575-5be5-4f2d-bd00-9a7eab743777 | 1 → 2 | 1396 | 398 | 162 | Profil und Farbe |
| Coast Pool Lounger | coast2 | 810f152a-6b6d-4a5c-9850-601568d60e41 | 1 → 2 | 460 | 122 | 50 | Profil und Farbe |
| Coast Promenade Light | coast2, dubai | f4cd39e0-fb9a-4bd4-aba3-e114ab6c1a6c | 1 → 2 | 644 | 174 | 70 | Profil und Farbe |
| Coast Promenade Parasol | coast2 | f621ac92-7c1f-4ab6-9a0f-e4aec46b24de | 1 → 2 | 640 | 302 | 122 | Profil und Farbe |
| Coast Ribbon Apartments | coast2 | b30482d6-f456-451c-9d08-16c4f996ad9f | 1 → 2 | 940 | 284 | 132 | Profil und Farbe |
| Coast Sea Spray | coast2 | 0929cb89-9825-470a-902f-754495cfd2ba | 1 → 2 | 80 | 20 | 20 | Profil und Farbe |
| Coast Service Shelter | coast2 | 11317f2b-fef5-4340-ab74-f55da4949915 | 1 → 2 | 392 | 72 | 28 | Profil und Farbe |
| Coast Skytrain | coast2 | 9686c8b1-ab22-4009-9d52-6982e6d473dd | 1 → 2 | 772 | 226 | 92 | Profil und Farbe |
| Coast Skytrain Beam | coast2 | 5299bf66-d400-4269-a037-26c8a86cd25d | 1 → 2 | 176 | 32 | 16 | Profil und Farbe |
| Coast Skytrain Pier | coast2 | 4559f211-cf10-4eab-9384-62706a966492 | 1 → 2 | 220 | 36 | 12 | Profil und Farbe |
| Coast Speaker Stack | coast2, dubai | 99e1dbdd-70ee-42cf-8211-ba9053dd39e6 | 1 → 2 | 636 | 192 | 78 | Profil und Farbe |
| Coast Terrace Hotel | coast2 | ea213f60-7b38-4825-bc7b-6436bab6f19d | 1 → 2 | 1356 | 394 | 160 | Profil und Farbe |
| Coast Triple Terrace | coast2 | 91ad7f77-b1d8-405e-b64d-06f61b29fdc5 | 1 → 2 | 1124 | 316 | 128 | Profil und Farbe |
| Coast Twin Motorboat | coast2, dubai | c1125963-b75e-4153-b914-b3f2dfab44ac | 1 → 2 | 832 | 264 | 108 | Profil und Farbe |
| Coast Water Jet | coast2, dubai | ea216eb5-4bc1-44d2-bee5-c8c468e42dcb | 1 → 2 | 618 | 251 | 95 | Profil und Farbe |
| Neon Coast Cooler | coast2 | 3b29ecf0-52db-47bc-b3d3-0d51aa8e8ec1 | 2 → 3 | 1172 | 338 | 130 | Profil und Farbe |
| Neon Coast Light Tower | coast2 | c8f7b505-adc9-431e-a193-e160261aff05 | 1 → 2 | 3388 | 975 | 397 | Profil und Farbe |
| Vegas Neon Corner Light | coast2 | 288e084b-bac5-4283-97e0-6d9e3aa645a3 | 1 → 2 | 420 | 96 | 38 | Profil und Farbe |
| Alpine Chalet Chimney | alpine | 4cf84531-ddb7-41bc-b0e0-f2b0178509ad | 1 → 2 | 428 | 112 | 44 | Profil und Farbe |
| Alpine Ice Blocks | alpine | fa43b680-cded-49eb-a492-aa73daeeecc2 | 2 → 3 | 568 | 168 | 68 | Profil und Farbe |
| Alpine Lift Cabin | alpine | e50d2842-af46-4fec-b6c3-f5f26edc51fa | 1 → 2 | 760 | 220 | 88 | Profil und Farbe |
| Alpine Lift Terminal | alpine | a055316e-dc16-4201-b5f5-f95af9e57557 | 1 → 2 | 544 | 154 | 62 | Profil und Farbe |
| Alpine Rail Fence | alpine | 210b894a-e6f8-4ba7-a17b-b01f4d79c0cb | 1 → 2 | 628 | 182 | 74 | Profil und Farbe |
| Alpine Snow Rocks | alpine | 2476c191-7a46-4f73-9e3b-1cd7b72e1198 | 1 → 2 | 760 | 226 | 88 | Profil und Farbe |
| Chalet Balcony | alpine | b4697925-7f51-4f87-93aa-c48da45f7bb4 | 1 → 2 | 732 | 212 | 86 | Profil und Farbe |
| Chalet Ribbon Window | alpine | 370a171e-6980-40ca-9dbc-7c1933d5b07a | 1 → 2 | 328 | 90 | 36 | Profil und Farbe |
| Glacier Avalanche Ball | alpine | 55785a76-40dd-4ac0-9ceb-6b89792b0d06 | 1 → 2 | 520 | 280 | 280 | Profil und Farbe |
| Glacier Breakaway Ice | alpine | d14e7623-9ccb-4cd5-b29d-43d326712a4b | 1 → 2 | 560 | 172 | 70 | Profil und Farbe |
| Glacier Bypass Ridge | alpine | 732f5c60-333a-490b-a206-a07fa244ac2a | 1 → 2 | 380 | 140 | 104 | Profil und Farbe |
| Glacier Chalet Roof | alpine | 2769921a-f574-4480-8728-a1f4c905dbb4 | 1 → 2 | 724 | 234 | 94 | Profil und Farbe |
| Glacier Crystal Spire | alpine | cf0507bf-bdd1-47df-8933-436d79049788 | 1 → 2 | 528 | 186 | 76 | Profil und Farbe |
| Glacier Downhill Racer | alpine | f625cefc-cb16-43cd-854e-754a24f333d3 | 1 → 2 | 1480 | 520 | 212 | Profil und Farbe |
| Glacier Gallery Bay | alpine | 3b8ba409-b244-4caf-a3d5-14d89f3c29b6 | 1 → 2 | 384 | 76 | 30 | Profil und Farbe |
| Glacier Pendant Ice | alpine | a6dc6146-e511-47dc-8435-5ec2523704d4 | 1 → 2 | 484 | 163 | 65 | Profil und Farbe |
| Glacier Snow Cabin | alpine | 95d70363-339c-4487-8234-fd68f73193b3 | 1 → 2 | 940 | 250 | 102 | Profil und Farbe |
| Glacier Snow Fir | alpine | 5e41186c-265e-4988-80fd-54f16bcfdb44 | 1 → 2 | 1240 | 324 | 132 | Profil und Farbe |
| Glacier Snowplow | alpine | e6fdef38-e951-413e-a3dc-1525d3df82f1 | 1 → 2 | 2348 | 670 | 272 | Profil und Farbe |
| Glacier Timber Chalet | alpine | 4a767dda-c598-47bd-ae3f-1bf567dd25c1 | 1 → 2 | 1500 | 428 | 174 | Profil und Farbe |
| Copper Mine Cage | mesa | 71cbb80e-face-4d99-b56a-b5714190f2f1 | 1 → 2 | 788 | 230 | 93 | Profil und Farbe |
| Copper Mine Headframe | mesa | 7fd2f106-f094-4d62-8077-3617224c4543 | 1 → 2 | 748 | 212 | 86 | Profil und Farbe |
| Express Y Viaduct | mesa | 7b95607b-d914-4f8f-af31-f81904a9945b | 1 → 2 | 312 | 64 | 26 | Profil und Farbe |
| Mesa Barrel | mesa | 80aa98fc-393b-4aeb-9f42-7587bdc927b4 | 2 → 3 | 3044 | 930 | 378 | Profil und Farbe |
| Mesa Boxcar | mesa | 252ad6b9-9ceb-4cd8-ad2d-5121b4bb6a7c | 1 → 2 | 1512 | 436 | 176 | Profil und Farbe |
| Mesa Breakaway Fence | mesa | 8b4dabbd-17f3-4e1a-98c7-e0c385a24c55 | 1 → 2 | 864 | 292 | 118 | Profil und Farbe |
| Mesa Bypass Timber Truss | mesa | ec88bee4-d6f9-495a-8c69-40623884a569 | 1 → 2 | 492 | 144 | 58 | Profil und Farbe |
| Mesa Canyon Bridge Bluff | mesa | a004fbf8-09e2-4ad6-a505-d4417b5ec074 | 1 → 2 | 540 | 300 | 126 | Profil und Farbe |
| Mesa Chestnut Horse | mesa | e2763096-3643-4af5-8b33-4864e01bceea | 1 → 2 | 2084 | 466 | 190 | Gelenke erhalten |
| Mesa Copper Saloon | mesa | d49999ed-e9e8-4936-8218-f10e78685993 | 1 → 2 | 3652 | 1056 | 430 | Profil und Farbe |
| Mesa Crossing Signal | mesa | b904e3a7-cbab-47bc-a28b-e9442d0290ab | 1 → 2 | 640 | 280 | 274 | Profil und Farbe |
| Mesa Diesel Engine | mesa | 36fc25e3-d59e-40a0-a789-cf439b0134c9 | 1 → 2 | 1724 | 516 | 210 | Profil und Farbe |
| Mesa Flowering Cactus | mesa | ec7986ad-4c1a-4f39-a760-da53560ce167 | 1 → 2 | 1960 | 506 | 206 | Profil und Farbe |
| Mesa Frontier Bank | mesa | da6bd4fc-8e36-45ff-896e-af97ed808f88 | 1 → 2 | 2180 | 640 | 260 | Profil und Farbe |
| Mesa General Store | mesa | 08dd650e-aae2-422f-af61-e1b3acfa7d25 | 1 → 2 | 2144 | 622 | 252 | Profil und Farbe |
| Mesa Highline Freight Van | mesa | 0b7e4336-3ebb-4baa-a9fe-f5846ec9fa7c | 1 → 2 | 1496 | 426 | 174 | Profil und Farbe |
| Mesa Highline Lead Car | mesa | 3b32736a-249e-438c-ac65-8a2d6ee7edb8 | 1 → 2 | 1356 | 386 | 156 | Profil und Farbe |
| Mesa Hitching Rail | mesa | 3ae938b1-98b2-4472-819d-5fa91087346c | 1 → 2 | 284 | 92 | 36 | Profil und Farbe |
| Mesa Layered Bluff | mesa | f2fb05ba-caf9-4717-945d-62d85acd5b8e | 1 → 2 | 760 | 280 | 114 | Profil und Farbe |
| Mesa Miners Cottage | mesa | a36a585c-9008-4c89-a7a2-6035ebd2cabe | 1 → 2 | 576 | 142 | 58 | Profil und Farbe |
| Mesa Ore Bunker | mesa | b5c3dc6b-d1dd-4351-ba8d-d9fb2e9ca7ce | 1 → 2 | 444 | 164 | 108 | Profil und Farbe |
| Mesa Ore Silo | mesa | fddf0bdd-ddd0-4950-90d9-de7cb18d4fcc | 1 → 2 | 856 | 266 | 108 | Profil und Farbe |
| Mesa Ore Trolley | mesa | 880e1948-1c0c-47ad-9676-b1b55e7a57e7 | 1 → 2 | 1680 | 496 | 202 | Profil und Farbe |
| Mesa Painted Escarpment | mesa | cb3ab65a-c803-4f5e-ac9f-0d4daef0fce0 | 1 → 2 | 360 | 218 | 78 | Farb- und Lichtdetails |
| Mesa Post House | mesa | 50394533-e740-4f0f-a34e-82739ab0e973 | 1 → 2 | 2008 | 582 | 236 | Profil und Farbe |
| Mesa Prairie Water Tower | mesa | c12c78f4-a8f0-4482-91bc-d6014490ae60 | 1 → 2 | 1064 | 302 | 122 | Profil und Farbe |
| Mesa Rail Gantry | mesa | bcd1a913-47ee-4f3f-b26e-39dacbb5ff53 | 1 → 2 | 500 | 148 | 60 | Profil und Farbe |
| Mesa Rain Drum | mesa | 056a0a48-5f76-4401-9c37-e18d348d1cc0 | 1 → 2 | 852 | 243 | 99 | Profil und Farbe |
| Mesa Red Scree | mesa | 86269ffd-b76a-4e68-bbdc-f11adf778a47 | 1 → 2 | 360 | 120 | 84 | Profil und Farbe |
| Mesa Rope Bridge Beacon | mesa | 0b9f421e-6ec9-42c9-93ea-4ef8236a0df6 | 1 → 2 | 476 | 136 | 54 | Profil und Farbe |
| Mesa Rope Truss | mesa | dda21c3f-645f-481d-88ab-bc72032a00fb | 1 → 2 | 660 | 200 | 80 | Profil und Farbe |
| Mesa Sandstone Hoodoo | mesa | fad5f253-d916-49b2-8811-70b945347983 | 1 → 2 | 780 | 226 | 92 | Profil und Farbe |
| Mesa Sheriff Office | mesa | 0da2f15b-194f-42c2-b284-d75dd147f6d1 | 1 → 2 | 2592 | 750 | 306 | Profil und Farbe |
| Mesa Soaring Vulture | mesa | ccf06510-2efe-4e05-90ee-73fa3a613443 | 1 → 2 | 1268 | 295 | 118 | Profil und Farbe |
| Mesa Split Plank | mesa | b025d668-9e92-4989-adf8-47761b3eee52 | 1 → 2 | 420 | 126 | 50 | Profil und Farbe |
| Mesa Split Rock | mesa | fe9c9117-0997-4d72-b949-0f516e68c752 | 1 → 2 | 680 | 280 | 114 | Profil und Farbe |
| Mesa Sunset Hotel | mesa | 63fe9fbb-c923-47ba-8cb0-d6259e201dd9 | 1 → 2 | 3452 | 990 | 402 | Profil und Farbe |
| Mesa Track Panel | mesa | ff41655e-d3f1-4413-aef0-97772593cd41 | 1 → 2 | 936 | 298 | 120 | Profil und Farbe |
| Mesa Tumbleweed | mesa | 07870853-e5f4-4377-9d69-e617e06ae61b | 1 → 2 | 2268 | 1224 | 497 | Farb- und Lichtdetails |
| Mesa Unloading Shelter | mesa | 9de865af-f2f0-47e0-a7fa-66bc04786a43 | 1 → 2 | 864 | 224 | 90 | Profil und Farbe |
| Red Mesa Table Butte | mesa | c9a8e18a-99e1-4287-b6a0-697d2adb2b1c | 1 → 2 | 1872 | 504 | 204 | Profil und Farbe |
| Dock 07 Lift Header | port | 2dbb0234-8e4e-4419-93e7-e206560090f0 | 1 → 2 | 1096 | 314 | 128 | Profil und Farbe |
| Dock Banded Freight | port, dubai | 2e5e6e79-4a70-4ba3-93e2-5c1f0df1ae86 | 1 → 2 | 724 | 208 | 84 | Profil und Farbe |
| Dock Breakaway Stack | port | b8eebe22-e110-46e4-a85a-009debfc5ab6 | 1 → 2 | 1228 | 352 | 142 | Profil und Farbe |
| Dock Bypass Cargo Pier | port | 1a41efc0-6f79-4559-8071-11751ef9eb53 | 1 → 2 | 2188 | 654 | 266 | Profil und Farbe |
| Dock Cantilever Crane | port | ba041424-5d1d-4660-9e47-1d7384c4cdf8 | 1 → 2 | 768 | 224 | 90 | Profil und Farbe |
| Dock Cargo Forklift | port, dubai | 15f691fa-e8d5-48f9-953a-5b0d18a58139 | 1 → 2 | 2060 | 584 | 238 | Gelenke erhalten |
| Dock Cold Store | port | 984e8c64-32d4-41de-8369-acb4d63e76e2 | 1 → 2 | 1208 | 336 | 136 | Profil und Farbe |
| Dock Crane Pier | port | 1ca4e47d-915b-4c3f-a708-2ff640366829 | 1 → 2 | 1464 | 418 | 170 | Profil und Farbe |
| Dock Customs Bay | port | d18ea266-ba44-4ce8-a5be-66b03262fa9d | 1 → 2 | 1000 | 288 | 116 | Profil und Farbe |
| Dock Express Viaduct | port | 88890bf0-19ae-4394-b720-1594f0be3d5e | 1 → 2 | 440 | 116 | 46 | Profil und Farbe |
| Dock Floating Crane | port | 3a652a20-a08d-4724-a6f8-53f23138ef02 | 1 → 2 | 1116 | 316 | 128 | Profil und Farbe |
| Dock Freight Container | port | a9e06e1d-170d-41fe-9511-a2f8d0daa8d0 | 1 → 2 | 1148 | 326 | 132 | Profil und Farbe |
| Dock Lane Stop | port | 143176fb-d651-42ea-9737-f5667e582e51 | 1 → 2 | 408 | 98 | 40 | Profil und Farbe |
| Dock Lattice Girder | port | dd0a8e74-335b-40fd-b4c5-966b82759ee5 | 1 → 2 | 760 | 236 | 96 | Profil und Farbe |
| Dock Lift Crash Rail | port | 55605d18-424e-49dc-bf0d-552b04fffee8 | 1 → 2 | 1284 | 468 | 189 | Profil und Farbe |
| Dock Lift Operator Cab | port | ab6ff1e5-a0fb-4fcc-a798-d909f6a68a01 | 1 → 2 | 532 | 156 | 64 | Profil und Farbe |
| Dock Lift Tower | port | 9a86122f-01a2-44f9-b724-c11fd8b87e95 | 1 → 2 | 428 | 110 | 44 | Profil und Farbe |
| Dock Night Offices | port | 20fe63c0-0f23-4399-b3b7-b56800d385f3 | 1 → 2 | 1284 | 364 | 148 | Profil und Farbe |
| Dock Overhead Crane Beam | port | d9734fcc-2b3b-443f-9dd8-ae9e695263b2 | 1 → 2 | 912 | 284 | 116 | Gelenke erhalten |
| Dock Parcel Conveyor | port | 56bfc106-d411-45a4-8867-adca29387b4c | 1 → 2 | 2412 | 718 | 292 | Profil und Farbe |
| Dock Parcel Picker | port | 7ca05782-6095-4f74-b96f-ef5565784c52 | 1 → 2 | 1576 | 452 | 184 | Profil und Farbe |
| Dock Pipe Trestle | port | f000e5ec-dac8-4450-aa6f-4f8f4bcf9e3e | 1 → 2 | 420 | 110 | 44 | Profil und Farbe |
| Dock Rail Terminal | port | 48e24b82-2b93-4aed-909d-662933873267 | 1 → 2 | 1180 | 342 | 138 | Profil und Farbe |
| Dock Tank Farm | port | 100071be-817e-4e09-8cdb-e4398d51ec2d | 1 → 2 | 840 | 288 | 116 | Profil und Farbe |
| Dock Transfer Crane | port | cc655635-7cb9-4475-820b-7dd2d0bdac24 | 1 → 2 | 464 | 128 | 52 | Profil und Farbe |
| Dock Warning Deck | port | 36893036-12c2-4644-a320-bea187c956fc | 1 → 2 | 1456 | 396 | 200 | Profil und Farbe |
| Dock Yard Freight Block | port | 3cffcc40-0727-48f4-949d-61c246f31f11 | 1 → 2 | 2196 | 640 | 260 | Profil und Farbe |
| Docklands Cargo Overpass | port | 92c9a10a-7e97-408c-9af3-5c5e6cd5f101 | 1 → 2 | 1168 | 344 | 140 | Profil und Farbe |
| Docklands Elevated Commuter | port | ffb18c44-dc47-477e-bbbd-7afe90af710c | 1 → 2 | 1304 | 374 | 152 | Profil und Farbe |
| Docklands Metro Coach | port | b0b24aad-9cbd-4c75-b3db-54081d55c6ae | 1 → 2 | 1592 | 452 | 184 | Profil und Farbe |
| Docklands Platform Edge | port | 52bff7c8-9ee8-4e5f-b7ef-7cda94899727 | 1 → 2 | 524 | 264 | 108 | Profil und Farbe |
| Harbour Container Ship | port | 1ae2869f-994b-490d-acd1-a01453ae0067 | 1 → 2 | 1440 | 414 | 168 | Profil und Farbe |
| Metro Cut Retaining Wall | port | bd297aca-29e5-41ed-ae60-1700ee285ab9 | 1 → 2 | 384 | 76 | 30 | Profil und Farbe |
| Midnight Harbour Highrise | port | fd1d35e1-d8bb-40fb-ab87-bd2d77cb6fd2 | 1 → 2 | 1160 | 330 | 134 | Profil und Farbe |
| Port Cargo Box | port | dc400498-766c-4616-8128-cc202fd77004 | 2 → 3 | 1024 | 292 | 118 | Profil und Farbe |
| Port Crane Trolley | port | 92177571-98de-41e2-95d0-8c104b03b39c | 1 → 2 | 1788 | 520 | 212 | Profil und Farbe |
| Port Cut Gallery | port | 9983cbc1-bbe2-491e-a212-e9cfd657c4e9 | 1 → 2 | 744 | 220 | 88 | Profil und Farbe |
| Port Inspection Arm | port | 1db8c382-0742-4a92-acc1-7e48b4d0338e | 1 → 2 | 344 | 68 | 26 | Profil und Farbe |
| Port Mast Light | port, dubai | 55a359ce-2787-454d-9920-e226fda020d7 | 1 → 2 | 1140 | 378 | 154 | Profil und Farbe |
| Port Pilot Launch | port | e09eab0b-f25e-447a-a3fe-7bd1a747a798 | 1 → 2 | 2236 | 645 | 262 | Profil und Farbe |
| Quay Rubber Fender | port | 109aaa83-2134-4d18-a49a-ca71baee0814 | 1 → 2 | 724 | 208 | 84 | Profil und Farbe |
| Quay Two Platform Marker | port | 6673ed67-ba9c-4cb6-aea9-4e24589e888a | 1 → 2 | 768 | 224 | 90 | Profil und Farbe |
| Clara Regatta Buoy | dubai, leipzig | 6b6f735b-9e5f-4db3-bc15-34c516075007 | 1 → 2 | 872 | 449 | 180 | Profil und Farbe |
| Creek Courtyard Villa | dubai | 9187ce23-c43d-45ef-b6ca-3480692aad9f | 1 → 2 | 804 | 196 | 80 | Profil und Farbe |
| Creek Island Platform | dubai | a1442754-eb0f-461c-96f8-51e8035ac22f | 1 → 2 | 412 | 136 | 54 | Profil und Farbe |
| Dubai Arrivals Concourse | dubai | 52f08b0e-77a0-4470-88fc-02f6ed383e4b | 1 → 2 | 692 | 200 | 80 | Profil und Farbe |
| Dubai Avenue Palm | dubai | af298628-2d6e-4e2e-930a-5c6d5aaa7c05 | 1 → 2 | 2004 | 520 | 212 | Profil und Farbe |
| Dubai Boarding Bridge | dubai | 29b73b95-36a7-4723-a30d-26d208256985 | 1 → 2 | 488 | 158 | 64 | Profil und Farbe |
| Dubai Boulevard Shade | dubai | 6e2312ea-d9d4-47b7-9657-d19bc876bafc | 1 → 2 | 344 | 64 | 26 | Profil und Farbe |
| Dubai Broadcast Spire | dubai | 70eb06ea-4dfa-4662-a2aa-69fe83af03dd | 1 → 2 | 856 | 232 | 94 | Profil und Farbe |
| Dubai Case | dubai | 1e14ca76-2641-453b-a2a4-f75c1414f3ee | 2 → 3 | 1168 | 336 | 136 | Profil und Farbe |
| Dubai Creek Ferry | dubai | c93e78e8-6e58-4c56-8b10-462c0c15e21a | 1 → 2 | 524 | 178 | 72 | Profil und Farbe |
| Dubai Frame | dubai | 4447a18a-8428-4357-a215-e9945fb13022 | 1 → 2 | 4340 | 1600 | 652 | Profil und Farbe |
| Dubai Museum of the Future | dubai | 3c2d74f5-d4bb-4b4d-9dbb-6f49e984794e | 1 → 2 | 4696 | 2535 | 1033 | Farb- und Lichtdetails |
| Dubai Office Crown | dubai | 434c415e-4ced-4782-bb7e-383e1d65199c | 1 → 2 | 588 | 166 | 66 | Profil und Farbe |
| Dubai Palm Jumeirah | dubai | ccdbc1d0-6355-4540-a598-1cd8811b09d1 | 2 → 3 | 4364 | 2344 | 958 | Farb- und Lichtdetails |
| Dubai Passenger Jet | dubai | 7ea1e920-7bf8-47db-abec-adc7a6b819c1 | 1 → 2 | 1504 | 432 | 176 | Profil und Farbe |
| Dubai Runway Bent | dubai | f1a30ef9-cd5a-4af1-b582-b18a4ba56b2e | 1 → 2 | 396 | 110 | 44 | Profil und Farbe |
| Dubai Sail Resort | dubai | 4b404283-4bff-46cd-89fd-0f879da72322 | 1 → 2 | 1216 | 348 | 142 | Profil und Farbe |
| Dubai Sky Lobby | dubai | de6f3c96-3972-4e3c-b91d-e3b0dafce81b | 1 → 2 | 828 | 238 | 96 | Profil und Farbe |
| Dubai Spiral Pinnacle | dubai | 9581dde3-5076-4c33-8d10-21686e371a4c | 1 → 2 | 4768 | 1407 | 572 | Profil und Farbe |
| Dune Souk Canvas Roof | dubai | 2158d107-fe2c-4cd4-81ae-cce4144f0cac | 1 → 2 | 436 | 166 | 66 | Profil und Farbe |
| Dune Souk Spice Counter | dubai | 8ec415ed-30ea-448b-b01c-55ca527b13ba | 1 → 2 | 912 | 286 | 116 | Profil und Farbe |
| Harbour Gull | dubai, pirate | 37f6a9e7-4aab-4091-8f8b-f1bba5fd2e2a | 1 → 2 | 920 | 204 | 82 | Profil und Farbe |
| Leipzig Boulevard Compact | dubai, leipzig | 64f52bfe-09fc-4ede-8185-b26c5bcb67a5 | 1 → 2 | 1352 | 384 | 156 | Profil und Farbe |
| Leipzig Traffic Cone | dubai, leipzig | 4a2cec22-cd30-4d3e-8074-568cb93f44e1 | 2 → 3 | 948 | 359 | 145 | Profil und Farbe |
| Messe Cheering Visitor | dubai, leipzig | faac9b36-d0c9-40d5-acf8-19fb54f368fb | 1 → 2 | 860 | 244 | 98 | Profil und Farbe |
| Rio Bus Passenger | dubai, rio | 7e01d9b1-cf7c-43b5-87cd-9216f93e23ce | 1 → 2 | 912 | 216 | 88 | Profil und Farbe |
| Rio Flower Bed | dubai, rio | 71a8b922-33eb-42f0-853a-973f062a1974 | 2 → 3 | 1640 | 426 | 174 | Profil und Farbe |
| Rio Fruit Crate | dubai, rio | e41b94f0-2ce3-4325-8015-3a781d64c895 | 2 → 3 | 2000 | 564 | 230 | Profil und Farbe |
| Rio Juice Kiosk | dubai, rio | ae7ce9b1-6f5d-4885-839e-2b66a57aea4e | 1 → 2 | 1420 | 652 | 652 | Profil und Farbe |
| Rio Promenade Bench | dubai, rio | dc34905f-60a7-4d95-b877-1b790a64515b | 2 → 3 | 1044 | 304 | 124 | Profil und Farbe |
| Rio Promenade Blossom Tree | dubai, rio | ead12e4d-fe16-496b-b393-f1fde9b7f5a9 | 1 → 2 | 1144 | 260 | 106 | Profil und Farbe |
| Rio Shrub Pot | dubai, rio | 21aa8fed-9ed6-4511-bdec-a7dbd5d5583d | 2 → 3 | 1490 | 383 | 215 | Profil und Farbe |
| Rio Taxi | dubai, rio | 7284dd6e-7809-44f5-8887-15ae40f6bb80 | 2 → 3 | 2244 | 640 | 260 | Profil und Farbe |
| Rio Taxi Bay | dubai, rio | 2e924560-ef2b-46da-96c6-bf13cc660a3a | 1 → 2 | 532 | 156 | 64 | Profil und Farbe |
| Rio Ticket Queue | dubai, rio | 7c2e5da8-7074-4bd7-bfc9-f3511b3dc469 | 1 → 2 | 2268 | 648 | 264 | Profil und Farbe |
| Sky Lobby Approach Deck | dubai | 6a6adeaa-098e-4c32-9d90-44db608dc3f7 | 1 → 2 | 332 | 162 | 66 | Profil und Farbe |
| Strip Taxi Sedan | dubai, vegas | 1ccaff46-3cb3-4ff0-b8d6-d02e7401dc37 | 1 → 2 | 1436 | 420 | 170 | Profil und Farbe |
| Old Town Tram | sakura | c8d645a3-a1fe-415f-888c-7dc5bbc67446 | 1 → 2 | 1688 | 488 | 198 | Profil und Farbe |
| Sakura Bamboo Grove | sakura | 655f2f6a-0a35-4dde-8505-25c7efbfc177 | 1 → 2 | 1800 | 464 | 188 | Profil und Farbe |
| Sakura Blossom Tree | sakura | 8c8117aa-6053-4ca8-812e-a7f8129946d9 | 1 → 2 | 4854 | 352 | 142 | Neuentwurf |
| Sakura Breakaway Shoji | sakura | 77c68f8b-43ba-4cd2-8ab7-8fc09509205e | 1 → 2 | 444 | 136 | 54 | Profil und Farbe |
| Sakura Bridge Lantern | sakura | d039c801-a5f1-4ac8-bfe0-1ab75c5818a7 | 1 → 2 | 1706 | 124 | 50 | Neuentwurf |
| Sakura Bullet Cab | sakura | 4e5f3119-bd26-43e0-a3cd-a1ca2f460553 | 1 → 2 | 1392 | 396 | 160 | Profil und Farbe |
| Sakura Covered Fork Gate | sakura | 85706966-fe6d-4a2a-94e9-1cf63a0c2458 | 1 → 2 | 472 | 128 | 52 | Profil und Farbe |
| Sakura Festival Lantern Cable | sakura | dbccd909-5cfc-4f91-bca9-820f014642a4 | 1 → 2 | 2172 | 686 | 278 | Profil und Farbe |
| Sakura Five Tier Pagoda | sakura | 7b75ebfc-5df2-44ed-8366-b30935f5d6cf | 1 → 2 | 1864 | 540 | 220 | Profil und Farbe |
| Sakura Fruit Crate | sakura | c0156e74-d89d-4e92-b3f8-e8062bae55ff | 2 → 3 | 2000 | 564 | 230 | Profil und Farbe |
| Sakura Lantern Row Shop | sakura | 58580500-ed53-49b9-a11d-a42740e282ed | 1 → 2 | 1008 | 292 | 118 | Profil und Farbe |
| Sakura Lantern Torii | sakura | 6a7b87bf-e2a8-4461-9f1f-d5524d1bb4f8 | 1 → 2 | 996 | 291 | 116 | Profil und Farbe |
| Sakura Lattice Screen | sakura | 6f5b8aae-fbac-4dc1-ae43-b2a66921ff7b | 1 → 2 | 432 | 112 | 44 | Profil und Farbe |
| Sakura Merchant Hall | sakura | 134addfb-c7a8-4ab2-b1e4-225367dfe844 | 1 → 2 | 756 | 218 | 88 | Profil und Farbe |
| Sakura Pagoda Eaves | sakura | 49f93485-52d6-4f04-91d8-89e06267df37 | 1 → 2 | 904 | 314 | 128 | Profil und Farbe |
| Sakura Pavilion Lantern | sakura | 82e58ac4-8d96-4b55-b006-d47dbe6984ff | 1 → 2 | 1204 | 412 | 167 | Profil und Farbe |
| Sakura Pond Koi | sakura | 321a841d-7755-43ad-90c4-9515f0f69536 | 1 → 2 | 1156 | 267 | 108 | Profil und Farbe |
| Sakura Pond Rock | sakura | e9ac1d7a-4091-4563-9530-880fa77fdf09 | 1 → 2 | 244 | 92 | 38 | Profil und Farbe |
| Sakura Shrine Window | sakura | 2761d976-cacf-4290-8d49-9d5ecd24a3ea | 1 → 2 | 380 | 144 | 58 | Profil und Farbe |
| Sakura Sky Lantern | sakura | 4756cfd1-94c2-4a3c-aea2-493bb9047c24 | 1 → 2 | 1622 | 582 | 236 | Profil und Farbe |
| Sakura Spring Basin | sakura | e80bd9aa-4231-42fd-bead-caad734fe810 | 1 → 2 | 564 | 168 | 68 | Profil und Farbe |
| Sakura Street Beacon | sakura | 7db257fc-bf03-4bcb-b541-d5e5449fbc76 | 1 → 2 | 448 | 192 | 192 | Profil und Farbe |
| Sakura Tea Bench | sakura | 2502b134-7d17-450f-8026-e15a60a936a0 | 1 → 2 | 424 | 108 | 44 | Profil und Farbe |
| Sakura Tea Pavilion | sakura | 366c08d1-570a-420c-8886-e5e49bc40749 | 1 → 2 | 1072 | 310 | 126 | Profil und Farbe |
| Sakura Vermilion Gate | sakura | edbad041-9722-4725-8e55-467af567c630 | 1 → 2 | 2028 | 78 | 32 | Neuentwurf |
| Sakura Water Lily | sakura | c2e344f0-d87d-49ab-8588-ee4005ca7511 | 1 → 2 | 720 | 284 | 82 | Profil und Farbe |
| Tram Wire Mast | sakura | 50dd2b8c-0498-4247-815e-26b4d5e209d0 | 1 → 2 | 780 | 226 | 92 | Profil und Farbe |
| Caldera Basalt Chimneys | lava | 69556560-0e89-493e-9cbc-81fe7c029b5d | 1 → 2 | 592 | 275 | 112 | Profil und Farbe |
| Caldera Cave Light Rib | lava | e7eedce1-902f-403d-b767-f3ac91870c41 | 1 → 2 | 376 | 82 | 32 | Profil und Farbe |
| Caldera Drop Piston | lava | 98725606-c744-4b00-be89-8c2c5929153f | 1 → 2 | 752 | 216 | 88 | Profil und Farbe |
| Caldera Ember Monolith | lava | 447031fa-cd2b-40e2-81b9-b4ea25f06513 | 1 → 2 | 880 | 432 | 176 | Profil und Farbe |
| Caldera Ember Rock | lava | 689576dc-05be-42e2-851d-cb7ce4e2d643 | 1 → 2 | 680 | 316 | 82 | Profil und Farbe |
| Caldera Fracture Screen | lava | cb446e3c-9c70-4266-b017-c53fea58596e | 1 → 2 | 628 | 182 | 74 | Profil und Farbe |
| Caldera Junction Elbow | lava | df1d513c-301e-44d3-bd06-b4ac99e0ba16 | 1 → 2 | 544 | 184 | 74 | Profil und Farbe |
| Caldera Lava Vent | lava | 5bdca0b5-1ed7-40ec-8d53-ea084c6578f9 | 1 → 2 | 1140 | 460 | 136 | Profil und Farbe |
| Caldera Pipe Saddle | lava | 09bdf2cd-c55e-4b4b-9ad6-b9137b342516 | 1 → 2 | 320 | 50 | 20 | Profil und Farbe |
| Caldera Rift Edge | lava | 84723d8b-e612-4a83-a882-5e5cd1b7904a | 1 → 2 | 492 | 168 | 62 | Profil und Farbe |
| Caldera Service Viaduct | lava | ea337600-968d-4879-bcb5-7f4115e0f1ff | 1 → 2 | 420 | 110 | 44 | Profil und Farbe |
| Caldera Summit Volcano | lava | ad08c949-7fdb-4cb0-97b7-7c76746dff52 | 1 → 2 | 1596 | 678 | 274 | Profil und Farbe |
| Caldera Turbine Hall | lava | ade450f4-619b-424b-9dc0-e24bc4b108b6 | 1 → 2 | 1184 | 332 | 134 | Profil und Farbe |
| Geothermal Condenser | lava | 0be49a17-eccb-4bf1-ad3f-d0f0bfb40df2 | 1 → 2 | 1280 | 396 | 160 | Profil und Farbe |
| Geothermal Surge Tank | lava | a594c0c3-8768-4a68-8c3c-c0ac47f7440d | 1 → 2 | 972 | 326 | 131 | Profil und Farbe |
| Geothermal Twin Pipe | lava | cd8b1c8b-d75c-49e4-8e36-fbf3b196baa8 | 1 → 2 | 1784 | 514 | 208 | Profil und Farbe |
| Lava Ore Crate | lava | c8bf6b62-47a8-410b-aaf4-051a178f8b65 | 2 → 3 | 1680 | 478 | 194 | Profil und Farbe |
| Smelter Chimney | lava | 4bdd9bd7-dda9-42be-b228-5fb256fc060e | 1 → 2 | 1308 | 382 | 154 | Profil und Farbe |
| Smelter Return Pipe | lava | 763e3063-f050-4dab-9e43-fdcebb209276 | 1 → 2 | 572 | 156 | 62 | Profil und Farbe |
| Smelter Thermal Stanchion | lava | 99f86ffa-516d-4fa9-ab37-8cdf37731c80 | 1 → 2 | 380 | 100 | 40 | Profil und Farbe |
| Breakers Beach Veranda | hawaii | 5cee9d0c-40e1-4998-9ec4-03851441abbe | 1 → 2 | 560 | 164 | 66 | Profil und Farbe |
| Breakers Blue Whale | hawaii | 2c38c118-15ae-44bb-b667-a64e84c185af | 1 → 2 | 920 | 204 | 82 | Profil und Farbe |
| Breakers Board Stand | hawaii | ffae523e-f0cf-45bb-a755-88a945863885 | 1 → 2 | 444 | 116 | 46 | Profil und Farbe |
| Breakers Canoe Rack | hawaii | ae8f5623-2be0-4f21-bd6f-b77bd26cd96d | 1 → 2 | 480 | 136 | 52 | Profil und Farbe |
| Breakers Canoe Shed | hawaii | b20e0aa6-fd56-4187-a8ac-220483955ac7 | 1 → 2 | 428 | 110 | 44 | Profil und Farbe |
| Breakers Cliff Falls | hawaii | a66f898b-ea38-4c16-a2a7-8de139cc515d | 1 → 2 | 2164 | 648 | 264 | Profil und Farbe |
| Breakers Dolphin | hawaii | 9fd3915f-74dd-4e30-aa6a-3bb8fda4daf5 | 1 → 2 | 620 | 140 | 56 | Profil und Farbe |
| Breakers Hillside Broadleaf | hawaii | dee4bbf3-5198-4e06-9145-ef81f538db12 | 1 → 2 | 816 | 258 | 240 | Profil und Farbe |
| Breakers Offshore Reef | hawaii | f3bfab08-4c41-4574-b7f3-eaa587bf5cda | 1 → 2 | 380 | 104 | 84 | Profil und Farbe |
| Breakers Pier Rail | hawaii | 89a03d81-a4eb-44aa-9672-1fa4f7a7c776 | 1 → 2 | 468 | 140 | 56 | Profil und Farbe |
| Breakers Plank Deck | hawaii | 95b345d5-d75c-413b-b289-39fa79e532dd | 1 → 2 | 1172 | 342 | 138 | Profil und Farbe |
| Breakers Racing Catamaran | hawaii | 0cc3fae9-521a-4ed6-80f7-ca4eef71a0d8 | 1 → 2 | 588 | 162 | 66 | Profil und Farbe |
| Breakers Stilt Platform | hawaii | ce9a1651-42e7-4087-b3f5-f73b3a729cfc | 1 → 2 | 1652 | 476 | 194 | Profil und Farbe |
| Breakers Surf Hut | hawaii | 8e1078b6-e0e9-445d-9db0-59686871338b | 1 → 2 | 716 | 190 | 76 | Profil und Farbe |
| Breakers Surfboard Screen | hawaii | c5eebf31-8a8c-4b6c-9b3a-27b43e96feae | 1 → 2 | 476 | 136 | 54 | Profil und Farbe |
| Coast Surfboard | hawaii | 9286fdfb-df14-4c74-8fa1-3abff3f61d0f | 1 → 2 | 340 | 96 | 38 | Profil und Farbe |
| Hawaii Beach Cottage | hawaii | b462f268-7c95-4d6c-815d-620e258af816 | 1 → 2 | 692 | 182 | 74 | Profil und Farbe |
| Hawaii Fruit Crate | hawaii | 25eb9ad2-6dbd-4350-b596-48d09ec6e80d | 2 → 3 | 2164 | 608 | 248 | Profil und Farbe |
| Lagoon Floatplane | hawaii | c150e559-378f-419b-93ac-ea70bab242f7 | 1 → 2 | 1060 | 304 | 124 | Profil und Farbe |
| Surf Pier Finger Dock | hawaii | 65a46bd0-01c1-47ee-b77c-0bf10a1ae29b | 1 → 2 | 992 | 362 | 146 | Profil und Farbe |
| Surf Pier Outrigger | hawaii | 64014cc2-ee10-4835-bc20-cd3581a6a7ce | 1 → 2 | 416 | 94 | 38 | Profil und Farbe |
| Surf Pier Race Flag | hawaii | 713ff048-84d7-4b7b-a9c6-4fb8fc46a8cf | 1 → 2 | 328 | 176 | 112 | Farb- und Lichtdetails |
| Acacia Giraffe | savanna | b7354965-6577-4043-ba55-795249663383 | 1 → 2 | 3284 | 736 | 298 | Profil und Farbe |
| African Fish Eagle | savanna | 95791539-8cc9-4024-9dc7-b8ebc71f4597 | 1 → 2 | 1148 | 262 | 106 | Profil und Farbe |
| Kalahari Springbok | savanna | db4f7186-06eb-441e-81c7-790e8c1b10fe | 1 → 2 | 2244 | 520 | 204 | Profil und Farbe |
| Lagoon Flamingo | savanna | 1efa54fe-65f7-497e-9a99-94f826ce2cab | 1 → 2 | 1980 | 453 | 183 | Profil und Farbe |
| Lake Jetty Section | savanna | cb633059-0f78-4408-b62d-bb994b4c2609 | 1 → 2 | 1008 | 250 | 102 | Profil und Farbe |
| Safari Aloe | savanna | 0294359e-3f0b-46e3-a37f-5a16d2d63376 | 1 → 2 | 2720 | 700 | 281 | Profil und Farbe |
| Safari Cargo Box | savanna | 8172d614-0b4f-4d23-8294-785abf60b556 | 2 → 3 | 1024 | 292 | 118 | Profil und Farbe |
| Safari Checkpoint Gate | savanna | 44340777-16ea-4cf4-8dcc-e1156ef88cca | 1 → 2 | 904 | 262 | 106 | Profil und Farbe |
| Safari Fruit Stall | savanna | 4acbcd9b-d255-49a0-94f6-c8d9ef96d410 | 1 → 2 | 1260 | 368 | 150 | Profil und Farbe |
| Safari Golden Grass | savanna | 6ee47c60-5c9b-4bd4-8c09-b9df766fa2cb | 1 → 2 | 1560 | 398 | 162 | Profil und Farbe |
| Safari Jetty Visitor | savanna | f563f98d-b36f-4c7c-a9c9-bba1ee6be553 | 1 → 2 | 1148 | 264 | 108 | Profil und Farbe |
| Safari King Protea | savanna | 79a834ee-cc04-4c8e-aa86-385f3d9e62b0 | 1 → 2 | 2524 | 649 | 256 | Profil und Farbe |
| Safari Lake Dinghy | savanna | 246f8d6e-95fa-40b7-a782-e6f102633937 | 1 → 2 | 824 | 246 | 100 | Profil und Farbe |
| Safari River Reeds | savanna | 38bbd072-de19-42c8-ba6b-49d89cff1869 | 1 → 2 | 2320 | 594 | 242 | Profil und Farbe |
| Safari Rondavel | savanna | 6d60309e-5e04-49c8-a7ee-f211d1bd76e0 | 1 → 2 | 1112 | 332 | 134 | Profil und Farbe |
| Safari Tunnel Brace | savanna | c16597f2-82c2-495f-ad0b-a870c54fe192 | 1 → 2 | 604 | 174 | 70 | Profil und Farbe |
| Savanna Acacia | savanna | 8c3cedbe-b0c6-4d67-ac17-d3ea24492acf | 1 → 2 | 2764 | 714 | 282 | Profil und Farbe |
| Savanna Acacia Overlook | savanna | 3774f0bf-8ec0-4ff2-93dd-1eb7936ce1e6 | 1 → 2 | 768 | 170 | 68 | Profil und Farbe |
| Savanna Bull Elephant | savanna | f44853ec-17a4-46f2-a52b-0e535cccce83 | 1 → 2 | 2148 | 586 | 234 | Profil und Farbe |
| Savanna Lake Islet | savanna | 2178e938-9a50-49f9-9858-5a0cdb190487 | 1 → 2 | 1592 | 452 | 184 | Profil und Farbe |
| Savanna Lion | savanna | 4cd9a63f-4035-4cc6-b7f1-6d3865f8e02c | 1 → 2 | 2244 | 506 | 202 | Profil und Farbe |
| Savanna Lodge | savanna | 8c5c494d-12db-4d8e-82c2-f1726e84767a | 1 → 2 | 684 | 174 | 70 | Profil und Farbe |
| Savanna Lookout | savanna | 2e4f969b-e3a4-4d80-b1c0-68c34df17181 | 1 → 2 | 1560 | 406 | 165 | Profil und Farbe |
| Savanna Ochre Scrub | savanna | 03cd64ec-548e-4368-ab49-b191581ebbd2 | 1 → 2 | 560 | 320 | 208 | Profil und Farbe |
| Savanna Reed Canopy | savanna | 054ffc40-4dd8-4b1f-9a54-9217a76c05e6 | 1 → 2 | 2624 | 672 | 466 | Profil und Farbe |
| Savanna Shallow Ford | savanna | 4bdabc33-4a0c-480e-b5c9-12472b4c251b | 1 → 2 | 2572 | 942 | 384 | Profil und Farbe |
| Savanna Spear Grass | savanna | 124c0c1f-095b-4ba7-ac34-5daaa7c30b30 | 1 → 2 | 1192 | 480 | 196 | Profil und Farbe |
| Savanna Split Reed Fence | savanna | 53454624-7260-4107-b82b-1d25d3763bfd | 1 → 2 | 808 | 246 | 100 | Profil und Farbe |
| Savanna Trail Reflector | savanna | 0f357c63-d4e7-4c85-aaa6-48b5e9809a93 | 1 → 2 | 328 | 68 | 26 | Profil und Farbe |
| Savanna Zebra | savanna | 686068fc-1f5a-489b-95e6-3e052765f75d | 1 → 2 | 2088 | 468 | 190 | Profil und Farbe |
| Table Mountain Ridge | savanna | 7599528d-ee5c-49d4-a5e9-75aae4183e93 | 1 → 2 | 1200 | 344 | 140 | Profil und Farbe |
| Waterhole Hippo | savanna | d87c3915-c863-4069-be20-0c09ee09c85c | 1 → 2 | 1400 | 312 | 126 | Profil und Farbe |
| Lunar Hydroponics | moon | 67650d29-8dff-4e83-92fb-c75a442e84c5 | 1 → 2 | 1480 | 496 | 202 | Profil und Farbe |
| Lunar Solar Observatory | moon | b621d842-a14b-45ab-af06-8fad1eca9845 | 1 → 2 | 1552 | 436 | 176 | Profil und Farbe |
| Lunar Surface Rover | moon | ff40e54f-7f59-4309-ad15-81f109446237 | 1 → 2 | 2732 | 780 | 318 | Profil und Farbe |
| Lunar Tank Station | moon | 2360a319-02d3-4b86-9454-77de81b86956 | 1 → 2 | 2160 | 648 | 264 | Profil und Farbe |
| Lunar Transfer Span | moon | 376e1542-6386-4402-92f9-67146d928928 | 1 → 2 | 548 | 174 | 70 | Profil und Farbe |
| Lunar Transit Pod | moon | 6a56242f-a71e-49cc-96d5-9b8f6e653bca | 1 → 2 | 424 | 124 | 50 | Profil und Farbe |
| Moon Case | moon | 67db70ff-fb9d-44a9-9425-7266885f60c4 | 2 → 3 | 1168 | 336 | 136 | Profil und Farbe |
| Moon Lab Airlock | moon | a5999bab-bf38-489b-81e1-e438a07a9b7f | 1 → 2 | 424 | 108 | 44 | Profil und Farbe |
| Moon Landing Pod | moon | 176c1699-9e90-4455-a798-3409603a831d | 1 → 2 | 1712 | 568 | 226 | Profil und Farbe |
| Moon Maglev Gallery | moon | 31381294-0e0b-42e2-95cb-22522175f4ad | 1 → 2 | 444 | 84 | 34 | Profil und Farbe |
| Moon Retracting Deck | moon | 19315ade-2907-4bd8-b919-f38911fae59c | 1 → 2 | 628 | 182 | 74 | Profil und Farbe |
| Orbit Bypass Loop | moon | f4d3c701-544d-4083-a108-14e60d21f032 | 1 → 2 | 576 | 240 | 97 | Profil und Farbe |
| Orbit Drift Slab | moon | 59dd0198-963d-41bf-b20a-88a4cd29c3d4 | 1 → 2 | 276 | 78 | 32 | Profil und Farbe |
| Orbit Fork Cantilever | moon | 825a45ce-e8dc-44c4-8ecc-d4ced25b7734 | 1 → 2 | 476 | 136 | 54 | Profil und Farbe |
| Orbit Launch Dais | moon | dec37605-f664-42af-b6ee-be2419590757 | 1 → 2 | 1280 | 388 | 158 | Profil und Farbe |
| Orbit Launch Vehicle | moon | 01483306-96f0-49c7-8325-ffab56246b93 | 1 → 2 | 2324 | 667 | 270 | Profil und Farbe |
| Orbit Research Satellite | moon | 834d2e60-1d54-4545-b614-7e5aef08bba9 | 1 → 2 | 824 | 248 | 101 | Profil und Farbe |
| Orbit Service Arch | moon | 217abc50-e98c-45d9-a30c-c3b3053483be | 1 → 2 | 488 | 142 | 58 | Profil und Farbe |
| Orbit Service Mast | moon | 575415e1-feda-4848-a38e-f7adea78440b | 1 → 2 | 824 | 236 | 96 | Profil und Farbe |
| Orbit Signal Dome | moon | df5f0fa6-ab39-409f-8746-2999a6e26f97 | 1 → 2 | 1308 | 415 | 169 | Profil und Farbe |
| Orbit Solar Tracker | moon | e131412c-2232-4508-b65f-d0679d27829a | 1 → 2 | 680 | 198 | 80 | Profil und Farbe |
| Aegean Bell | santorini | 31f98776-2870-4135-82a6-5e08de8f4bca | 1 → 2 | 1288 | 480 | 189 | Profil und Farbe |
| Aegean Chapel | santorini | 7968a274-7df5-4888-9233-cae4a2fe3c19 | 1 → 2 | 1512 | 414 | 158 | Profil und Farbe |
| Aegean Ferry Quay | santorini | 84d29810-de9b-4d56-b069-9e508627de07 | 1 → 2 | 1468 | 394 | 160 | Profil und Farbe |
| Aegean Fishing Tavern | santorini | a21c36a3-9afa-43a4-aece-279af1d2cf4b | 1 → 2 | 1696 | 380 | 154 | Profil und Farbe |
| Assyrtiko Storehouse | santorini | 8f8a557d-dc90-414f-ac58-a91b45177796 | 1 → 2 | 832 | 224 | 90 | Profil und Farbe |
| Assyrtiko Vine Passage | santorini | 6fc3a986-23ea-457a-9362-dd6a3d6c007c | 1 → 2 | 1220 | 308 | 124 | Profil und Farbe |
| Assyrtiko Wine Cask | santorini | e90a0708-e082-4c81-81a6-3e30abbc46d6 | 1 → 2 | 768 | 284 | 116 | Profil und Farbe |
| Caldera Cable Car | santorini | 9830d29b-b36a-449e-b641-7be020ac4cfa | 1 → 2 | 1476 | 420 | 171 | Profil und Farbe |
| Caldera Cable Pavilion | santorini | d63fde5e-9e71-46e8-aa69-4e59fbf7302b | 1 → 2 | 1316 | 358 | 146 | Profil und Farbe |
| Caldera Cypress | santorini | 7fe06ed5-d83e-4716-8eed-1605d0db4dd8 | 1 → 2 | 480 | 180 | 48 | Profil und Farbe |
| Caldera Quay Shelter | santorini | 6fa2e301-4162-45aa-b032-46241a868f46 | 1 → 2 | 428 | 110 | 44 | Profil und Farbe |
| Cyclades Roof House | santorini | f71b7df3-ad52-482d-ad50-3a934480a7c9 | 1 → 2 | 848 | 226 | 92 | Profil und Farbe |
| Cyclades Shutter | santorini | 7797b49c-9ae3-4efd-ab44-7f0fa4c266cb | 1 → 2 | 1128 | 328 | 132 | Profil und Farbe |
| Oia Alley Stairs | santorini | 576005ac-b267-41ac-9d18-5add5d579262 | 1 → 2 | 908 | 264 | 108 | Profil und Farbe |
| Oia Bell Arcade | santorini | 3e314980-6b79-4d57-9dfb-bf79f493ce8a | 1 → 2 | 488 | 138 | 56 | Profil und Farbe |
| Oia Blossom Post | santorini | 6e31510d-ccb4-4164-a204-51c9df054aa2 | 1 → 2 | 736 | 260 | 80 | Profil und Farbe |
| Oia Blue Door | santorini | e1a0c595-9827-4a24-9592-25e6bbdb12e9 | 1 → 2 | 728 | 278 | 112 | Profil und Farbe |
| Oia Bougainvillea | santorini | 247c6c12-1957-4b4b-b3c6-0058e8b3e3c5 | 1 → 2 | 1612 | 450 | 168 | Profil und Farbe |
| Oia Eight Sail Rotor | santorini | 7251ecf3-063b-4f9c-8b41-b0afd0605d2a | 1 → 2 | 820 | 234 | 94 | Profil und Farbe |
| Oia Floral Gateway | santorini | aad098df-2eaf-4162-bd68-e5119f3c8128 | 1 → 2 | 924 | 208 | 84 | Profil und Farbe |
| Oia Harbour Sloop | santorini | 0925f2ea-4f0b-48b8-8571-07a2589188f0 | 1 → 2 | 396 | 96 | 39 | Profil und Farbe |
| Oia Hillside Bakery | santorini | ff76cf49-f4c2-422a-a74d-4c12f1c5a3c2 | 1 → 2 | 1000 | 262 | 106 | Profil und Farbe |
| Oia Narrow Timber Pier | santorini | 49d753cd-0f9d-4a8e-8aeb-b3a5f5a5463d | 1 → 2 | 892 | 278 | 112 | Profil und Farbe |
| Oia Produce Stand | santorini | 1227142d-0e11-4e26-8564-3ad0102ed0c4 | 1 → 2 | 1472 | 788 | 788 | Profil und Farbe |
| Plaka Blue Cafe Chair | santorini | 65bd5f66-1a70-472d-b775-0912e62d6c78 | 1 → 2 | 484 | 152 | 56 | Profil und Farbe |
| Plaka Cafe Patron | santorini | d85f91d2-6e87-430e-8f0e-fff27f6a7ede | 1 → 2 | 708 | 200 | 80 | Profil und Farbe |
| Plaka Parasol Table | santorini | 4af1f2a5-89fc-4d4d-adc5-4492f95ca10f | 1 → 2 | 728 | 306 | 124 | Profil und Farbe |
| Santorini Island Ferry | santorini | 6d8ca805-3683-4d44-a3a9-d93366b0d583 | 1 → 2 | 1312 | 388 | 158 | Profil und Farbe |
| Santorini Jar | santorini | f5550b09-2a98-4ef0-943a-088914fbc295 | 2 → 3 | 2066 | 885 | 360 | Profil und Farbe |
| Santorini Olive | santorini | d7acb67f-485b-4633-a715-7d06904d5a50 | 1 → 2 | 2364 | 606 | 246 | Profil und Farbe |
| Santorini Saffron Canopy | santorini | 70aa49ac-1bba-4fb7-a69f-d55d7ff3d33e | 1 → 2 | 156 | 156 | 156 | Farb- und Lichtdetails |
| Volcanic Vineyard Wall | santorini | 37312d66-3218-470d-95aa-2c18e2a42bfc | 1 → 2 | 1168 | 354 | 122 | Profil und Farbe |
| Brass Lounge Table | vegas | 4fa80bc5-f9db-43ee-8d80-6c358b43b90f | 1 → 2 | 616 | 224 | 90 | Profil und Farbe |
| Casino Velvet Stool | vegas | 36e1a977-56f6-4c33-a641-f1e00167c09e | 1 → 2 | 912 | 272 | 112 | Profil und Farbe |
| Drive In Roof Sign | vegas | 085e3acd-cf61-4eb1-b374-087f477ee6e1 | 1 → 2 | 1724 | 490 | 198 | Profil und Farbe |
| Emerald Gaming Table | vegas | 121a6b4f-0641-4b27-96c6-07b2e0b91b77 | 1 → 2 | 1512 | 444 | 180 | Profil und Farbe |
| Grand Hotel Pendant | vegas | 5c11679a-2ba0-4738-a507-82221cecbf13 | 1 → 2 | 1440 | 506 | 205 | Profil und Farbe |
| Hotel Lounge Sofa | vegas | 4cb6dc51-dec5-43cb-87d1-3f2164652386 | 1 → 2 | 852 | 308 | 124 | Profil und Farbe |
| Neon Supper Counter | vegas | 79014d31-a8dd-4438-bb0e-d4d66ee28cca | 1 → 2 | 1856 | 632 | 256 | Profil und Farbe |
| Strip Amphitheatre | vegas | 79dd1810-7855-48d8-afce-57f8e21b25af | 1 → 2 | 456 | 142 | 58 | Profil und Farbe |
| Strip Casino Ceiling | vegas | c6010c96-cb6f-4420-a7f0-4364cbfa6863 | 1 → 2 | 456 | 120 | 49 | Profil und Farbe |
| Strip Casino Column | vegas | 761f060b-287f-4f85-8af0-c79793be4346 | 1 → 2 | 992 | 298 | 120 | Profil und Farbe |
| Strip Check In Desk | vegas | bcd7395a-c5e7-4795-b806-f84230eb15e0 | 1 → 2 | 464 | 156 | 64 | Profil und Farbe |
| Strip Cinema Parking Pad | vegas | 3265ac70-89f0-4ff2-8e7a-8bb93bfd890e | 1 → 2 | 220 | 84 | 34 | Profil und Farbe |
| Strip Fan Palm | vegas | 92928d44-13ac-478c-864f-63edcff5e821 | 1 → 2 | 2064 | 530 | 216 | Profil und Farbe |
| Strip Food Market Canopy | vegas | e766fa88-bbed-4f81-8df4-4bbeb7ca4776 | 1 → 2 | 376 | 82 | 72 | Profil und Farbe |
| Strip Fountain Terrace | vegas | b948e2d3-0712-4233-a6ce-205a415d5c4b | 1 → 2 | 2084 | 830 | 338 | Profil und Farbe |
| Strip Gaming Arcade | vegas | bccf5fd5-405f-4f88-98a2-8234d4ef06ab | 1 → 2 | 760 | 212 | 86 | Profil und Farbe |
| Strip Grand Hotel Arcade | vegas | 34e97a05-aea0-44bf-afce-80276f046451 | 1 → 2 | 856 | 238 | 96 | Profil und Farbe |
| Strip Jackpot Portal | vegas | 0cb42462-ee26-47ac-8bce-21bf1fea2fc6 | 1 → 2 | 1920 | 552 | 224 | Profil und Farbe |
| Strip Monorail Coach | vegas | 9295490e-b783-4c00-a20c-a9eaa9dafa75 | 1 → 2 | 752 | 224 | 90 | Profil und Farbe |
| Strip Monorail Deck | vegas | 28fb0359-0181-4dc1-bc70-50f22ba70e0e | 1 → 2 | 380 | 170 | 68 | Profil und Farbe |
| Strip Monorail Pier | vegas | f9ddbf93-68b5-4318-b2be-e7c291464e46 | 1 → 2 | 260 | 54 | 22 | Profil und Farbe |
| Strip Monorail Station | vegas | be582a39-9d1c-4907-8e98-512fe7ae68ac | 1 → 2 | 1000 | 298 | 120 | Profil und Farbe |
| Strip Night Market Sign | vegas | 34fdbcb1-1949-4ab3-b1ca-e2c25b91eac2 | 1 → 2 | 1432 | 410 | 166 | Profil und Farbe |
| Strip Parking Stack | vegas | a4b3f39b-bcf0-4c29-a34c-213410ef67ba | 1 → 2 | 504 | 142 | 58 | Profil und Farbe |
| Strip Pyramid Hotel | vegas | ca163d07-b448-4835-b7e6-7a6ed8922d5a | 1 → 2 | 740 | 217 | 88 | Profil und Farbe |
| Strip Rose Needle Hotel | vegas | 2d43cb04-de33-4d17-b06f-ff766c26630a | 1 → 2 | 624 | 181 | 72 | Profil und Farbe |
| Strip Show Guest | vegas | 25faf544-f2a3-4998-8f8a-b6b534aecaad | 1 → 2 | 828 | 186 | 76 | Profil und Farbe |
| Strip Sunset Cinema | vegas | a6545a80-c1d0-4205-aeb8-09d787fa1485 | 1 → 2 | 720 | 210 | 86 | Profil und Farbe |
| Strip Sunset Sphere | vegas | 1582e377-0810-4b41-b278-9c161b66639c | 1 → 2 | 2164 | 1125 | 458 | Profil und Farbe |
| Strip Taxi Beacon | vegas | 95674b9c-9648-4703-a33d-58964c03f7a5 | 1 → 2 | 1188 | 390 | 158 | Profil und Farbe |
| Strip Triple Seven | vegas | 113febfc-11fc-4e0b-8ee7-b3fba3112464 | 1 → 2 | 1544 | 546 | 222 | Profil und Farbe |
| Strip Valet Canopy | vegas | 4593df01-c969-42e7-9287-f9172d22b9a8 | 1 → 2 | 408 | 104 | 104 | Profil und Farbe |
| Strip Valet Coupe | vegas | 536d0a9f-3372-49e7-b5af-dc4ebbc88c4f | 1 → 2 | 1028 | 312 | 126 | Profil und Farbe |
| Strip Valet Fascia | vegas | f339c640-e7c0-48c5-8b34-aae6de01bbf3 | 1 → 2 | 1348 | 398 | 162 | Profil und Farbe |
| Strip Violet Rotunda | vegas | e6859be5-7272-49c1-92b8-96372616faa5 | 1 → 2 | 1148 | 330 | 134 | Profil und Farbe |
| Vegas Chip Stack | vegas | d59a7a40-acb4-4e29-92dc-268625514857 | 2 → 3 | 1612 | 920 | 208 | Profil und Farbe |
| Angkor Processional Pier | jungle | 869e43a3-51b2-4112-a1cd-98adf9e33caa | 1 → 2 | 404 | 108 | 44 | Profil und Farbe |
| Angkor Sanctuary | jungle | b52ffd09-b3cc-487e-b479-a99ca46bdf6e | 1 → 2 | 980 | 282 | 114 | Profil und Farbe |
| Angkor Vine Lintel | jungle | fcd4b744-a100-4a0f-a943-967617a7e8f4 | 1 → 2 | 1000 | 236 | 96 | Profil und Farbe |
| Bamboo Bridge Post | jungle | c656d40a-f25f-44fd-9a09-596721d6339c | 1 → 2 | 1992 | 520 | 211 | Profil und Farbe |
| Banyan Living Arch | jungle | 9f9a3600-7f15-46b5-bda8-87ef7b33cc64 | 1 → 2 | 2000 | 486 | 198 | Profil und Farbe |
| Canal Bamboo Wheel | jungle | a0217195-7d9e-4aba-92ad-fa5a9ed2ffdc | 1 → 2 | 1304 | 332 | 134 | Profil und Farbe |
| Canal Fruit Display | jungle | cc53362d-1671-4482-9801-b761f281ad25 | 1 → 2 | 668 | 196 | 80 | Profil und Farbe |
| Canal Lime Cargo | jungle | 3febc524-a472-4cdb-a953-3b82e73a9266 | 1 → 2 | 1332 | 452 | 160 | Profil und Farbe |
| Canal Lobster Claw Plant | jungle | 14118960-da04-489e-95ec-6e8fbd26a536 | 1 → 2 | 800 | 216 | 88 | Profil und Farbe |
| Canal Mill Spillway | jungle | a83a053b-7d99-4e51-8c09-f749823e0d4f | 1 → 2 | 616 | 180 | 72 | Profil und Farbe |
| Canal Produce Canoe | jungle | ca8b8335-d123-433c-8403-e451f0323312 | 1 → 2 | 492 | 136 | 54 | Profil und Farbe |
| Canal Scarlet Macaw | jungle | 0029352b-3dd1-4080-8439-f0ea533c3507 | 1 → 2 | 960 | 226 | 92 | Profil und Farbe |
| Canal Stilt House | jungle | 486311be-f93e-4529-afd9-1e01e242979e | 1 → 2 | 544 | 140 | 56 | Profil und Farbe |
| Canal Torch | jungle | 6fb35085-983c-49fd-bb45-e8f79c147d79 | 1 → 2 | 408 | 95 | 37 | Profil und Farbe |
| Exchange Store Hut | jungle | 3ad7b38a-20d9-4a32-85e4-8c023c772766 | 1 → 2 | 1360 | 384 | 156 | Profil und Farbe |
| Floating Market Canopy | jungle | 804b11e8-69aa-46b4-99ed-fcaf5c0afa2a | 1 → 2 | 1232 | 358 | 216 | Profil und Farbe |
| Floating Market Vendor | jungle | ead3f57b-8352-4956-9301-203faa1bf67f | 1 → 2 | 768 | 224 | 91 | Profil und Farbe |
| Fruit Exchange Lamp | jungle | 3cb0ee4d-271d-4790-b12a-56b328e35fbf | 1 → 2 | 1424 | 584 | 224 | Profil und Farbe |
| Hanging Jungle Vines | jungle | 814245ca-3430-42f4-bc05-f5b0daca9d41 | 1 → 2 | 1672 | 480 | 196 | Profil und Farbe |
| Jungle Elephant | jungle | 50d2668b-2744-4a2d-b523-e7d1bd7b39f9 | 1 → 2 | 3592 | 606 | 242 | Neuentwurf |
| Jungle Fruit Crate | jungle | a31a445e-929e-48b0-b4b9-30fddb799ab7 | 2 → 3 | 2000 | 564 | 230 | Profil und Farbe |
| Jungle Fruit Exchange | jungle | 8f336bbe-6b60-44d3-9a65-6239c0c109ba | 1 → 2 | 1108 | 303 | 123 | Profil und Farbe |
| Karst Moss Spire | jungle | b6d7ca1f-3e0f-4c7a-ad9a-b21ac9b2dae0 | 1 → 2 | 480 | 202 | 58 | Profil und Farbe |
| River Banyan | jungle | f8e686cf-15c5-4a56-852a-a20b4fc9c8fb | 1 → 2 | 2968 | 878 | 340 | Profil und Farbe |
| Temple Guardian Mask | jungle | ae48e45d-86f8-4dbb-a718-9f558cf9cd6a | 1 → 2 | 692 | 200 | 80 | Profil und Farbe |
| Tropical Spring Falls | jungle | c78fb473-fe65-4b11-94fb-246dce0f873b | 1 → 2 | 1076 | 312 | 126 | Profil und Farbe |
| Amber Shoal Fish | atlantis | dcff0cca-5d17-49ab-949c-8ecaf525b6a4 | 1 → 2 | 616 | 138 | 56 | Profil und Farbe |
| Atlantis Avenue Beacon | atlantis | 7899b284-06de-49ab-85d9-cc5904d388ac | 1 → 2 | 692 | 204 | 83 | Profil und Farbe |
| Atlantis Fluted Column | atlantis | 1274bb87-0944-4415-86f5-b99fb13c7754 | 1 → 2 | 2080 | 622 | 252 | Profil und Farbe |
| Atlantis Gallery Marker | atlantis | a8caacd4-3b46-46a0-b29b-a74110996d86 | 1 → 2 | 500 | 144 | 58 | Profil und Farbe |
| Atlantis Jar | atlantis | 6121b484-3b23-4671-960b-c18fbc15f951 | 2 → 3 | 2594 | 964 | 392 | Profil und Farbe |
| Atlantis Liner Drum Row | atlantis | a0a78aa1-2900-4f58-b698-8a967b73e932 | 1 → 2 | 1380 | 394 | 160 | Profil und Farbe |
| Atlantis Liner Funnel | atlantis | 5850574c-9f4f-495a-a238-d3600f64e5f0 | 1 → 2 | 464 | 164 | 66 | Profil und Farbe |
| Atlantis Liner Lifeboat | atlantis | 3a14715f-9a3d-411a-bd8d-339a8b1d7576 | 1 → 2 | 408 | 90 | 36 | Profil und Farbe |
| Atlantis Liner Light Beam | atlantis | 75d545d9-9ce6-4435-bb9e-6551e2a69f85 | 1 → 2 | 880 | 250 | 102 | Profil und Farbe |
| Atlantis Liner Porthole | atlantis | 1102077e-d9fe-4375-9b77-4d1ffa0e9f3d | 1 → 2 | 944 | 292 | 116 | Profil und Farbe |
| Atlantis Liner Rib | atlantis | 02917037-4b28-4b9b-b9d5-4ff4a4647dd0 | 1 → 2 | 384 | 112 | 44 | Profil und Farbe |
| Atlantis Palace Colonnade | atlantis | 7d867380-6c43-4f0b-8051-1db05666dfb1 | 1 → 2 | 2060 | 588 | 240 | Profil und Farbe |
| Atlantis Pearl Shrine | atlantis | b0d2c835-9995-470f-a4b8-ffc19efe3706 | 1 → 2 | 1776 | 504 | 204 | Profil und Farbe |
| Atlantis Pressure Lock | atlantis | 0e062be9-b112-4032-9959-0b7feec19f00 | 1 → 2 | 476 | 136 | 54 | Profil und Farbe |
| Atlantis Processional Steps | atlantis | df860b4d-e4af-4eb6-96e5-2713ba6c653f | 1 → 2 | 544 | 154 | 62 | Profil und Farbe |
| Atlantis Reef Arch | atlantis | 8281b2c6-ebc1-4653-8ff1-8ceb7da11fd6 | 1 → 2 | 760 | 220 | 88 | Profil und Farbe |
| Atlantis Reef Fan | atlantis | 490e7012-f0c0-4521-a8c4-7e4d9b34788a | 1 → 2 | 1400 | 410 | 167 | Profil und Farbe |
| Atlantis Research Drum | atlantis | 9d504842-a0a0-4118-b476-c32cba0147ca | 1 → 2 | 1080 | 290 | 118 | Profil und Farbe |
| Atlantis Seal Wheel | atlantis | db046db3-6095-4329-b9c6-dfba9079a84d | 1 → 2 | 1696 | 492 | 200 | Profil und Farbe |
| Atlantis Shell Palace | atlantis | 82fdea78-63a9-4d90-96c9-7e477d9502db | 1 → 2 | 2644 | 854 | 347 | Profil und Farbe |
| Atlantis Survey Sub | atlantis | 3ca08bac-31e6-40b1-96b4-411348a939ab | 1 → 2 | 1376 | 390 | 159 | Profil und Farbe |
| Atlantis Transfer Tube | atlantis | 0e85b556-7e11-453b-aaa9-c75b2623e0d7 | 1 → 2 | 504 | 164 | 66 | Profil und Farbe |
| Atlantis Upper Cabin Bay | atlantis | 09fe1bdd-9694-4098-954d-261cfcfd5698 | 1 → 2 | 336 | 68 | 28 | Profil und Farbe |
| Grotto Kraken | atlantis | 9236ec01-ff88-4a3f-b2cf-17c17a19aed0 | 1 → 2 | 4160 | 1144 | 465 | Profil und Farbe |
| Ivory Tip Coral | atlantis | 0af22dd7-90d8-4901-b404-d482ec8a0715 | 1 → 2 | 2660 | 1015 | 413 | Profil und Farbe |
| Lagoon Manta | atlantis | 9eb9df5f-8de5-47f1-97dd-788fc07fb876 | 1 → 2 | 1780 | 410 | 164 | Profil und Farbe |
| Reef Shark | atlantis | 65682639-b5fb-4e1a-93fd-9e5ca2b1b194 | 1 → 2 | 832 | 190 | 76 | Profil und Farbe |
| Cove Bush Palm | pirate | 8f3ea42b-2df3-4b8e-9399-b2ca9044f8c5 | 1 → 2 | 1484 | 380 | 154 | Profil und Farbe |
| Cove Prism Cluster | pirate | 0231952b-3f36-4efc-829f-0f2b0864a1ad | 1 → 2 | 492 | 204 | 54 | Profil und Farbe |
| Dockside Sling Load | pirate | d29769a0-e41e-4994-9a7b-45a69bd9d46c | 1 → 2 | 1496 | 456 | 186 | Profil und Farbe |
| Fort Sea Wall | pirate | 1192039b-ccbb-4efd-915d-995a19e62886 | 1 → 2 | 508 | 144 | 58 | Profil und Farbe |
| Galleon Bulwark | pirate | 139bd936-3e75-4ded-9e3e-296241822725 | 1 → 2 | 1324 | 386 | 156 | Profil und Farbe |
| Galleon Keel Section | pirate | 91bef49e-417f-4b30-8e49-4b4e187116c9 | 1 → 2 | 492 | 162 | 66 | Profil und Farbe |
| Galleon Lookout Basket | pirate | 961d90e8-f35d-4f0d-b267-23206a01070f | 1 → 2 | 1456 | 440 | 178 | Profil und Farbe |
| Grotto Crystal Outcrop | pirate | 7bd5c223-9c31-496f-9e73-9baeb940957e | 1 → 2 | 560 | 166 | 66 | Profil und Farbe |
| Grotto Doubloon Chest | pirate | c426964c-f024-40d4-97a6-c4792d289142 | 1 → 2 | 4800 | 1524 | 620 | Profil und Farbe |
| Grotto Stalactites | pirate | 1c362237-92bc-4f20-8632-5e90009a192c | 1 → 2 | 680 | 204 | 82 | Profil und Farbe |
| Headland Court Gate | pirate | 628c8811-c2a8-4e14-b4b5-a57b8369e51a | 1 → 2 | 652 | 196 | 80 | Profil und Farbe |
| Headland Lighthouse | pirate | 1993eff5-0960-4835-afee-8b609595d5b8 | 1 → 2 | 1700 | 482 | 178 | Profil und Farbe |
| Headland Round Tower | pirate | 7c809be1-13e2-4213-9b6a-944ef48ba2ef | 1 → 2 | 1120 | 346 | 140 | Profil und Farbe |
| Lagoon Merchant Ship | pirate | accbe669-0f5f-4995-abd7-b4341b06ea7b | 1 → 2 | 2140 | 628 | 246 | Profil und Farbe |
| Muster Court Wall | pirate | df00b994-3ed4-47e6-95c4-6b80ec40244d | 1 → 2 | 428 | 110 | 44 | Profil und Farbe |
| Pirate Barrel | pirate | a515ca7e-7137-449a-aa0f-0273a33b2224 | 2 → 3 | 3416 | 1014 | 412 | Profil und Farbe |
| Quay Fruit Counter | pirate | 3c9c5284-fab8-491c-8b9c-86f1ec40bf13 | 1 → 2 | 1144 | 464 | 464 | Profil und Farbe |
| Quay Hoist Carriage | pirate | b78ae8cc-716d-4fb8-9cdf-87aaeba36fb6 | 1 → 2 | 1400 | 380 | 154 | Profil und Farbe |
| Quay Merchant House | pirate | 53788eae-6c58-4568-bf58-0da0db5d071a | 1 → 2 | 1352 | 340 | 150 | Profil und Farbe |
| Quay Timber Hoist | pirate | 3e33d42d-f3ef-40de-8f5c-3451fb800ff7 | 1 → 2 | 568 | 167 | 67 | Profil und Farbe |
| Quay Trader | pirate | 830cfd95-98da-4006-8ec2-538558f7ca4c | 1 → 2 | 1096 | 273 | 110 | Profil und Farbe |
| Red Stripe Topsail | pirate | 740bd3f8-cc84-45b7-93bd-b6ff220f8ec8 | 1 → 2 | 880 | 249 | 100 | Profil und Farbe |
| Shipwreck Rib Hull | pirate | 18c6d52d-667b-4749-ac19-4ff3a64b2471 | 1 → 2 | 1048 | 306 | 124 | Profil und Farbe |
| Shipyard Keel Cradle | pirate | 970d0f87-b38d-4bb4-a238-ab49472b5e3a | 1 → 2 | 452 | 122 | 50 | Profil und Farbe |
| Warehouse Wharf Steps | pirate | 52447b6d-7974-4ede-ba14-c0e02ddbde20 | 1 → 2 | 704 | 206 | 84 | Profil und Farbe |
| Wharf Goods Warehouse | pirate | 30c12004-6f4b-4b93-a4a0-463cd2c80fb0 | 1 → 2 | 1600 | 456 | 186 | Profil und Farbe |
| Assembly Line Coupe | factory | 5db2295e-7cd3-43a3-bc79-201397efac9d | 1 → 2 | 2116 | 606 | 246 | Profil und Farbe |
| Carrier Line Viaduct Pier | factory | 5929a1b7-f6e1-40b7-ae15-036c4678cb26 | 1 → 2 | 388 | 88 | 44 | Profil und Farbe |
| Factory Assembly Hall Bay | factory | 8e782b99-3368-4bbb-949a-7338776c8140 | 1 → 2 | 984 | 272 | 110 | Profil und Farbe |
| Factory Auto Carrier | factory | 04e43447-ef37-4228-bbe3-8bb1fd7745ca | 1 → 2 | 1432 | 414 | 168 | Profil und Farbe |
| Factory Carrier Track | factory | 8afaf13d-3a2e-449b-8fd9-6a109066e8de | 1 → 2 | 452 | 122 | 50 | Profil und Farbe |
| Factory Catenary Mast | factory | 02546bbf-9ee7-4aa1-97ff-a14da2e03e89 | 1 → 2 | 616 | 176 | 72 | Profil und Farbe |
| Factory Freight Terminal | factory | 6078f14f-567e-408c-b6af-821510e0d030 | 1 → 2 | 1044 | 304 | 124 | Profil und Farbe |
| Factory Inspection Hoop | factory | 77ebd0ec-b5bb-4558-9b19-2e5ddadfbfb9 | 1 → 2 | 528 | 164 | 66 | Profil und Farbe |
| Factory Lift Truck | factory | a2387e72-47fb-4b52-9a55-0aff001de847 | 1 → 2 | 2068 | 588 | 240 | Profil und Farbe |
| Factory Machine Room | factory | 6849f418-309c-42ed-bc5b-d4e6d8f5942a | 1 → 2 | 808 | 246 | 100 | Profil und Farbe |
| Factory Outbound Lift Hall | factory | 8f0ee883-77f5-4ff2-ab88-fea0ee0e8069 | 1 → 2 | 1964 | 580 | 236 | Profil und Farbe |
| Factory Paint Curtain Gate | factory | f4975e61-dafd-4383-8a1f-9788cad4e9b4 | 1 → 2 | 1088 | 336 | 136 | Profil und Farbe |
| Factory Paint Tin | factory | 6636b8c3-9575-490a-9e2f-24622df31ae8 | 2 → 3 | 1244 | 408 | 156 | Profil und Farbe |
| Factory Powder Silo | factory | 841145fd-c406-44c6-aa17-8a181a3edbf7 | 1 → 2 | 1300 | 386 | 155 | Profil und Farbe |
| Factory Press Gallery | factory | 585fbe40-3588-4fde-b6d0-130a7b36de9f | 1 → 2 | 452 | 116 | 46 | Profil und Farbe |
| Factory Roller Belt | factory | 3aa1bd3d-9181-4248-859c-c89b6ceda9bd | 1 → 2 | 2884 | 822 | 334 | Profil und Farbe |
| Factory Sawtooth Works | factory | 8f99e126-235e-4ff1-8f1a-406188c6fc6f | 1 → 2 | 2264 | 668 | 272 | Profil und Farbe |
| Factory Siding Gantry | factory | ba3504ba-3d4d-4246-ad10-e9152065aa94 | 1 → 2 | 520 | 158 | 64 | Profil und Farbe |
| Factory Spray Booth Wall | factory | f273e680-b4f1-418c-8ab4-4519e7d0b242 | 1 → 2 | 556 | 156 | 64 | Profil und Farbe |
| Factory Striped Stack | factory | ae8ed254-9e02-4b5a-94c9-5e84ad8d9d02 | 1 → 2 | 1616 | 518 | 210 | Profil und Farbe |
| Factory Transfer Skywalk | factory | 056f1959-a9dd-476c-a818-533e1d631345 | 1 → 2 | 704 | 206 | 84 | Profil und Farbe |
| Factory Vehicle Pallet | factory | 4fbb2ba0-51a1-483a-b54f-4cacdba9703e | 1 → 2 | 508 | 170 | 68 | Profil und Farbe |
| Factory West Rail Shed | factory | 85bb1c69-a046-4f49-a717-413cb99a6e28 | 1 → 2 | 684 | 212 | 86 | Profil und Farbe |
| Factory Yard Bin | factory | a37bf7ef-4a14-447a-ac17-3cf61867626b | 1 → 2 | 504 | 150 | 60 | Profil und Farbe |
| Factory Yard Bridge Crane | factory | 04e6a2e7-8001-44a8-8d0f-1c057b184bdf | 1 → 2 | 1040 | 276 | 112 | Profil und Farbe |
| Lift Truck Pallet Load | factory | c97d7812-bf36-416c-832b-42b261b86518 | 1 → 2 | 376 | 98 | 40 | Profil und Farbe |
| Optical Inspection Rail | factory | a80dc7b3-0c10-4fea-bb57-7755eb65b361 | 1 → 2 | 756 | 238 | 96 | Profil und Farbe |
| Paint Cell Ceiling Rail | factory | c30c96f9-9def-4ad4-8625-117bed78be65 | 1 → 2 | 432 | 128 | 52 | Profil und Farbe |
| Paint Cell Robot | factory | 48bba18f-ff72-4f2a-b118-3f31f8c2b675 | 1 → 2 | 1584 | 453 | 180 | Profil und Farbe |
| Press Line Crossbeam | factory | b558a587-0a41-406c-b47c-1fa7bcbdfe64 | 1 → 2 | 608 | 172 | 70 | Profil und Farbe |
| Press Lower Platen | factory | 555cd312-cd2c-4b33-a3d3-e582b5de63c0 | 1 → 2 | 1180 | 412 | 167 | Profil und Farbe |
| Press Moving Die | factory | 897c3308-0f05-42b6-83cd-ad201d733a4f | 1 → 2 | 688 | 198 | 80 | Profil und Farbe |
| West Gate Loaded Carrier | factory | d017d3e7-db9b-4e46-bb33-b6a10dcb4488 | 1 → 2 | 3752 | 1062 | 432 | Profil und Farbe |
| Canal Timber Span | medieval | cc4ee050-eab1-4def-9950-ff63dab18316 | 1 → 2 | 848 | 250 | 102 | Profil und Farbe |
| Castle Battlement Crown | medieval | 71fcafc4-c758-44ad-b4e1-91a08b670eaf | 1 → 2 | 960 | 300 | 118 | Profil und Farbe |
| Castle Draft Horse | medieval | e5007774-f6ff-41be-9153-8b242424c58a | 1 → 2 | 2040 | 456 | 186 | Profil und Farbe |
| Castle Pennant Spire | medieval | a7cc383b-d02a-407e-91f5-1b77f42d58eb | 1 → 2 | 536 | 288 | 186 | Farb- und Lichtdetails |
| Castle Rampart | medieval | 4ed8b299-46ae-4e2f-88c2-550e157a399e | 1 → 2 | 592 | 284 | 116 | Profil und Farbe |
| Castle Woodland Spruce | medieval | c9db9305-221c-4932-b262-258d395ff55e | 1 → 2 | 1584 | 426 | 174 | Profil und Farbe |
| Guild Arcade | medieval | 94f7504e-e966-43a4-886e-0782827bce9c | 1 → 2 | 440 | 108 | 44 | Profil und Farbe |
| Guild Town Hall | medieval | d483e0ea-5ced-4e5f-b6d0-f0f7bc156b92 | 1 → 2 | 1360 | 444 | 180 | Profil und Farbe |
| Hamlet Cottage | medieval | 762dec2b-aecc-47c8-984f-d577fdc20d71 | 1 → 2 | 952 | 272 | 110 | Profil und Farbe |
| Harvest Sheaves | medieval | 2cb67718-210d-4b77-9793-83863334dc73 | 1 → 2 | 2116 | 602 | 244 | Profil und Farbe |
| Jousting Gallery | medieval | d989464f-c63c-4626-b792-8ca341432d22 | 1 → 2 | 420 | 96 | 48 | Profil und Farbe |
| Jousting Pennant | medieval | be8ef784-974d-4046-99e9-97038e6718c0 | 1 → 2 | 308 | 166 | 132 | Farb- und Lichtdetails |
| Jousting Pony Rider | medieval | d5fa061b-f63c-43af-a608-d672da3d192d | 1 → 2 | 1392 | 315 | 126 | Profil und Farbe |
| Keep Candle Crown | medieval | 3d984ae6-004c-4bd7-8874-5195283fac7d | 1 → 2 | 3680 | 1183 | 479 | Profil und Farbe |
| Keep Gatehouse | medieval | d9abc5fc-be05-4206-9986-6d0cdd79d093 | 1 → 2 | 552 | 168 | 68 | Profil und Farbe |
| Keep Lancet Window | medieval | c81a1b21-dc2f-4ffb-bdd7-77ca5020d33f | 1 → 2 | 380 | 170 | 64 | Profil und Farbe |
| Keep Portcullis | medieval | 454ce48a-c856-4df1-9fb6-a9a7a14f89df | 1 → 2 | 1656 | 530 | 216 | Profil und Farbe |
| Keep Rib Vault | medieval | 5e83619e-f998-4176-890e-0ad3064e811e | 1 → 2 | 472 | 132 | 54 | Profil und Farbe |
| Keep Sconce | medieval | fe84d10e-f5b0-4e58-addc-f4eb8b3e1400 | 1 → 2 | 552 | 162 | 65 | Profil und Farbe |
| Medieval Barrel | medieval | 79e53ce8-9ea8-45f0-916f-f065311e1847 | 2 → 3 | 3260 | 1046 | 426 | Profil und Farbe |
| Millrace Paddle Wheel | medieval | 3149cd45-bda4-4f44-8249-6377a6b25fc4 | 1 → 2 | 2480 | 712 | 290 | Profil und Farbe |
| Millrace Water Channel | medieval | 029bb1c0-34eb-47c6-9239-4bbdf0aeb266 | 1 → 2 | 336 | 76 | 30 | Profil und Farbe |
| Old Town Apple Booth | medieval | 1bb0c2f4-71c6-40ab-8941-0b44f7de4445 | 1 → 2 | 1820 | 528 | 214 | Profil und Farbe |
| Rampart Store Cottage | medieval | ea56a566-9ee5-4931-8eeb-685f32ab7cf9 | 1 → 2 | 788 | 222 | 90 | Profil und Farbe |
| River Timber Mill | medieval | 59a6d03e-b507-4028-b53b-8d9001c81c7e | 1 → 2 | 996 | 294 | 120 | Profil und Farbe |
| Sawmill Loading Bay | medieval | 114d7d3b-b644-4619-920a-737ddbd958d8 | 1 → 2 | 388 | 88 | 36 | Profil und Farbe |
| Sawmill Log Rack | medieval | dce2421d-9052-4697-8ab3-0f5cca52c74f | 1 → 2 | 1736 | 496 | 201 | Profil und Farbe |
| Sawmill Timber Shed | medieval | e61a8e94-f313-46ba-9790-a0d98e0d7237 | 1 → 2 | 1000 | 314 | 128 | Profil und Farbe |
| Summit Dragon | medieval | 837edbb0-f7ad-401f-9a52-902be8723ccf | 1 → 2 | 2744 | 703 | 284 | Profil und Farbe |
| Village Hay Wagon | medieval | 0faede29-b95f-4f04-b786-3aa855729cda | 1 → 2 | 2756 | 787 | 314 | Profil und Farbe |
| Arena Mown Pitch | leipzig | 48ee07f9-fb0c-4998-850c-50b46d3aab5e | 1 → 2 | 492 | 236 | 64 | Farb- und Lichtdetails |
| Arena Player Tunnel | leipzig | fddff781-d934-4bf2-88c8-0f53cd59fcc2 | 1 → 2 | 468 | 130 | 52 | Profil und Farbe |
| Arena Twin Floodlight Pylon | leipzig | 783bdb13-069d-4e69-99e6-9a5782972290 | 1 → 2 | 1468 | 670 | 272 | Profil und Farbe |
| Augustusplatz Bike Shelter | leipzig | bef3c4dd-4817-4c5f-9b1f-ab66f7a50105 | 1 → 2 | 824 | 306 | 120 | Profil und Farbe |
| Augustusplatz City Bike | leipzig | fa3e20a8-a72d-4d68-9d4a-a57899aeee74 | 1 → 2 | 1804 | 606 | 246 | Profil und Farbe |
| Augustusplatz Granite Seat | leipzig | 3eb0d48e-9b38-43d7-bad0-f16f2c18bf4c | 1 → 2 | 1344 | 396 | 160 | Profil und Farbe |
| Augustusplatz Plaza Sign | leipzig | 1696c47b-0eed-409d-97f3-dfe3c8773a86 | 1 → 2 | 464 | 124 | 50 | Profil und Farbe |
| Augustusplatz Rose Bed | leipzig | 87a297ff-1aab-4e00-aa7e-e93331497309 | 1 → 2 | 2156 | 562 | 228 | Profil und Farbe |
| Augustusplatz Visitor | leipzig | d4e5fb5c-0af2-40a8-a274-1f249b34f728 | 1 → 2 | 808 | 192 | 78 | Profil und Farbe |
| Bandstand Pipe Organ | leipzig | e736cdc8-edb3-4ca3-a342-4c5ec07b71e2 | 1 → 2 | 3632 | 972 | 395 | Profil und Farbe |
| Bandstand Speaker | leipzig | 5199e2a8-a2ad-44bd-8961-3dc3bac86a8b | 1 → 2 | 1120 | 304 | 130 | Profil und Farbe |
| Boulevard Bronze Finial | leipzig | f1f831b0-cceb-47be-8af5-0e25c200eda6 | 1 → 2 | 320 | 88 | 46 | Profil und Farbe |
| Boulevard Cantilever Bench | leipzig | 9ec3345c-e25e-410e-b916-7c2c68fe7293 | 1 → 2 | 604 | 178 | 72 | Profil und Farbe |
| Boulevard Marigold Border | leipzig | 20ac558a-1ebb-4afc-8624-9630cb98128d | 1 → 2 | 1528 | 402 | 164 | Profil und Farbe |
| Clara Bank Sedges | leipzig | 954f7ac9-c545-4298-9774-5f41ffd6ece5 | 1 → 2 | 928 | 240 | 98 | Profil und Farbe |
| Clara Boathouse Nameboard | leipzig | 65522fcf-c733-4435-b170-85ad38c0ce9a | 1 → 2 | 584 | 314 | 128 | Farb- und Lichtdetails |
| Clara Bridge Finial | leipzig | 7172588d-cadf-431f-9097-5445a0633f6f | 1 → 2 | 432 | 110 | 46 | Profil und Farbe |
| Clara Fair Pennants | leipzig | 38ea4ca2-351e-4230-bfd4-59c292c987e0 | 1 → 2 | 348 | 186 | 76 | Farb- und Lichtdetails |
| Clara Fair Visitor | leipzig | 88b20e9a-8274-4125-8b5d-7ce6b9945209 | 1 → 2 | 908 | 204 | 82 | Profil und Farbe |
| Clara Festival Balloon | leipzig | 8efddd84-5454-4343-aad2-0cc52d833e36 | 1 → 2 | 1094 | 353 | 143 | Profil und Farbe |
| Clara Floating Landing | leipzig | 433ef2dd-4d48-4a90-ab06-99c378af1d0a | 1 → 2 | 752 | 216 | 88 | Profil und Farbe |
| Clara Flower Ribbon | leipzig | 2e2336ba-370f-48bd-8606-6be038b99bc5 | 1 → 2 | 1332 | 344 | 140 | Profil und Farbe |
| Clara Gate Lodge | leipzig | 4ce7cb41-9c0b-45e2-9227-af8cc43224b6 | 1 → 2 | 720 | 202 | 82 | Profil und Farbe |
| Clara Gilded Entrance | leipzig | fea48e95-1715-4c04-b27c-45fe08b4cf68 | 1 → 2 | 1148 | 330 | 134 | Profil und Farbe |
| Clara Lake Double | leipzig | ce658260-6456-4cfe-9492-f9104bfb57d8 | 1 → 2 | 540 | 170 | 68 | Profil und Farbe |
| Clara Lake Sailboat | leipzig | 6db95312-2889-499b-9af3-6392d258c35b | 1 → 2 | 528 | 158 | 64 | Profil und Farbe |
| Clara Lakeside Pier | leipzig | d93cfe0f-4c23-4bd0-a694-ca13c6d4ffc3 | 1 → 2 | 1156 | 330 | 134 | Profil und Farbe |
| Clara Music Pavilion | leipzig | 29c4652a-9261-480d-ae09-7615a691e736 | 1 → 2 | 2504 | 713 | 290 | Profil und Farbe |
| Clara Ornamental Tree | leipzig | 7a15735b-5cb2-477d-bfc0-e833bc4119a9 | 1 → 2 | 804 | 226 | 92 | Profil und Farbe |
| Clara Park Lantern | leipzig | 072b201f-e963-4f0a-b7e6-82c978658fb1 | 1 → 2 | 608 | 168 | 68 | Profil und Farbe |
| Clara Rental Canoe | leipzig | ef39e736-798c-4e9d-9807-cab621826a34 | 1 → 2 | 404 | 96 | 38 | Profil und Farbe |
| Clara Rose Topiary | leipzig | f9495622-e1d5-435c-b47c-5a9b29b904b7 | 1 → 2 | 1040 | 254 | 96 | Profil und Farbe |
| Clara Timber Boathouse | leipzig | cd74f9e0-99c2-40b1-9889-48359fb37de3 | 1 → 2 | 1456 | 436 | 176 | Profil und Farbe |
| Cycle Hire Terminal | leipzig | 83f1499e-157d-494e-af89-0c285161fec5 | 1 → 2 | 440 | 128 | 52 | Profil und Farbe |
| Elster Brick Warehouse | leipzig | b042be44-b75a-4ac5-804e-6e979c346c5a | 1 → 2 | 2360 | 612 | 248 | Profil und Farbe |
| Elster Canal Banner | leipzig | 1e2d5ec9-5013-4ca1-aaa6-0ac564607c22 | 1 → 2 | 676 | 182 | 74 | Profil und Farbe |
| Elster Canal Lighter | leipzig | 2507e91c-ea01-44aa-966f-cd2ec78b2177 | 1 → 2 | 432 | 112 | 44 | Profil und Farbe |
| Elster Launch Ramp Deck | leipzig | 903a388e-93ab-40d3-80b2-c69d81f76c9c | 1 → 2 | 428 | 110 | 44 | Profil und Farbe |
| Elster Passenger Launch | leipzig | 716b756d-6fc2-4e6d-9c9a-f1594e050b2e | 1 → 2 | 1584 | 492 | 200 | Profil und Farbe |
| Elster Quay Post | leipzig | 31be6d96-b8cd-44ba-9ad8-688b250389ca | 1 → 2 | 640 | 184 | 74 | Profil und Farbe |
| Elster Racing Four | leipzig | 603f54a1-7bb9-4254-9757-0121d30ed349 | 1 → 2 | 976 | 280 | 114 | Profil und Farbe |
| Elster Red Handrail | leipzig | dabb789b-868a-4483-b038-59ccd59efaf9 | 1 → 2 | 500 | 140 | 56 | Profil und Farbe |
| Elster Tram Crossing | leipzig | b12adc2e-7286-40ee-98b3-2e063500fd43 | 1 → 2 | 756 | 408 | 166 | Farb- und Lichtdetails |
| Elster Viaduct Bearing | leipzig | bd960564-cb07-4167-843c-27ca19804068 | 1 → 2 | 332 | 72 | 32 | Profil und Farbe |
| Elsterkai Timber Landing | leipzig | efc9e8a4-f476-4727-909d-44b4e28b264f | 1 → 2 | 1064 | 400 | 163 | Profil und Farbe |
| Elsterkai Warehouse Crest | leipzig | 1a793d46-8446-42bc-abde-9724a9537103 | 1 → 2 | 1100 | 316 | 128 | Profil und Farbe |
| Gewandhaus Cornice Sign | leipzig | 3010767c-6b1f-4bf7-a6c1-37a561f63522 | 1 → 2 | 1036 | 300 | 122 | Profil und Farbe |
| Leipzig Articulated Tram | leipzig | c4f826a0-4bd6-448b-86f5-a7981dc4427f | 1 → 2 | 2952 | 842 | 342 | Profil und Farbe |
| Leipzig Battle Monument | leipzig | 9dfc46d7-2dcf-4182-a47b-08dff332201c | 1 → 2 | 2028 | 667 | 270 | Profil und Farbe |
| Leipzig Boulevard Lantern | leipzig | 3dd2e6dc-8abc-4d37-83c2-9d94164e68cc | 1 → 2 | 800 | 216 | 88 | Profil und Farbe |
| Leipzig Cafe Pair | leipzig | 74667234-736a-4b64-83cd-ef73a4a5e67e | 1 → 2 | 924 | 264 | 108 | Profil und Farbe |
| Leipzig Central Train Hall | leipzig | db8fa3b8-7101-49b5-b9da-c0c66ee766a9 | 1 → 2 | 1268 | 610 | 250 | Profil und Farbe |
| Leipzig City Tower | leipzig | f369db20-3d36-420c-8f1d-53268c154fab | 1 → 2 | 1120 | 486 | 198 | Profil und Farbe |
| Leipzig Corner Flag | leipzig | 71fcf0b3-641b-4a70-99a1-f5fbbc64c317 | 1 → 2 | 272 | 146 | 100 | Farb- und Lichtdetails |
| Leipzig Double Decker | leipzig | b170d32e-99fe-46b1-9bb7-faf84cf5b241 | 1 → 2 | 1728 | 500 | 204 | Profil und Farbe |
| Leipzig Double M Pylon | leipzig | c20590a5-1801-4eac-aade-8b7c11b8c75d | 1 → 2 | 968 | 288 | 116 | Profil und Farbe |
| Leipzig Flower Stall | leipzig | 618f739f-56d7-4fb0-aaf8-546586f767ca | 1 → 2 | 2736 | 710 | 288 | Profil und Farbe |
| Leipzig Formal Parterre | leipzig | 45208ce2-7501-4d01-9014-905fb506c4f9 | 1 → 2 | 1268 | 368 | 150 | Profil und Farbe |
| Leipzig Fruit Kiosk | leipzig | 795864a5-d5a3-4a90-bb77-ede680bb3d1d | 1 → 2 | 788 | 226 | 92 | Profil und Farbe |
| Leipzig Garden Terrace | leipzig | 9dc7d55e-9cc1-4d42-a90f-3fd5a13500e4 | 1 → 2 | 524 | 136 | 60 | Profil und Farbe |
| Leipzig Gewandhaus | leipzig | 9d2de5e6-c1db-4f27-bce3-1891ba3e1028 | 1 → 2 | 2464 | 776 | 284 | Profil und Farbe |
| Leipzig HBF Rail Sign | leipzig | 0c28a8e7-e2c8-4e41-9423-4be990e62d9a | 1 → 2 | 1048 | 306 | 124 | Profil und Farbe |
| Leipzig Inlaid Tramway | leipzig | 00292bb1-44e9-4fef-808c-efee1ae65f70 | 1 → 2 | 276 | 122 | 50 | Profil und Farbe |
| Leipzig Lecture Wing | leipzig | 64d97280-acfa-4764-ba9a-82278d53315f | 1 → 2 | 948 | 304 | 124 | Profil und Farbe |
| Leipzig Lime Walk Arbor | leipzig | db3f2875-6465-475f-9584-e591a2725a07 | 1 → 2 | 932 | 226 | 92 | Profil und Farbe |
| Leipzig Market Arcade | leipzig | d503f713-3d25-4734-abde-b4db70aad397 | 1 → 2 | 468 | 122 | 50 | Profil und Farbe |
| Leipzig Opera | leipzig | e0540e8c-c3d7-4d1e-a9e7-de8b804ec951 | 1 → 2 | 2644 | 752 | 306 | Profil und Farbe |
| Leipzig Park Bench | leipzig | 3e3a6c30-a63d-4ab8-92eb-d9a204c0cecd | 2 → 3 | 1044 | 304 | 124 | Profil und Farbe |
| Leipzig Paulinum | leipzig | 48a0bb1d-c10b-4dd3-a611-2531d78cefc3 | 1 → 2 | 2144 | 694 | 282 | Profil und Farbe |
| Leipzig Regional Coach | leipzig | a5a41458-c4e7-47d5-916e-eb517ddfd92c | 1 → 2 | 1496 | 426 | 174 | Profil und Farbe |
| Leipzig Street Lantern | leipzig | 4a780b23-b81a-4d68-8bd3-c4f2628f17b1 | 1 → 2 | 636 | 170 | 68 | Profil und Farbe |
| Leipzig Street Lime | leipzig | 524fc6b2-2357-4c84-b9bb-3f54f438b30a | 1 → 2 | 876 | 212 | 100 | Profil und Farbe |
| Leipzig Tram Shelter | leipzig | c788e03e-97bd-463f-b689-a1f2d67a6090 | 1 → 2 | 332 | 84 | 34 | Profil und Farbe |
| Leipzig Tram Stop Sign | leipzig | 1742f5f2-29e2-4e4e-bc55-5098580d7403 | 1 → 2 | 468 | 126 | 51 | Profil und Farbe |
| Leipzig Wilhelminian Block | leipzig | 9fffd4d2-0224-4ef7-a315-eb0a95d8c95f | 1 → 2 | 2008 | 600 | 244 | Profil und Farbe |
| Leipzig Zebra Crossing | leipzig | 8beacb43-b5dd-4208-9f4a-2921b51bd064 | 1 → 2 | 180 | 96 | 38 | Farb- und Lichtdetails |
| Maedler Passage Entrance | leipzig | 89942007-7de7-4257-a64b-57c51f4a9bdd | 1 → 2 | 824 | 236 | 96 | Profil und Farbe |
| Mende Bronze Hippocamp | leipzig | c470b01a-f075-4dba-8d64-7838bb472d10 | 1 → 2 | 1024 | 228 | 92 | Profil und Farbe |
| Mende Obelisk | leipzig | 3fabeb02-7953-4722-a5dd-a5f7f2cf5059 | 1 → 2 | 612 | 179 | 72 | Profil und Farbe |
| Mende Quatrefoil Pool | leipzig | f5747ba0-04c9-4989-9f4b-f7cc2c123205 | 1 → 2 | 1260 | 506 | 206 | Profil und Farbe |
| Messe Entrance Bay | leipzig | c435ab66-50e6-47c1-abcb-f714282104ec | 1 → 2 | 444 | 100 | 40 | Profil und Farbe |
| Messe Glass Hall | leipzig | 0bb9df74-7d5d-494f-96a2-4584872ff45a | 1 → 2 | 468 | 116 | 72 | Profil und Farbe |
| Messe Light Portal | leipzig | 28af7e9a-133e-48cf-8c86-d3f01fe350fd | 1 → 2 | 368 | 76 | 30 | Profil und Farbe |
| Monument Bronze Portal | leipzig | 8fff4e3e-74ea-4976-a787-3e0279649ed7 | 1 → 2 | 896 | 362 | 146 | Profil und Farbe |
| Monument Exhibition Hall | leipzig | 77ebab2c-e74d-4914-a8a5-e5dd904922f9 | 1 → 2 | 732 | 224 | 90 | Profil und Farbe |
| Monument Garden Visitors | leipzig | df478668-30a1-4f1d-8ac2-41dfdd504bdd | 1 → 2 | 1904 | 486 | 198 | Profil und Farbe |
| Monument Grand Stair | leipzig | 2fae17c9-238c-4e76-b2f9-86d214c0f025 | 1 → 2 | 2048 | 586 | 238 | Profil und Farbe |
| Monument Michael Relief | leipzig | b1cee556-ea8d-439b-8c08-25049574251c | 1 → 2 | 740 | 228 | 92 | Profil und Farbe |
| Monument Reflecting Pool | leipzig | 705819bf-5b6c-47c1-b883-cd0fe7921403 | 1 → 2 | 120 | 64 | 26 | Farb- und Lichtdetails |
| Monument Stair Sphinx | leipzig | 44f46095-1ef5-4609-bd51-d7562c1cea1c | 1 → 2 | 424 | 94 | 48 | Profil und Farbe |
| Monument Stone Procession | leipzig | f27cdd7b-0bb7-40ca-a548-1eff3dc615db | 1 → 2 | 1116 | 324 | 132 | Profil und Farbe |
| Old Town Hall Clocktower | leipzig | ef464492-9358-4f47-b3c0-adf7a41a9a4f | 1 → 2 | 896 | 256 | 102 | Profil und Farbe |
| Old Town Hall Frontage | leipzig | 11cf702a-0e75-43e0-b1ee-694b939c2e2b | 1 → 2 | 608 | 156 | 64 | Profil und Farbe |
| Opera Bistro Chair | leipzig | b804a5bf-ceb9-4844-b36e-263239cd6ac0 | 1 → 2 | 576 | 164 | 66 | Profil und Farbe |
| Opera Bistro Table | leipzig | b8576ee3-50fe-4498-b706-6c60dfc02db5 | 1 → 2 | 740 | 224 | 92 | Profil und Farbe |
| Opera Coffee Cup | leipzig | 66422c18-4e49-4fd2-809b-162b446338bd | 1 → 2 | 692 | 352 | 143 | Profil und Farbe |
| Opera Leipzig Nameplate | leipzig | 8aa462c1-70aa-489b-a27d-e2bb21118a2f | 1 → 2 | 592 | 318 | 130 | Farb- und Lichtdetails |
| Opera Terrace Parasol | leipzig | 77d5cf18-38ea-4e32-a9bf-9e3858f663f2 | 1 → 2 | 624 | 222 | 90 | Profil und Farbe |
| Panorama Portico | leipzig | 8774771b-8462-4937-81db-c37ef0188568 | 1 → 2 | 1264 | 388 | 158 | Profil und Farbe |
| Panorama Restaurant Header | leipzig | d7a17fb3-bfce-4e7b-bc77-5d29cc4997d7 | 1 → 2 | 900 | 260 | 106 | Profil und Farbe |
| Park Brass Trumpet | leipzig | 9ef77a64-7cdb-40d5-98a2-7d039c12ff2c | 1 → 2 | 1496 | 440 | 179 | Profil und Farbe |
| Passage Chandelier | leipzig | 242084a8-1f16-46f3-9f9a-0c266eb52a39 | 1 → 2 | 2120 | 626 | 254 | Profil und Farbe |
| Passage Shopfront | leipzig | aca4de0b-0644-4877-803b-4f770bfc0930 | 1 → 2 | 624 | 164 | 66 | Profil und Farbe |
| Passage Wall Lantern | leipzig | 62012a48-44f7-43af-b304-640cf5521833 | 1 → 2 | 508 | 152 | 62 | Profil und Farbe |
| Paulinum Entrance Lettering | leipzig | 92ee173e-35e8-4349-bd4e-f15f656c69d9 | 1 → 2 | 456 | 246 | 100 | Farb- und Lichtdetails |
| Riverside Fair Tent | leipzig | f69a4848-c281-4ca3-bc54-6b400f99d7c9 | 1 → 2 | 1236 | 374 | 152 | Profil und Farbe |
| Saxon Arcade House | leipzig | a9500f00-e856-4bef-b564-5fd363b0d824 | 1 → 2 | 1780 | 424 | 172 | Profil und Farbe |
| Saxon Market Awning | leipzig | a5b2ffe6-ecc2-41a3-be64-871768b30011 | 1 → 2 | 628 | 212 | 212 | Profil und Farbe |
| Saxon Street Bunting | leipzig | dd1f3d72-640a-43f2-9f78-f5ac434a71a4 | 1 → 2 | 620 | 334 | 135 | Farb- und Lichtdetails |
| Arara Parade Float | rio | 3afc8f82-8034-4b2d-8443-8089931e3952 | 1 → 2 | 2420 | 688 | 280 | Profil und Farbe |
| Copacabana Beach Towel | rio | 410d18a4-a748-4939-bfa2-ad11c326813a | 1 → 2 | 412 | 222 | 90 | Farb- und Lichtdetails |
| Copacabana Parasol | rio | de37f624-8a26-4429-a8f8-7a2a2ea3cba8 | 1 → 2 | 660 | 182 | 74 | Profil und Farbe |
| Copacabana Wave Paving | rio | 3dfb226a-ad06-4844-be97-5d170f87e58c | 1 → 2 | 516 | 278 | 112 | Farb- und Lichtdetails |
| Corcovado Cristo | rio | 4f365644-1fea-4c49-ad52-4c5e23fa411f | 1 → 2 | 968 | 423 | 170 | Profil und Farbe |
| Favela Hillside House | rio | 8327f229-b0cb-498e-9b91-69fc64c52115 | 1 → 2 | 2188 | 210 | 86 | Neuentwurf |
| Favela Laundry | rio | 0ece19a2-9db7-4df7-a795-29be15a3d1e8 | 1 → 2 | 1048 | 306 | 124 | Profil und Farbe |
| Favela Roof Cistern | rio | b211d927-f8b8-4e83-a629-e12482ddbd2b | 1 → 2 | 812 | 287 | 117 | Profil und Farbe |
| Guanabara Twin Sail | rio | 176a9fc1-1714-4e92-aa8f-e33806008b87 | 1 → 2 | 320 | 124 | 50 | Profil und Farbe |
| Rio Arena Blue Bleachers | rio | 36b54da1-f504-47c5-bdc5-36d439c480a7 | 1 → 2 | 1028 | 330 | 134 | Profil und Farbe |
| Rio Arena Brazil Flag | rio | 4def4fc5-b453-43ef-8ab1-c74335e125cd | 1 → 2 | 288 | 154 | 62 | Farb- und Lichtdetails |
| Rio Arena Fan Palm | rio | b86cf764-14ef-4134-a035-779e50e4eb88 | 1 → 2 | 1852 | 480 | 196 | Profil und Farbe |
| Rio Arena Golden Football | rio | db0913b5-7a6b-466b-8e4b-fe4e544b2bc8 | 1 → 2 | 1296 | 401 | 163 | Profil und Farbe |
| Rio Arena Grove Tree | rio | d50fdd07-24ce-4110-8860-7e54e9bf8f35 | 1 → 2 | 816 | 246 | 188 | Profil und Farbe |
| Rio Arena Shade Canopy | rio | 48733409-69e3-41ae-9593-e8e27964b375 | 1 → 2 | 464 | 128 | 100 | Profil und Farbe |
| Rio Banner Lamp | rio | fa8c3ba7-0f63-4aa0-b1cb-56f4bfc10fd4 | 2 → 3 | 1308 | 402 | 164 | Profil und Farbe |
| Rio Bateria Drummer | rio | fe22d222-9926-498a-8255-cf9c13149354 | 1 → 2 | 1820 | 522 | 206 | Profil und Farbe |
| Rio Beach Chair | rio | f2ab665c-af8b-4b49-bd1b-a639b4b33c64 | 2 → 3 | 524 | 152 | 62 | Profil und Farbe |
| Rio Beach Table | rio | b3ed3f73-9570-4a38-926e-848aae6e4f1d | 2 → 3 | 1376 | 397 | 161 | Profil und Farbe |
| Rio Blue Gold Macaw | rio | 72b3b17e-2185-4d13-b7b1-2a4be1e6f0ee | 1 → 2 | 4358 | 312 | 126 | Neuentwurf |
| Rio Brick Lofts | rio | ebcdf215-b86e-4f27-aa83-b7886499daf9 | 1 → 2 | 1636 | 486 | 198 | Profil und Farbe |
| Rio Bus Stop | rio | 9751485b-aa56-4dc0-8ab0-97068ead1efe | 2 → 3 | 900 | 256 | 104 | Profil und Farbe |
| Rio Canopy Door | rio | 256d0aa5-969d-45ea-a265-e6fee661a3cf | 1 → 2 | 576 | 184 | 184 | Profil und Farbe |
| Rio Channel Bloom Shrub | rio | 6968503f-fb35-42ab-847b-80c670a6585e | 1 → 2 | 500 | 200 | 44 | Profil und Farbe |
| Rio Channel Boulder | rio | 198721aa-8bb9-498e-8df7-8a3a2341cf57 | 1 → 2 | 112 | 100 | 52 | Farb- und Lichtdetails |
| Rio Coconut Palm | rio | fcc7aa54-b795-4805-ad22-ed036fd022fa | 1 → 2 | 2580 | 348 | 142 | Neuentwurf |
| Rio Coral Fins | rio | 16ad1eea-9b5d-499c-a083-32c2b73299c7 | 1 → 2 | 1360 | 388 | 158 | Profil und Farbe |
| Rio Deco Palace | rio | 0a07c586-3864-4ff3-8ba2-1628b1aec067 | 1 → 2 | 2276 | 580 | 236 | Profil und Farbe |
| Rio Festival Cantilever | rio | 4ce158d5-08f0-4a56-8703-227fafcd7d6f | 1 → 2 | 452 | 148 | 60 | Profil und Farbe |
| Rio Festival Line | rio | db1da371-ebc8-40b6-9d10-781223638f94 | 1 → 2 | 856 | 246 | 100 | Profil und Farbe |
| Rio Flamboyant | rio | 8183c0cc-a1e4-46db-8bea-5bb701ec4722 | 1 → 2 | 3256 | 807 | 328 | Profil und Farbe |
| Rio Futsal Boundary Wall | rio | 9ad55c1d-5f63-4664-b3fa-1e0e907f7b41 | 1 → 2 | 648 | 298 | 120 | Profil und Farbe |
| Rio Futsal Court | rio | 1b6f44e3-faf7-4b34-b8de-255f2048d0b5 | 1 → 2 | 716 | 226 | 58 | Profil und Farbe |
| Rio Futsal Goal | rio | c93eb5e4-2fe5-441e-96da-18dd26b0f543 | 1 → 2 | 1756 | 486 | 198 | Profil und Farbe |
| Rio Golden Ipe | rio | dd8a11db-610b-442f-ad2f-005946917522 | 1 → 2 | 3256 | 807 | 328 | Profil und Farbe |
| Rio Hanging Gardens | rio | e829b5cd-41d2-4f37-8850-df7fcaad8e22 | 1 → 2 | 1448 | 332 | 134 | Profil und Farbe |
| Rio Heliconia | rio | 8bc3548e-7d8e-42cd-9a20-05bf1df8f172 | 1 → 2 | 1940 | 496 | 202 | Profil und Farbe |
| Rio Hillside Steps | rio | e245ae42-ca5a-4ace-9b53-5f8dd550bcba | 1 → 2 | 464 | 128 | 60 | Profil und Farbe |
| Rio Lookout Floral Hedge | rio | cf6ffe2c-9a44-431e-aaa8-d2b1d89cbfc7 | 1 → 2 | 828 | 198 | 80 | Profil und Farbe |
| Rio Lookout Rock Portal | rio | 265973a8-75ba-4ce3-a25d-3b0097cc028e | 1 → 2 | 420 | 180 | 62 | Profil und Farbe |
| Rio Match Ball | rio | 61b4c5df-a349-466b-ba1c-bb9cb7a7a0ac | 1 → 2 | 1356 | 472 | 192 | Profil und Farbe |
| Rio Open Arena | rio | 2233fc5d-36a0-4e37-a96d-bd4741919529 | 1 → 2 | 2932 | 1134 | 308 | Profil und Farbe |
| Rio Panorama Spire | rio | 2fe40b2a-f2dd-40a5-9aa8-c05c64206514 | 1 → 2 | 2480 | 712 | 290 | Profil und Farbe |
| Rio Passista | rio | 9e63f578-ab27-43dc-ac33-44d84006d881 | 1 → 2 | 2172 | 487 | 198 | Profil und Farbe |
| Rio Quaresmeira | rio | baf2fc58-d7ee-493b-98f3-1a1c17df403a | 1 → 2 | 3256 | 817 | 330 | Profil und Farbe |
| Rio Sail Tower | rio | 91afcbaa-c18e-4895-bc9f-4f8b504026a1 | 1 → 2 | 980 | 278 | 112 | Profil und Farbe |
| Rio Side Street Block | rio | 4cb1d820-6edf-4c3e-b626-385090652ac0 | 1 → 2 | 976 | 284 | 116 | Profil und Farbe |
| Rio Stadium Hedge Planter | rio | 852edeef-cb67-449b-9bb2-3a36de28b648 | 1 → 2 | 720 | 160 | 60 | Profil und Farbe |
| Rio Stadium Ticket Gate | rio | 9ba5a161-830d-41d4-9037-b9388746a88e | 1 → 2 | 636 | 186 | 76 | Profil und Farbe |
| Rio Twin Link | rio | bb9fa273-d4df-4c32-ba2a-a235b2d9c352 | 1 → 2 | 1044 | 304 | 124 | Profil und Farbe |
| Rio Varanda Bay | rio | dce61b8a-0f7e-4f59-b394-55ba5101d4f2 | 1 → 2 | 428 | 110 | 44 | Profil und Farbe |
| Samba Lantern Strand | rio | 320868f0-264a-4131-b4bb-7d857cbc4d48 | 1 → 2 | 1480 | 422 | 172 | Profil und Farbe |
| Samba Parade Bleachers | rio | 4fe0bf01-1e54-4c06-a9e9-32020cafc1ec | 1 → 2 | 1644 | 472 | 192 | Profil und Farbe |
| Sol Parade Float | rio | 50d551ec-31bf-4be0-8044-5ca52059db4d | 1 → 2 | 2164 | 614 | 250 | Profil und Farbe |
| Sugarloaf Gondola | rio | cd5d347d-5168-4e72-8703-1184fa4c3e37 | 1 → 2 | 860 | 256 | 104 | Profil und Farbe |
| Tijuca Abutment | rio | da8478dc-ab6b-49d5-8451-a7cf9e5e2fc4 | 1 → 2 | 296 | 112 | 36 | Profil und Farbe |
| Tijuca Bridge Deck | rio | 1905afdf-6a4d-48fc-b20a-500f96a4f337 | 1 → 2 | 408 | 116 | 46 | Profil und Farbe |
| Tijuca Liana Tree | rio | 5cd8e3ab-6c65-47f4-9e16-eddd1ca9f4e9 | 1 → 2 | 2560 | 776 | 300 | Profil und Farbe |
| Tijuca Moss Rocks | rio | e95deb9b-6b2c-473a-85eb-7c0ad7371981 | 1 → 2 | 480 | 240 | 112 | Profil und Farbe |
| Urca Cable Station | rio | 85332ef0-5d0b-4509-ab60-50f7dcbe112f | 1 → 2 | 476 | 136 | 54 | Profil und Farbe |
| Arcade Bonus Star | specials | b6025ce6-49b3-4132-ba99-007dd81d0d7c | 1 → 2 | 268 | 108 | 108 | Profil und Farbe |
| Arcade Bounce Ball | specials | 0fa1fb76-10a2-4114-b486-92db0380fb68 | 1 → 2 | 672 | 287 | 115 | Profil und Farbe |
| Arcade Comet Pickup | specials | 58f4e48b-c6a4-486d-943b-7b312086e8fc | 1 → 2 | 824 | 358 | 146 | Profil und Farbe |
| Arcade Mystery Cube | specials | 7e4917b8-8c67-40ca-8149-8859308fe799 | 1 → 2 | 1012 | 294 | 120 | Profil und Farbe |
| Arcade Paint Splash | specials | e1a955ab-77f5-451f-a1a0-260e3dad5277 | 1 → 2 | 580 | 300 | 162 | Profil und Farbe |
| Arcade Time Bubble | specials | 9cb4cf8c-7cb5-4222-a175-99bb6fe3f95d | 1 → 2 | 920 | 342 | 136 | Profil und Farbe |
| Circuit Boost Pad | specials | b995ef53-6a8b-4b4c-8f23-29a0ebbf87ef | 1 → 2 | 96 | 50 | 32 | Farb- und Lichtdetails |
| Circuit Finish Gantry | specials | 62ec27ef-3521-421a-9419-c429d9e2efb6 | 1 → 2 | 1312 | 518 | 210 | Profil und Farbe |
| Circuit Marshal | specials | ea72f61e-eb8b-4954-b34d-415c39012940 | 1 → 2 | 664 | 172 | 70 | Profil und Farbe |
| Circuit Pickup Crystal | specials | b5b01ada-7dae-42c2-b1a1-91af7d93658b | 1 → 2 | 224 | 99 | 40 | Profil und Farbe |
| Circuit Pickup Halo | specials | f7b5202f-4779-4c19-88ea-b6af61ff0d66 | 1 → 2 | 432 | 198 | 79 | Profil und Farbe |
| Circuit Sector Portal | specials | 57f4fc55-0416-493d-bf62-4d6d4cab5462 | 1 → 2 | 492 | 144 | 58 | Profil und Farbe |
| Circuit Slow Pad | specials | 7b58687d-6c81-4d3a-bbb1-14460202c8f8 | 1 → 2 | 96 | 50 | 32 | Farb- und Lichtdetails |
| Circuit Tunnel Section | specials | 1e54f350-6756-4834-a593-a9703815aa58 | 1 → 2 | 380 | 84 | 34 | Profil und Farbe |
| Express Lane Gate | specials | f39ceb6a-6197-41b7-bdf1-e56a0f1c347a | 1 → 2 | 328 | 98 | 40 | Profil und Farbe |
| Express Mint Divider | specials | c2bc2102-aa78-4d99-a92c-b21c122af658 | 1 → 2 | 276 | 62 | 24 | Profil und Farbe |
| Express Rail Coach | specials | ca12a2be-9935-4f98-9982-400fe8b83639 | 1 → 2 | 1672 | 478 | 194 | Profil und Farbe |
| Fork Direction Arrow | specials | 244ad2ff-31e8-46f8-8b3b-d73ef14786d4 | 1 → 2 | 32 | 16 | 14 | Farb- und Lichtdetails |
| Grandstand Fan | specials | f47173b6-3c3c-438d-beb6-4e903d808f7f | 1 → 2 | 664 | 172 | 70 | Profil und Farbe |
| Home Straight Bleachers | specials | 0c313a79-0995-4515-b737-0d16f89a8f0c | 1 → 2 | 1520 | 622 | 252 | Profil und Farbe |
| Podium Runner Up | specials | d7bbbce3-c404-4156-893f-41e1c1fa8954 | 1 → 2 | 424 | 108 | 44 | Profil und Farbe |
| Podium Third Place | specials | 7a3ee7a1-9159-4468-8926-ecca878b3dd1 | 1 → 2 | 412 | 100 | 40 | Profil und Farbe |
| Podium Winner | specials | f555e777-5f5b-4602-80ed-365630d7fb63 | 1 → 2 | 400 | 94 | 38 | Profil und Farbe |
| Race Barricade | specials | db03b3c8-0578-410d-aa1e-28c6ab1d037a | 1 → 2 | 1168 | 340 | 138 | Profil und Farbe |
| Riviera Balloon | specials | 887ea0b5-804c-4c9a-826b-c32cbe7c48ad | 1 → 2 | 1080 | 406 | 164 | Profil und Farbe |
| Shortcut Edge Beacon | specials | e64bd164-3aa8-4d8a-949b-3e152f511c59 | 1 → 2 | 276 | 62 | 28 | Profil und Farbe |
| Trackside Camera | specials | cadcce7e-5f07-48fd-a2dd-4e61bac965b1 | 1 → 2 | 576 | 172 | 70 | Profil und Farbe |
| Pit Box Sign | workshop | b15f0ac9-fc19-4a6d-a013-7c67860e4f73 | 1 → 2 | 628 | 182 | 74 | Profil und Farbe |
| Pit Drawer Chest | workshop | 92de34ad-1148-4ed0-aee5-49710ddb1531 | 1 → 2 | 748 | 212 | 86 | Profil und Farbe |
| Pit Epoxy Floor Section | workshop | 64f913ee-0e89-4a78-9474-e865526aa148 | 1 → 2 | 516 | 278 | 112 | Farb- und Lichtdetails |
| Pit Inspection Light | workshop | 995645d8-e86b-45a3-ba45-3b819d42c222 | 1 → 2 | 260 | 54 | 22 | Profil und Farbe |
| Pit Light Truss | workshop | 67a2b5c7-a8a2-48cb-bcf8-fde6252503ed | 1 → 2 | 460 | 144 | 58 | Profil und Farbe |
| Pit Overhead LED Batten | workshop | 8b99541f-5fc1-4ad1-8307-e14bc32d6f15 | 1 → 2 | 336 | 60 | 24 | Profil und Farbe |
| Pit Roller Door | workshop | bd63b687-7621-43e4-a669-ff928ec934a0 | 1 → 2 | 748 | 274 | 110 | Profil und Farbe |
| Pit Service Bay | workshop | 461a1f02-418a-47fc-9d0b-f033b6ae8dd4 | 1 → 2 | 612 | 174 | 70 | Profil und Farbe |
| Pit Sidewall Bay | workshop | 7a2ca98b-12bf-483c-83ae-6c359c7e3972 | 1 → 2 | 324 | 70 | 28 | Profil und Farbe |
| Pit Single Slick | workshop | 4de6e8e7-ffec-432e-9aa3-a6083a3c1d85 | 1 → 2 | 980 | 356 | 144 | Profil und Farbe |
| Pit Slick Stack | workshop | 2e9c2d8d-45b4-4180-a382-dfb7d2524fc2 | 1 → 2 | 1824 | 880 | 359 | Profil und Farbe |
| Pit Strip Light Post | workshop | cf55c685-50ca-48f8-a2b1-dd7dd7f9bf73 | 1 → 2 | 368 | 94 | 38 | Profil und Farbe |
| Pit Tool Board | workshop | a90209ec-3776-4b26-ae16-a37c25184cf5 | 1 → 2 | 2080 | 596 | 242 | Profil und Farbe |
| Pit Window Bank | workshop | ccabb8f1-d482-49eb-8006-aec045147474 | 1 → 2 | 520 | 150 | 60 | Profil und Farbe |
