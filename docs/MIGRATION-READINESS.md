# Migration readiness

Snapshot for Forma 0.5.0. Generated with `racing_import {apply:true}` and `racing_readiness {report:"md"}` on a
temporary copy of the library (714 table rows in the Racing-*.md notes → 677 mapping candidates). The production
library has **no** mappings yet: the import was not applied there, and no asset was approved. Regenerate after the
review with `npm run studio -- racing_readiness '{"report":"md"}'`.

Production view (`production: true`): 0 of 22 tracks ready, 227 errors (mapped revisions that are not approved).
All tracks have 100 % target coverage; what blocks them is review: every mapping is still `imported`, most have no
classification (static/animated/interactive/collision), and 112 candidates are low confidence (95 of them because
the note gives no track).

Generated 2026-12-15.

Coverage: share of active mappings with an existing target. Ready: no errors, every mapping approved or further, no low-confidence match.

| Track | Mappings | Coverage | Pending review | Low confidence | Verified | Errors | Warnings | Ready | Problems |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| (no track) | 95 | 100 % | 95 | 95 | 0 | 0 | 190 | no | low-confidence 95, unclassified 95 |
| Alpine | 19 | 100 % | 19 | 0 | 0 | 0 | 18 | no | unclassified 18 |
| Atlantis | 25 | 100 % | 25 | 1 | 0 | 0 | 25 | no | unclassified 24, low-confidence 1 |
| Circuit | 11 | 100 % | 11 | 0 | 0 | 0 | 11 | no | unclassified 11 |
| Coast | 25 | 100 % | 25 | 0 | 0 | 0 | 24 | no | unclassified 24 |
| Dubai | 18 | 100 % | 18 | 0 | 0 | 0 | 17 | no | unclassified 17 |
| Factory | 28 | 100 % | 28 | 0 | 0 | 0 | 27 | no | unclassified 27 |
| Hawaii | 7 | 100 % | 7 | 0 | 0 | 0 | 6 | no | unclassified 6 |
| Jungle | 24 | 100 % | 24 | 0 | 0 | 0 | 23 | no | unclassified 23 |
| Lava | 11 | 100 % | 11 | 5 | 0 | 0 | 15 | no | low-confidence 5, unclassified 10 |
| Leipzig | 105 | 100 % | 105 | 2 | 0 | 0 | 106 | no | unclassified 104, low-confidence 2 |
| Medieval | 28 | 100 % | 28 | 0 | 0 | 0 | 27 | no | unclassified 27 |
| Mesa | 25 | 100 % | 25 | 0 | 0 | 0 | 24 | no | unclassified 24 |
| Monte Sole | 23 | 100 % | 23 | 0 | 0 | 0 | 22 | no | unclassified 22 |
| Moon | 14 | 100 % | 14 | 0 | 0 | 0 | 13 | no | unclassified 13 |
| Pirate | 26 | 100 % | 26 | 8 | 0 | 0 | 33 | no | unclassified 25, low-confidence 8 |
| Port | 14 | 100 % | 14 | 0 | 0 | 0 | 13 | no | unclassified 13 |
| Rio | 61 | 100 % | 61 | 0 | 0 | 0 | 60 | no | unclassified 60 |
| Safari | 28 | 100 % | 28 | 0 | 0 | 0 | 27 | no | unclassified 27 |
| Sakura | 20 | 100 % | 20 | 0 | 0 | 0 | 19 | no | unclassified 19 |
| Santorini | 36 | 100 % | 36 | 1 | 0 | 0 | 36 | no | unclassified 35, low-confidence 1 |
| Vegas | 34 | 100 % | 34 | 0 | 0 | 0 | 33 | no | unclassified 33 |
