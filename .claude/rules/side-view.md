---
paths:
  - "src/lib/sideView.ts"
  - "src/lib/sideViewLabels.ts"
  - "src/lib/useSideView.ts"
  - "src/lib/routePath.ts"
  - "src/components/SideView*.tsx"
  - "src/components/MapMarker.tsx"
  - "src/components/RunwaySelect.tsx"
---

# Side view

A vertical cut through the checked sectors, docked below the map: distance across (NM), altitude up. It is a straight cut at a point, or it follows a route. Calculations are in `sideView.ts` and `routePath.ts`, state and keys in `useSideView.ts`, drawing in `SideViewPanel.tsx` (SVG, because Mapbox can't cut through extrusions). Session-only, not in share links or embedded maps. The README describes the controls.

## Both kinds

- One side view is open at a time: `target` is a point or a route.
- It always contains the checked sectors of both facilities at all altitudes, also in the labelled views and in 3D.
- **Altitudes have to match the hover popup**: both use `aboveTracon` and `mergeAltitudeBands`. `createSideViewSectors` therefore also returns the unchecked TRACON sectors. There is no test for this, so compare with `buildPopupRows` after a change. One difference is known: two outlines of Toga overlap by 0.003 NM, and only the popup lists both.
- Limits are drawn as published. The white space between sectors that meet at the 10 step (230 and 240) is intended.
- 13 TRACON polygons have the same lowest and highest altitude (Diablo 050 to 050 in SFOW). They are drawn as a line.
- Use `rhumbPoint` and `rhumbBearing` for positions on the cut. `destinationPoint` follows a great circle, and misses the line on the map.

## Layout, keys and clicks

- **Height**: the map has a minimum height while the side view is open (`App.tsx`), and the panel shrinks. Don't use a resize listener for this: Mapbox measures the map on the window's `resize` event before such a listener could change the panel.
- **Keys** are handled in the capture phase, because arrow keys also pan the map. They are ignored while a dialog or select is open and in text fields.
- **Clicks on the map** move the point, except on a marker and when the click closes a menu. Menus close on the press, before the click, so `handlePress` in `App.tsx` checks for an open one first.
- The app recenters the map when a move brings the point near its edge. That happens in event handlers and animation frames, never in an effect.

## Along a route

- The path is one line, unfolded: the horizontal axis is the distance flown, in the order SID runway, trunk, transition, route, STAR transition, trunk, runway. Gaps are dashed, because the way isn't published.
- Altitudes come from `buildOverlayAltitudes` for this route alone. On the 3D map, routes that share a SID or STAR get the cruise altitude of the last one.
- Names come from `LineVertex.name`. The `fixVertices` of a route line only have the first pass, and a route can pass a fix twice (`SAC LIN SAC`).
- A route has no runway of its own, so the panel has a selector. The choice is stored by route id.
- The sectors along the whole path are calculated once. Moving only shifts the picture.
- `replaceRoute` keeps the side view open when a route is built again. It closes when the new result has nothing to draw.
- Check changes to the path and to dragging with GAPP7 and OAK7 (vectors from the airport), SALAD6 and NUEVO9 (gaps), and LOUPE1 and RICHY7 (the path turns back).
