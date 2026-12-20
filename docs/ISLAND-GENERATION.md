# Begehbare Inseln mit world_island

Der Befehl erzeugt ein editierbares Terrain mit Meer, Küstenmaterial, Relief, Landmarken und Navigationsnetz. Ein Start und ein bis sechs geordnete Ziele liegen auf derselben begehbaren Landfläche. Der Befehl erzeugt keine Bibliotheksmodelle.

## Vorschau

```powershell
npm run studio -- world_island '{"id":"lagoon-run","name":"Lagoon Run","seed":77,"size":160,"biome":"tropical","goals":3,"dryRun":true}'
```

Die Vorschau gibt die Weglängen in Metern (`legs`), die Zahl der begehbaren Zellen (`cells`), die Größe der größten zusammenhängenden Fläche (`largest`) und die Anzahl der Vegetationsinstanzen (`vegetation`) aus. Das Dreiecksfeld im allgemeinen Schnelltest erfasst das Terrain nicht vollständig. Vor dem Sync den tatsächlichen Export mit `world_performance` und `measure: true` prüfen.

Zum Speichern den identischen Aufruf ohne `dryRun` ausführen. Die ID muss neu sein. Danach im Workshop Terrain, Formen, Materialregeln oder Vegetation weiterbearbeiten. Ein reproduzierbarer `world_export` umfasst die Terraindaten und `navmesh.json` für Kern. Nach manuellen Änderungen die Wege erneut prüfen.

| Parameter | Werte |
| --- | --- |
| seed | Ganze Zahl 1 bis 2147483646 |
| size | Kantenlänge von 96 bis 256 Metern in 16-Meter-Schritten, Standard 160 |
| biome | tropical mit Hügeln und Sand, alpine mit Schneegipfeln, volcanic mit Vulkankegel oder desert mit Dünen |
| goals | 1 bis 6, Standard 3 |
| foliage | Bis zu zwölf Einträge mit asset als vollständiger UUID, revision als positiver Zahl und optionalem weight |
| density | 0,1 bis 10 Kandidaten pro 100 Quadratmeter vor Standortfiltern, Standard 3 |

Nur vorhandene, für die Welt geeignete Pflanzen angeben. Ohne `foliage` bleiben die Landschaft und ihre Materialzonen frei von zusätzlichen Objekten. Der Befehl prüft die gepinnten Revisionen vor der Übernahme. Die Vegetationsregel enthält editierbare Löschstempel entlang der ermittelten Routen. Das hält die Fußpunkte von Pflanzen fern. Die Ausdehnung von Baumkronen und Stämmen ist modellabhängig. Das Netz prüft Gelände und Steigungen, dekorative Vegetation erhält keine eigenen Collider.

## Prüfung

`node --import tsx --test tests/island.test.ts` prüft alle vier Varianten, die Bodenpunkte, zusammenhängende Wege, den Vegetationsabstand und den bytegleichen Export aus zwei unabhängigen Durchläufen.
