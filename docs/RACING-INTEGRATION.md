# Racing Game einbinden

Diese Anleitung beschreibt die Schritte, mit denen das Racing Game (`../racing`, Apex Rush) später Forma-Props lädt. In Forma 0.5.0 wurde am Spiel **nichts** verändert: Das Spiel wurde nur gelesen, um Mapping-Kandidaten zu prüfen. Jeder Schritt am Spiel braucht einen eigenen Auftrag.

Voraussetzungen, die schon passen: Das Spiel nutzt `three` 0.187 (wie Forma) als ES-Modul (`import * as T from 'three'`) und baut mit Vite. Der Ordner `public/` existiert.

## Überblick

```
Racing-*.md ──racing_import──▶ Mapping-Registry ──Review im Studio──▶ approved
                                         │
                       runtime_track_pack {production:true}
                                         ▼
                 racing/public/forma/  (forma.json, track-*.json, GLBs, forma-runtime.js)
                                         ▼
           Spiel: createForma → preloadTrack → spawn(key) → update(camera) → clear/release
```

## 1. Mappings in Forma anlegen (ohne Spieländerung)

1. Kandidaten importieren. Erst prüfen, dann übernehmen:

   ```powershell
   npm run --silent studio -- racing_import '{}'
   ```

   ```powershell
   npm run --silent studio -- racing_import '{"apply":true}'
   ```

   Alle Kandidaten bekommen den Status `imported`. Bestehende Mappings überschreibt der Import nie. Stand der Notizen: 714 Tabellenzeilen → 677 Kandidaten (45 high, 520 medium, 112 low confidence, 95 ohne Strecke).
2. Review im Studio: Library → Schaltfläche **Racing migration**. Für jedes Mapping:
   - Ziel und Fundstelle prüfen.
   - Klassen setzen: `static`, `animated`, `interactive`, `collision`.
   - Gegebenenfalls Transformation und Strecke ergänzen.
   - Status auf `reviewed` setzen.

   Low-confidence-Treffer zuerst klären, sie können nie `verified` werden. Per CLI geht dasselbe mit `racing_mapping_save` und `expectedEtag`.
3. Assets freigeben, die ins Spiel sollen: `assets_approve {id, revision}`. Das ist eine bewusste Entscheidung je Revision, Forma gibt nichts automatisch frei. Dann die Mappings auf `approved` setzen und die Revision pinnen (`revision`).
4. Aliase für die Assets der Mappings vorschlagen lassen und nach Prüfung übernehmen. Die Übernahme ändert nur Metadaten, keine Revisionen:

   ```powershell
   npm run --silent studio -- assets_alias_backfill '{"report":"aliases"}'
   ```

   ```powershell
   npm run --silent studio -- assets_alias_backfill '{"apply":true,"planHash":"<aus dem Dry Run>"}'
   ```

5. Bereitschaft prüfen. Eine Strecke ist bereit, wenn sie keine Fehler hat, alle aktiven Mappings mindestens `approved` sind und keines low confidence ist:

   ```powershell
   npm run --silent studio -- racing_readiness '{"production":true,"report":"md"}'
   ```

## 2. Track-Pack in das Spiel exportieren

```powershell
$env:FORMA_OUTPUT = "..\racing\public"; npm run --silent studio -- runtime_track_pack '{"tracks":["Monte Sole"],"dir":"forma","production":true,"prune":true}'
```

- `production: true` pinnt nur freigegebene Revisionen. Fehlt eine Freigabe, bricht der Export ab und listet die Assets.
- Der Export ist inkrementell: Unveränderte GLBs werden übersprungen. `prune` entfernt nur Dateien, die frühere Forma-Exporte in diesen Ordner geschrieben haben.
- Danach prüft `racing_readiness {"production":true,"package":"forma"}` (mit demselben `FORMA_OUTPUT`), ob alle GLBs vorhanden sind.
- Weitere Strecken kommen einfach in `tracks` dazu. Gemeinsame Assets liegen nur einmal im Pack.

## 3. Adapter im Spiel (ein neues Modul)

Eine neue Datei `racing/forma-props.js` kapselt Forma. Die bestehenden Prop-Funktionen rufen sie nur auf, wenn ein Mapping existiert, sonst läuft der alte Code weiter.

