---
paths:
  - "src/lib/altitude.ts"
  - "src/lib/altitudeProfile.ts"
  - "src/lib/elevatedFeatures.ts"
  - "src/lib/sectorVolumes.ts"
  - "src/components/AviationOverlayLayers3D.tsx"
  - "src/components/CruiseAltitudeInput.tsx"
---

# Procedures and routes in 3D

`AviationOverlayLayers3D` gets the same `Overlay[]` as the 2D component, plus an `OverlayAltitudes` per overlay (`buildOverlayAltitudes`). Most of the reasons are in the comments of `altitudeProfile.ts`.

## Altitudes

- Altitudes are separate from the overlays, because they depend on the cruise altitude. A new cruise altitude then only changes source data, and 2D needs none of it.
- **SIDs and STARs** stay within their published altitudes: a climb of 500 ft per NM, a descent of 300 ft per NM, and steeper only where a published altitude requires it. **Approaches** use "at or above" and "at or below" as exact altitudes, because those are normally flown.
- Published lowest altitudes above the filed cruise altitude are lowered to it. Without a route nothing is filed, so for a procedure that is only checked in the sidebar they count in full.
- On a route that is too short for its cruise altitude, the SID and STAR level off where they can meet (`levelOff`, `joinRoute`).
- Sequences of a procedure get the same altitude where they meet. Positions are compared, not names, because a SID can end at the tip of an arrow.
- The cruise altitude is `settings.route.cruiseAltitude`, or the route's own in `routeCruise` (`App.tsx`). A sequence that several routes use gets the one of the route built last.
- The map is flat at sea level, also at KRNO (4,415 ft). Altitudes below sea level are drawn at 0 ft.

Procedures to check a change with: `TRUKN2 ORRCA ORRCA1` KSFO to KRNO (too short for cruise), `ZEFFR9 MRLET OAKES3` KRNO to KOAK (the climb continues on the STAR), `CIITY3 DEDHD` KSFO to KSMF (the descent starts on the SID), HOOVR8 at KLAS (altitudes of one transition), RICHY7 at KTVL (passes a fix twice), NUEVO9 at KOAK (starts after vectors), BDEGA4 at KSFO (ends in vectors).

## Drawing

- Altitudes are looked up by `Overlay` object. A cloned overlay gets no lines or fixes in 3D, without an error.
- **Every raised line, arrow and post is drawn twice** (`DRAW_PASSES`): below the sectors, which then color it, and above them (ids with `-front`). A new raised layer needs both. Lines and arrows leave out their parts inside the sectors in the second pass (`OUTSIDE`, set per layer). Posts don't.
- A line behind or below a sector still looks as if it could be inside. This is a limit of the method.
- A source of raised lines needs `lineMetrics: true` (for `line-progress`) and `tolerance: 0` (otherwise Mapbox drops short lines when zoomed out).
- `line-z-offset` can only read feature properties with `line-elevation-reference: 'sea'`.
- `line-cross-slope` is experimental in Mapbox. Check the upright lines after an upgrade of `mapbox-gl`.
- Circle layers can't be raised, so fix dots are icons in the label layer.
- Mapbox doesn't draw raised lines on the globe. `FlatMapProjection` sets Mercator while 3D is on.
