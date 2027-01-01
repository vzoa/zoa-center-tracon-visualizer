---
paths:
  - "src/lib/altitudeView.ts"
  - "src/lib/sectorShapes.ts"
  - "src/lib/sectorPolygons.ts"
  - "src/components/AltitudeViewLabels.tsx"
---

# Labelled views (Center: All, Low, High. TRACON: All, Altitudes)

Flat maps of the checked sectors with the owner, top and bottom of each area, for sharing. The state is `altitudeView: 'all' | 'low' | 'high' | 'tracon'` in `App.tsx`, session-only and not in share links.

## What is on the map

- **Center** goes by altitude (`isBandInView`). Low: the band starts below FL180. High: it ends at UNL, or starts at FL180 or above. Center bands start at SFC, 090, 200 or higher, so any limit above 090 and up to 200 gives the same maps. A band is the continuous altitude range of one owner at one place, with the polygons of a combination merged.
- The `stratum` of each sector in `config.ts` (the facility's designation) isn't used. Keep it, because the rule can change again.
- **Center polygons are never cut.** A polygon stays on a map when only a part of it has a band that belongs there. A polygon that is only on the other map isn't drawn, but it counts for the labels.
- **TRACON** shows every checked sector in the selected config of its own area.
- `createCenterMap` gives the polygon layers and the labels the same map. A sector is one layer, so when only some of its polygons are on the map, the layer gets `hiddenPolygonFilter`. Until the shapes have loaded, `bandInViewFilter` applies the altitude rule without combinations.

Expected results, to check a change against:

| Sectors | Result |
|---|---|
| 41+31 combined (090 to UNL) | on both maps |
| 44+29 combined (SFC to 290) | only on Low. 29's 240 to 290 shelf leaves High, its 200 to 290 polygon stays |
| 45's shelf and 43 combined (240 to UNL) | only on High |
| 45+44 combined, 46 apart | 45's 240 to 290 shelf stays on High |
| 10+11 combined | 11's 200 to 270 polygon stays on High, labelled 270 / SFC above 10 |
| 10+14 combined | UNL / SFC on both maps |
| 40+41 combined | 230 / SFC where 40 is below 41 |

## Labels

- Labels always show the full limits of the owner's band: `UNL` for 999, `SFC` for 0, otherwise three digits.
- Snap outlines and every clipping result to `SNAP_GRID_DEG`. Without it, `polygon-clipping` throws on a few percent of the sector sets. When it still throws, the map gets one label per polygon.
- `CENTER_LABEL_OPTIONS` and `TRACON_LABEL_OPTIONS` are different, because TRACON shelves are about ten times smaller. The precision has to stay well below the minimum radius.

## Loading and switching

- The sector shapes load once per facility and are kept. The labelled views, the side view and 3D overlays all use them, so any of these can start the load.
- TRACON shapes include the `configs` in which they are drawn, so a config change relabels without a new request.
- Picking a labelled view in 3D switches to 2D, and picking 3D resets to All. Switching sidebar tabs resets to All and closes the combine panel, because each tab has its own controls.