```js
import { createForma, FormaError } from "./public/forma/forma-runtime.js" // oder per Vite-Alias
// Variantenschlüssel des Spiels → Streckenname in Forma
const TRACK = { rio: "Rio", coast2: "Coast", alpine: "Alpine", mesa: "Mesa", port: "Port", dubai: "Dubai", sakura: "Sakura",
  lava: "Lava", hawaii: "Hawaii", savanna: "Safari", moon: "Moon", sole: "Monte Sole", santorini: "Santorini", vegas: "Vegas",
  jungle: "Jungle", atlantis: "Atlantis", pirate: "Pirate", factory: "Factory", medieval: "Medieval", leipzig: "Leipzig" }

let forma
export async function loadFormaTrack(scene, variant, onProgress) {
    forma ??= await createForma(scene, "/forma/forma.json", { onError: (e) => console.warn("Forma", e.code, e.message) })
    forma.clear()
    forma.release()
    try {
        await forma.preloadTrack(TRACK[variant], { onProgress })
    } catch (e) {
        if (!(e instanceof FormaError)) throw e
        // UNKNOWN_TRACK: Strecke hat noch kein Pack → alter Code. LOAD_FAILED: betroffene Props fallen auf alten Code zurück.
    }
    return forma
}
export const formaHas = (key) => !!forma && forma.track && forma.has(key) && !forma.failed().some((f) => f.key === key)
export const formaSpawn = (key, position, options) => forma.spawn(key, position, options)
export const formaUpdate = (camera) => forma?.update(camera)
export const formaDispose = () => (forma?.dispose(), (forma = undefined))
```

Einbauorte:

1. **Laden der Strecke**: `await loadFormaTrack(scene, variant, setLoadingBar)` während des bestehenden Ladebildschirms, bevor die Props gebaut werden.
2. **Render-Schleife**: `formaUpdate(camera)` einmal pro Frame vor `renderer.render`.
3. **Prop-Funktionen**: Am Beispiel `breakables.js` nutzen `rio / fruit` und die anderen Themen bisher `model(kind, …)` und ein `InstancedMesh` je Form. Neu:
   - Pro Objekt prüfen, ob `formaHas(key)` gilt.
   - Wenn ja: `formaSpawn(key, [x, y, z], { rotation })` und das Handle beim Objekt speichern.
   - Sonst den bisherigen Pfad nehmen.

   Die Spiellogik bleibt beim Spiel: Kollisionsboxen, Zerbrechen, Animation. Forma liefert nur die Optik.
   - Zerbricht ein Objekt: `forma.remove(handle)`.
   - Bewegt es sich: `forma.move(handle, position, { rotation })`.
   - Die Klassen eines Mappings stehen in `forma.props()`, falls der Code danach unterscheiden will.
4. **Streckenwechsel / Menü**: `loadFormaTrack` mit der neuen Variante. `formaDispose()` beim Verlassen des Rennens.
5. **Offline-Build**: `standalone.js` bettet Bilder, Schriften und Audio als `data:`-URLs in `Apex-Rush.html` ein. GLBs aus `/forma/` sind dort noch nicht erfasst und würden per `fetch` geladen. Für den Offline-Build braucht es eine Erweiterung, entweder:
   - GLBs als `data:`-URL einbetten und über die Option `load(url)` von `createForma` liefern, oder
   - Forma im Offline-Build abschalten.

Der Spawn-Aufruf blockiert nicht. Wurde die Strecke vorgeladen, erscheinen die Props im ersten Frame.

## 4. Status nachziehen

| Schritt im Spiel | Status in der Registry |
| --- | --- |
| Adapter nutzt das Mapping, alter Code noch vorhanden | `integrated` |
| Im Spiel geprüft (Optik, Maßstab, Bodenkontakt, Kollision, Performance), Revision gepinnt | `verified` |
| Alte Geometrie des Props in einem eigenen Auftrag entfernt | `legacy-removed` |

Alte Geometrie erst entfernen, wenn das Mapping `verified` ist. `legacy-removed` schließt das Mapping aus künftigen Packs aus. Das Asset selbst bleibt in der Bibliothek.

## 5. Prüfen

- Im Spiel: `npm test` (insbesondere `performance.test.js` und die Streckentests) und eine Fahrt auf jeder umgestellten Strecke.
- In Forma:
  - `racing_readiness {"production":true,"package":"forma"}` meldet keine Fehler.
  - Das Studio-Dashboard zeigt den Status je Strecke.
- Messwerte vergleichen: `forma.stats()` (Draw Calls, Instanzen, geladene Dateien) gegen die bisherigen InstancedMeshes der ersetzten Props.

Ein lauffähiges Beispiel für genau diesen Ablauf ist `demo/racing/` (siehe [RUNTIME.md](RUNTIME.md#racing-integrationsdemo)).
