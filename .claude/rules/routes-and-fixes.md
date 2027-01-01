---
paths:
  - "src/lib/routeParser.ts"
  - "src/lib/routeResolver.ts"
  - "src/lib/routeBuilder.ts"
  - "src/lib/routeGeojson.ts"
  - "src/lib/routeTypes.ts"
  - "src/lib/routeFilter.ts"
  - "src/lib/displayedRoutes.ts"
  - "src/lib/fixLookup.ts"
  - "src/lib/fixesTypes.ts"
  - "src/components/Route*.tsx"
  - "src/components/Fixes*.tsx"
---

# Routes and standalone fixes

Route: `parseRoute` (tokens, no requests), then `buildRoute` (looks up fixes, airways, SID and STAR, and makes segments), then `buildRouteGeometry` and `buildRouteOverlay`.

## The route list (`App.tsx`)

- `putRoute` gives a route a new id on every build, also the first build of a saved route. State that is stored by route id has to be copied there, like `routeCruise` and the side view.
- `DisplayedRoute` objects are compared by identity. Replacing one with a copy while it loads makes the app treat it as removed, and changing one in place keeps its old overlay.
- The cruise altitude is in `routeCruise`, outside `DisplayedRoute`, because a new object there would mount the row and its layers again.
- A route with problems is added with what can be drawn, and the form keeps its text for a correction. A route with nothing to draw isn't added. A saved one stays in the list, but not on the map.
- The same airports and text give "Already added", unless the shown route has problems. Then the new result replaces it.

## Building

- **Problems don't stop the build**: push `{ token, reason }` to `route.errors` and continue. A failed request also needs an error, otherwise the route can't be retried.
- **SID and STAR share a fix**: in `TRUKN2 ORRCA ORRCA1`, ORRCA is the transition of both. `detectTail` may therefore use the last token that `detectHead` used.
- **`ORRCA.RISTI1` as the only token** is a STAR with its transition, so the head leaves it to the tail.
- **Unpublished transition** (`SSTIK5.EBAYE`): the procedure is drawn without one, with a warning, and the typed name is treated as a fix of the route.
- **Radar-vectors SIDs** (GAPP7, OAK7) have no exit fix. The route line then starts at the departure airport, dashed to the first fix.
- Without a STAR, the line ends at the destination airport.
- **Airway that doesn't connect**: the token is tried as a fix, and then a direct line is drawn with a warning. Near borders, airway data is incomplete (J523 ends at CFSKH).

## Nav data

- One airway response can contain several separate parts. An `outboundCourse` of 0 or null marks the end of a part, and parts connect where they have a fix in common (B453 at KURTT).
- A transition named `'ALL'`, without a name, or with the name of the procedure is the trunk: it applies to every transition.
- Many procedures have no trunk (all KSFO SIDs, SERFR4, BSR3). The connecting fix is then the one that all runway sequences share (`sharedRunwayFix`).
- Radials in fix-radial-distance tokens (`OAK270030`) count as true. Real ones are magnetic, but nav data doesn't give the variation of a navaid. The error is small and accepted.

## Drawing

- Direct segments are great circles with many vertices, because Mapbox draws a line between two points as a rhumb line. Longitudes continue past 180°, so that lines cross that meridian the short way.
- A route's SID and STAR only show the trunk, the runways and the chosen transition. When the same procedure is checked in the sidebar, the full version is drawn instead.
- Routes can share sequences. `uniqueOverlays` keeps one per id, from the newest build, because Mapbox rejects a second source with the same id.
- The distance in the row covers only the route's own segments. The length of a SID or STAR depends on the runway.

## Standalone fixes

- `lookUpFix` tries latitude/longitude, then fix-radial-distance, then a fix name. A name shows every place with that name.
- The anchor of a fix-radial-distance is the center of the map at that moment. It isn't saved.
- A fix that a displayed route or procedure already labels at the same place isn't drawn again (`standaloneFixFeatures` in `App.tsx`).
