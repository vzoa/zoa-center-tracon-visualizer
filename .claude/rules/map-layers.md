---
paths:
  - "src/lib/overlay.ts"
  - "src/components/AviationOverlayLayers*.tsx"
  - "src/components/GeojsonPoly*.tsx"
  - "src/components/BaseMap*.tsx"
  - "src/components/MapStyle*.tsx"
  - "src/components/MapReset.tsx"
  - "src/components/AltitudeViewLabels.tsx"
  - "src/components/SideViewLine.tsx"
  - "src/components/SourceData.tsx"
  - "src/components/ToggledLayer.tsx"
  - "src/components/ZOrderAnchor.tsx"
---

# Map layers, styles and camera

## Layer order

Anchors from bottom to top. Layers that belong below an anchor pass its id as `beforeId`.

| Anchor | Mounted by | Layers directly below it |
|---|---|---|
| `base-map-zorder-anchor` | `BaseMaps` | base maps |
| `shadow-3d-`, `route-3d-`, `aviation-3d-zorder-anchor` | `AviationZOrderAnchors3D`, 3D only | shadows and posts, route lines, procedure lines |
| `polygon-zorder-anchor` | `App.tsx` | sector polygons |
| `route-zorder-anchor` | `AviationOverlayLayers`, 2D only | route lines |
| `aviation-zorder-anchor` | `AviationOverlayLayers`, 2D only | procedure lines |
| `post-3d-front-`, `route-3d-front-`, `aviation-3d-front-zorder-anchor` | `AviationOverlayLayers3D`, 3D only | the second pass of the 3D lines |

- Mapbox doesn't add a layer when its `beforeId` doesn't exist. It only fires an error. So use an anchor only in the mode that mounts it.
- Fix dots and labels have no `beforeId` and stay on top.

## Overlays

- There is one `Overlay` per sequence, cached by the `Sequence` object, and one per `DisplayedRoute`. Keep these objects: with new ones, Mapbox removes and adds every source and layer, and 3D finds no altitudes.
- Fixes of procedures, routes and standalone fixes have three separate sources (`procedure-`, `route-` and `fixes-fix-source`). A fix is labelled by the first of these that has it.

## Layer ids

`BaseMapColorSync` recolors these for light and dark maps:

- ids that end in `-text-layer` (text) or `-fix-points` (circles)
- ids that start with `sid-`, `star-`, `app-` or `route-`, followed by `line-casing` or `arrow-casing`
- the base map lines, by their name in `BASE_MAPS`

`altitude-view-labels` doesn't end in `-text-layer` on purpose: its colors come from the sectors.

Polygon layer ids end in `_fill` and `_line` (2D) or `_fill-extrusion` (3D).

## Map styles

- `MapStyleSwitch` unmounts all sources and layers, sets the style, and mounts them again on `style.load`. It uses `diff: false`, so that `style.load` fires for every switch.
- Dark mode is the style label `'World Dark'`, compared in three places in `App.tsx`. A new or renamed dark style needs all three.
- solid-map-gl adds the layer type as a prefix to layout keys, so `layout: { visibility }` doesn't work in a layer's `style`.

## Camera and north reference

- `moveCamera` calls `map.flyTo` directly. Don't set `viewport` to move the camera: solid-map-gl ignores a new `viewport` while the map moves, and with reduced motion it applies its own updates until the call stack overflows.
- Mag N only turns the camera to `MAGNETIC_VARIATION_DEG`. All geometry stays in true coordinates.
- One rotation is exact only near the center of the view. STARS and ERAM use a stereographic projection and the map uses Mercator, so a few degrees of difference remain far east and west. This is accepted.
- 3D adds `PITCH_3D` and `BEARING_3D_OFFSET` to the north bearing (`cameraAngles`). 3D isn't saved, so a saved viewport with a pitch gets the 2D angles on load.
