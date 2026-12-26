# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `pnpm install` - Install dependencies
- `pnpm dev` or `pnpm start` - Start dev server (port 42635)
- `pnpm run build` - Production build to `dist/`
- `pnpm run serve` - Preview production build

No linting, formatting, or test tools are configured. TypeScript strict mode is enforced — run `npx tsc --noEmit` to typecheck. Requires Node 24 (`nvm use 24` before running npm/pnpm/tsc).

## Environment

- `VITE_MAPBOX_KEY` — Mapbox access token (required)
- `NAVDATA_API_URL` in `lib/config.ts` — base URL of the Nav Data service (default: `https://navdata.oakartcc.org`; the v1 contract is the stable one, consumed via the `navdataUrl(kind, airport)` helper)

## Architecture

SolidJS app visualizing Oakland Center (ZOA) and NorCal TRACON airspace on a Mapbox GL map, plus on-demand airport procedures (SIDs/STARs/APPs), full filed-flight-plan routes, and standalone waypoint fixes overlaid on the map. Stack: SolidJS, solid-map-gl, Mapbox GL 3, TailwindCSS 4, Kobalte (headless UI), Corvu (dialogs).

### Four rendering pipelines

The map has four independent feature families, each with its own state tree. Polygons render through their own components; procedures, routes, and standalone fixes all flow through the unified `components/AviationOverlayLayers.tsx` (single z-order anchor `aviation-zorder-anchor`, single set of fix-source mounts). The four families share the same Mapbox instance but don't interact with each other's state.

1. **Static airspace polygons** (Center sectors + TRACON areas). Polygon definitions and colors are in `lib/config.ts`; display state (which sectors are visible, per-sector color, per-area selected config) is persisted to localStorage and optionally overridden by URL state for shareable links. Sectors of either facility can additionally be combined under a parent sector (see "Combined sectors" below). Rendered by `GeojsonPolySources` + `GeojsonPolyLayers`. Supports a **2D/3D toggle** (session-only, not persisted): 2D mode renders flat `fill` + `line` layers (default, top-down); 3D mode renders `fill-extrusion` layers using each polygon feature's `minAlt`/`maxAlt` properties (in 100s of feet) to set extrusion base/height, with altitude scaled by `ALTITUDE_SCALE` in `lib/defaults.ts` and `maxAlt: 999` (unlimited) capped at `MAX_ALT_VALUE` (FL600). Toggling also adjusts viewport pitch/bearing. The altitude info popup (`InfoPopup`) only shows in 2D mode — `altitudeHover` early-returns in 3D since stacked extrusions made the readout confusing.

2. **Airport procedures** (SIDs, STARs, APPs). Fetched live from the Nav Data service when a user adds an airport. Not persisted — session-only. Rendered through `AviationOverlayLayers` as `Overlay` records. See "Procedures pipeline" below.

3. **Routes** (filed IFR flight plans). User types a route string in the Route panel; the system parses → resolves fixes/airways/procedures → builds segments → renders. Not persisted — session-only. Rendered through `AviationOverlayLayers`, with the SID/STAR procedures pushed through as additional overlays. See "Routes pipeline" below.

4. **Standalone fixes** (individual waypoints the user wants to plot). User types a token (fix name, FRD, or lat/lon) in the Fixes panel; the system resolves and emits one or more `FixFeature`s. Not persisted — session-only. Rendered through `AviationOverlayLayers`'s `standaloneFixFeatures` prop. See "Fixes pipeline" below.

### State management

- `createSignal` / `createStore` + `produce` for reactive state.
- `@solid-primitives/storage`'s `makePersisted` for localStorage persistence (sectors, base maps, settings).
- URL state (`lib/urlState.ts`) can override localStorage for sharing; procedures are NOT URL-encoded. The `?s=` param is applied once on load (and saved to localStorage), then removed from the address bar with `history.replaceState`, so reloads keep later edits (except in an embedded map, which saves nothing; see "Embedded maps"). See "Link format" below.
- Store updates use path-based syntax (`setStore('path', (item) => item.id === x, 'field', value)`) and `produce()` for complex mutations.

Polygon display state is hierarchical:

```
AppDisplayState
  centerDisplayStates: CenterAirspaceDisplayState[]   // ZOA Center
  areaDisplayStates: TraconAirspaceDisplayState[]     // TRACON areas
    name, selectedConfig, sectors[]
      name, isDisplayed, color
```

### Link format (`?s=`)

`encodeStateToURL` in `lib/urlState.ts` packs the state into bits (`lib/bitPacking.ts`) and writes them as URL-safe base64; its doc comment lists the layout. Links are 14 characters for a plain set of checked sectors and about 250 with every sector recolored. `decodeStateFromURL` returns the same `CompactSectorState` for packed links and for the older JSON links (their first byte is `{`), so nothing after it knows the difference. Keep the JSON decoder: old links may be embedded on other sites.

- **Order matters**: a packed link stores positions, not names (sectors, TRACON areas, configs, map styles, base maps). Adding, removing or reordering sectors, or reordering the other lists, requires raising `PACKED_VERSION`; older packed links are then ignored instead of showing the wrong sectors. Without that they decode to wrong sectors or are rejected. To keep them working instead, `unpackState` would need the old order.
- **Always complete**: checked sectors and the four top-level configs are always written, also when they are the defaults, so a link sets the recipient's configs too. (JSON links leave default configs out, and the recipient's own stay.)
- **Strict**: a link that is cut off, too long or has an unknown version is ignored as a whole, like malformed JSON, so it can't overwrite the saved state with a half-read one.
- Colors are stored as RGB without alpha (the color picker can't set alpha), and only where they differ from the default.

### Combined sectors (Center and TRACON)

Sectors of one facility can be combined onto one controller: a `SectorCombination { parent, children[] }` (`lib/types.ts`) says the parent works its own airspace plus every child. One level only; each sector belongs to at most one combination; Center and TRACON sectors never mix. Logic lives in `lib/sectorCombinations.ts` (pure helpers: `buildOwnerMap`, `sanitizeCombinations` (takes the facility's sector names: `CENTER_SECTOR_NAMES` / `TRACON_SECTOR_NAMES`), `addCombination`/`addMember`/`removeMember`/`removeCombination`, `mergeAltitudeBands`), UI in `components/SectorCombinePanel.tsx` (non-modal panel over the map's left edge, `displayType` picks the facility; opened from the "Combine sectors" button at the bottom of either sidebar tab, for that tab's facility). The panel closes when the tab changes. TRACON areas are listed in sidebar order (`TRACON_AREA_ORDER` in `lib/config.ts`; `TRACON_POLY_DEFINITIONS` keeps its own order because share links index areas by position).

- **State**: separate `centerCombinations` and `traconCombinations` signals, each persisted under its own localStorage key — NOT inside `AppDisplayState`, so per-sector color/visibility are never mutated and splitting a combination restores them. Sanitized on load (unknown sectors, duplicates, nesting dropped; first claim wins).
- **Preset combinations** (TRACON panel only): buttons that combine a fixed set of sectors. While it is combined, the label and icon change to the split that a click does ("Split common sectors", "Split NCT by area", "Split Area D"). "Combine common sectors" puts the children in `COMMON_TRACON_COMBINATIONS` (`lib/config.ts`) onto whichever sector works their parent (Quake goes to Boulder if Boulder works Sutro). The other sectors stay combined as they were; if a child owned their combination, the next member takes over. It counts as combined whoever the owner is, so also after "Combine all NCT", and a second click then takes the children out. "Combine into X" in an area heading (`TRACON_AREA_PARENTS`, none for RAPCON) and "Combine all NCT" (`NCT_AREAS`, `NCT_PARENT`) use `combineGroup`: they count as combined only when their own parent is the owner, so Area D can be moved from Boulder to Sutro after combining NCT. A second click splits an area into single sectors, and NCT into one combination per area. The parent keeps its members from outside the group. All of them go through `applyTraconCombinations`, which keeps what is on the map: every sector that isn't a member afterwards gets `isDisplayed` set to whether any of its airspace was shown. Unlike **Split**, they therefore change `isDisplayed`.
- **Color/visibility**: a combination uses the parent sector's existing `color` and `isDisplayed`. `App.tsx` derives `centerOwners` / `traconOwners` (sector → parent, parents included); `useLayerManagement` reads each sector's effective color/visibility through them. A TRACON member takes only color and visibility from its parent, never the config: it draws its own area's selected config, so cross-area combinations (Elkhorn under Boulder) work. The sidebar lists lock members' checkbox/color (shows `→ 16` / `→ Boulder`) and mark parents (`+7`); area check-all skips members.
- **Panel edits**: adding a member of another combination moves it; adding another combination's *parent* absorbs that parent and all its members (its combination is dissolved). Creating a combination auto-checks the parent so it shows on the map.
- **Popup** (`lib/popupRows.ts` `buildPopupRows`): hovered polygons of one combination collapse into one row per continuous altitude band, labelled with the parent. It takes `sectorOwners`, one map of both facilities (center sectors are numbered and TRACON sectors named, so they can't clash). Bands merge when they overlap or meet at the 10 step (`ALTITUDE_BAND_STEP`: stacked center sectors meet at 80/90, 190/200, 230/240, 270/280, 290/300; TRACON shelves at e.g. 050/060). Non-contiguous bands stay separate rows. Center polygons are drawn through the TRACON airspace they overlie, so before merging, each center polygon is clipped to start at the highest `maxAlt` of the TRACON polygons under the pointer (`traconCeilingOf`, computed in `altitudeHover` from ALL fill layers, so unchecked TRACON sectors count too). A center sector with nothing left above it gets no row, except when it is displayed: then it is listed last with "in TRACON" instead of altitudes (`isInTracon`), because its color is on the map there. A combination is marked that way only when none of its hovered sectors is left; with `popup.expandCombinedSectors` on, the lost ones are listed as "in TRACON" members under its lowest row. The labelled views still show full limits. The `popup.expandCombinedSectors` setting lists each band's member polygons as indented rows under it.
- **URL**: the owner of each sector, a parent owning itself. Decoded to `cb: { "16": ["10","11",…] }` (Center) and `tb: { "Boulder": ["Cedar",…] }` (TRACON), keyed by sector name; older JSON links contain these keys as they are. A share link replaces the stored combinations of both facilities (a link without `cb`/`tb` clears that facility's, matching how sectors reset to defaults). In a JSON link, a malformed `cb` or `tb` is dropped without discarding the rest of the link.

### Labelled views (Center: All | Low | High, TRACON: All | Altitudes)

Under the "Combine sectors" button, a `SegmentedToggleButton` (`variant="sidebar"`) switches the map between all sectors and a labelled map of the checked sectors, for sharing (replaces hand-made images): on the Center tab the low or high center sectors (three-way), on the TRACON tab the TRACON sectors (two-way, `All | Altitudes`). Logic in `lib/altitudeView.ts` (pure), shapes loaded by `lib/sectorPolygons.ts` (`loadCenterPolygons`, `loadTraconPolygons`), labels drawn by `components/AltitudeViewLabels.tsx`. State: one `altitudeView: 'all' | 'low' | 'high' | 'tracon'` signal in `App.tsx`, session-only (not persisted, not in the share link).

- **Rule (Center)**: per sector, a facility designation — NOT derived from altitudes. Each `CenterSectorDefinition` in `lib/config.ts` has `stratum: 'low' | 'high' | 'both'`; `isSectorInView` reads it. A sector's map is decided by the sector itself, not its combination parent (a high member of a low parent's combination is on the High map, labelled with the parent). Every polygon of a sector shows on its map, shelves included (45's 240–290 shelf is on Low).
- **Rule (TRACON)**: every checked TRACON sector, each in its own area's selected config. Some sectors have no polygons in some configs because another sector works that airspace (Mulford in SFOE/SFO10, Quake in SFOE, Diablo in OAKE), so checking them there draws nothing. `loadTraconPolygons` returns one record per GeoJSON file with the `configs` it is drawn in, and `AltitudeViewLabels` filters on the area's `selectedConfig`, so config changes relabel without refetching.
- **Polygons**: `GeojsonPolyLayers` shows only the checked sectors on the view's map (combined members follow their parent): Low/High hide all TRACON layers and center sectors not on that map; TRACON hides all center layers.
- **Labels**: three lines — owner (parent if combined), top (`UNL` for 999), bottom (`SFC` for 0), zero-padded to three digits. Always the polygon's full limits. `buildAltitudeLabels` overlays the in-view polygons (`polygon-clipping`) into pieces covered by the same set of polygons, so stacked polygons share one label: per owner, bands merge with `mergeAltitudeBands` (40 SFC–080 + 41 090–230 under 41 → `230 / SFC`); different owners stack as separate blocks in one label, highest first (one Point feature per block, vertical `text-offset`). Each piece is labelled at its pole of inaccessibility (`polylabel`, computed in a cos(lat)-scaled projection); pieces thinner than a facility minimum are slivers from neighboring outlines that don't quite line up and are dropped. Text uses the owner's color darkened/lightened to ≥ 4.5:1 contrast against the outline, which is white on light maps and black on World Dark (`labelColors`).
- **Per-facility tuning** (`CENTER_LABEL_OPTIONS`, `TRACON_LABEL_OPTIONS`): sliver cutoff 1 NM / 0.2 NM and polylabel precision 0.005° / 0.0005°. TRACON shelves are ~10× smaller (the thinnest is ~0.4 NM inside; slivers stay under 0.05 NM, cross-area overlaps under 0.2 NM), and the precision must stay well under the cutoff or real pieces get measured too thin. TRACON text also starts smaller and grows at higher zooms (`TRACON_TEXT_SIZE`).
- **Clipping robustness**: polygon-clipping throws on a few percent of checkable sector sets ("Unable to complete output ring", "Unable to find segment") because neighboring outlines share borders that differ only in the last digits. Outlines AND every clipping result are snapped to a 1e-6° grid (`SNAP_GRID_DEG`); snapping only the inputs doesn't help. Pieces whose bounding box misses a polygon skip clipping (≈3× faster for TRACON). If clipping still throws, the whole map falls back to one label per polygon. The loader drops degenerate rings (an earlier TRACON file had a polygon with an empty ring).
- **Label source**: mounted only while a labelled view is on (so it sits above the polygon layers). Each facility's shapes are fetched the first time one of its views is picked; if that fails, it is retried after 2 s, 4 s, … (up to a minute) while the view is on, and on the next pick. `SyncData` sets the source data directly instead of through solid-map-gl's `Source` (which drops quick updates and throws when the data changes during a base map switch); after a style switch it re-applies the current data on the next `idle`.
- **Interactions**: the hover popup is off in labelled views (`altitudeHover` early-returns, like 3D). Picking a labelled view or 3D also hides the popup itself, because `altitudeHover` only runs while the mouse is over the map. Picking a labelled view while in 3D switches to 2D; picking 3D resets to All. Switching sidebar tabs resets to All and closes the combine panel (each tab has its own controls); clicking the tab that is already active does nothing. A `LOW`/`HIGH`/`TRACON` tag shows in the map's top-left corner (shifted right while the combine panel is open).

### Embedded maps (`?embed=low|high|tracon`)

An embed link shows one labelled view and nothing else (no sidebar, top bar, map buttons), for an iframe on another site: `?embed=high&s=…`. Only the LOW/HIGH/TRACON tag and Mapbox's own attribution stay on the map. The **Embed** button (`ShareButton`, next to Share, only while a labelled view is on) copies it. `getURLEmbedView` in `lib/urlState.ts` reads the parameter; an unknown value gives the normal app.

- **No storage**: `App.tsx` passes one `storage` to every `makePersisted` call: `localStorage`, or `NO_STORAGE` for an embed. A new persisted signal must pass it too, otherwise the visitor's saved state leaks into the embed and back, and browsers that block storage in third-party iframes throw. Because nothing is saved, `?s=` stays in the address bar.
- **Map settings**: embed links add the map style (`ms`, by label), checked base maps (`bm`) and north reference (`nr`) to the `s` state (`MapDisplay`). Share links never carry them, and the normal app ignores them.
- **TRACON configs** come only from the link's `tc`: the sidebar components that derive `selectedConfig` from the bay/airport configs aren't mounted.
- **Camera** (`components/FitToPolygons.tsx`, mounted by `AltitudeViewLabels` when `fitWithBearing` is set): frames the labelled polygons, and again on every map resize until the visitor moves the map. "Moved" means the camera differs from the last fit; Mapbox's move events can't tell (wheel zooms carry no `originalEvent`, window resizes do). Never move the camera from inside a Solid effect or a Mapbox `resize` handler: solid-map-gl's viewport effect then flies to the viewport it was just told about, which can loop without end ("Maximum call stack size exceeded"; after a resize only with reduced motion on). `FitToPolygons` defers with `queueMicrotask`.

### Procedures pipeline

Lives in `components/AirportProcedures.tsx` (sidebar UI), `components/AviationOverlayLayers.tsx` (shared map rendering), and `lib/procedureGeojson.ts` + `lib/overlay.ts` (shared geometry logic — `buildProcedureOverlays` produces `Overlay` records consumed by the renderer).

1. **Fetch**: On Add Airport, `Promise.allSettled` fans out four parallel GETs — three procedure endpoints (`/v1/departures|arrivals|approaches/{airport}`) plus `/v1/airports/{airport}` for the airport's magnetic `variation` and `courseType`. A 404 on a procedure kind is non-fatal — the remaining subsections still render. A failed airport call is also non-fatal — procedures render without magnetic correction (status quo behavior).
2. **Runway coords**: Approach responses include `RunwayHelipad`-tagged points; `runwayCoordsFromApproaches` extracts a `{"RW10L": {lat,lon}}` map. `annotateSidRunwayOrigins` attaches the *opposite-end* coord to each SID sequence (aircraft depart from the opposite end — `RW10L` takeoff lifts off at the `RW28R` threshold). `oppositeRunway` flips `L↔R` and `A↔B` (A/B sometimes appears in SID data for parallels published elsewhere as L/R). `lookupRunway` tries all suffix variants.
3. **State**: Per-airport `AirportSection` in the sidebar store; three collapsible subsections (SIDs/STARs/APPs) each holding `ProcedureDisplayState[]` with per-item `isDisplayed` checkboxes. Toggling calls back into `App.tsx` to push/remove from a `displayedProcedures: Procedure[]` signal.
4. **Render**: `App.tsx` builds an `Overlay[]` from `displayedProcedures` (via `buildProcedureOverlays` in `lib/overlay.ts`) and passes it to `AviationOverlayLayers`. For each procedure, `buildProcedureGeometry` walks all sequences applying per-kind rules:
   - SID: skip `HeadingToAltitude`/`CourseToAltitude` (no coords); seed line at `sequence.runwayOrigin` if set; `HeadingToManual`/`CourseToManual`/`FromFixToManual`/`ManualTermination` render as a chevron arrowhead along `point.course` (also applies to STAR/APP).
   - APP: stop iterating at the first `MissedApproachFirstLeg` / `MissedApproach`-tagged point; include that point only if also `RunwayHelipad` (the MAP/runway threshold). Append `(IAF)`/`(IF)`/`(FAF)` label suffixes for matching descriptions.
   - **Dashed vectors**: when a manual-termination arrow is followed by another fix, a dashed line connects the arrow tip to that fix (ATC vectors — path undefined). Lines are emitted as `LineSegment[]` with a `dashed` boolean; the renderer uses filtered Mapbox layers with `line-dasharray` for dashed segments.
   - **Arc smoothing**: any SID leg off a runway whose angle from the runway heading exceeds 60° draws a smooth arc (12 interpolated bearing steps over half the distance, capped at 2.5 NM) before continuing straight. Prevents sharp visual turns on steep departure headings.
   - **Magnetic variation**: navdata returns `point.course` and runway-designator headings (`RW28R` → 280°) in MAGNETIC degrees, but `destinationPoint`/`bearingBetween` operate in TRUE (geographic-north). `buildSequenceGeometry` takes a `magneticCorrection` (resolved from the airport's `variation` when `courseType === "Magnetic"`, else 0) and applies `toTrue()` at every site that feeds a magnetic value into the geometry layer. Magnetic-vs-magnetic comparisons (the arc-threshold check) stay magnetic since a constant offset cancels.
5. **Fix dedup**: Lines render per-sequence with ids including `kind + airport + identifier + transition` so procedures with the same name at different airports (e.g., KSFO + KOAK PIRAT3) don't collide. Fix labels/circles render from ONE global `procedure-fix-source` whose features are deduplicated by fix identifier across ALL displayed procedures (`aggregateFixFeatures`). The richer label wins (longer string → has IAF/IF/FAF annotation or altitude constraints).

### Routes pipeline

Lives in `components/RouteDropdown.tsx` + `components/RoutePanel.tsx` (UI), `components/AviationOverlayLayers.tsx` (shared map rendering — `buildRouteOverlay` in `lib/overlay.ts` produces an `Overlay` for the route line + en-route fix labels), and `lib/routeParser.ts` / `lib/routeResolver.ts` / `lib/routeBuilder.ts` / `lib/routeGeojson.ts` (logic). State signals in `App.tsx`: `displayedRoute: Route | null` (single active route) and `routeProcedures: RouteProcedureEntry[]` (route-pushed SID/STAR with chosen transition).

Single active route at a time. Session-only — not URL-encoded, not localStorage-persisted.

1. **Parse** (`routeParser.parseRoute`). Tokenize on whitespace, classify each token by position + shape: `dct` / `latlon` (with or without slash) / `frd` / `airway` (regex `^[A-Z]{1,2}\d{1,4}$`) / `fix`. Dot-bearing first/last token tagged `sidProc` / `starProc`. Pure function; no I/O.

2. **Resolvers** (`routeResolver.ts`). Each independent, in-memory cached.
   - `parseLatLon`: `4530N12000W`, `5000N/10900W`, `45N120W`, `45N/120W`, plus DMS-second variants. Strips `/` first.
   - `parseFixRadialDistance`: `OAK270030` → fix lookup + `destinationPoint`. Radial treated as TRUE for v1 (real navaid radials are magnetic-relative to the navaid's variation, but the API doesn't expose per-navaid variation; small angular error).
   - `resolveFix`: fetches `/v1/points/{id}`, picks nearest result to anchor for ambiguity. Drops candidates with sentinel-zero coords (see "Coord validity" below).
   - `resolveAirwaySegment`: fetches `/v1/airways/{id}` and **BFS-es** across sub-segments. Some airway responses bundle multiple disjoint paths into a single `points` array — `outboundCourse === 0` marks the end of a sub-segment. The resolver splits on those sentinels, then traverses a graph where points sharing an identifier across sub-segments are treated as the same node (junction). Example: `B453` is `[KURTT…MDO][BOXER…KURTT]` — slicing `KANUA→MDO` finds the path through the shared `KURTT` junction.
   - `resolveSidStar`: fetches departures + arrivals + approaches together (single cached `fetchAirportProcedures`) and applies `applyAirportProcedureAnnotations` so SID `runwayOrigin` and `magneticCorrection` match what the Procedures sidebar produces. Returns the **full** Procedure (every published sequence). Computes a `connectingFix` from the chosen transition's sequences (last fix for SID, first fix for STAR). Detects vector-exit SIDs (last leg is `HeadingToManual` / `CourseToManual` / `FromFixToManual` / `ManualTermination`) and returns the arrow tip as `connectingFix` with `endsWithVector: true`. Returns `connectingFix: null` (procedure still set) for radar-vectors-only SIDs (SFO4, GAPP7, OAK6) where no terminating fix is published.

3. **Build** (`routeBuilder.buildRoute`). Empty-route fast path: blank textarea → single direct from departure airport coord to destination airport coord. Otherwise:
   - Pre-fetch departure + destination airport info (`/v1/airports/{id}`) for coords + magnetic correction. Pre-fetch the procedure triples for both airports.
   - **Head detection** (`detectHead`): dot-bearing first token splits on `.` (SID name + transition). No-dot first token tries `findSidByName`; if found AND `tokens[1]` is a published transition, fuse 2 tokens; otherwise consume only 1 with `transition: null`.
   - **Tail detection** (`detectTail`): symmetric, with STAR convention `<transition>.<STAR>`. Allows the boundary token (`prevIdx >= reservedHead - 1`) to be **co-owned** by head and tail — handles routes like `TRUKN2 ORRCA ORRCA1` where ORRCA is published as a transition under both procedures. Body slice clamps to empty when overlap exists.
   - **Body iteration**: walks classified tokens, maintaining `lastFix` and `nextSegmentDashed`. Airways look at the next body token (or, if at body end, the tail STAR's transition fix) for the slice terminal. When an airway slice fails, falls back to (1) treat-as-fix, then (2) draw a direct from prev → terminal-fix and add a soft warning to `route.errors` (covers data gaps near borders, e.g., J523 ending at CFSKH).
   - **Dep-airport seed**: when `lastFix` is still null after head resolution (no SID, SID failed, or radar-vectors SID), `lastFix` becomes a synthetic departure-airport `RouteFix`. Combined with `nextSegmentDashed = true` for radar-vectors SIDs, the first body segment becomes a dashed dep→first-fix line representing the ATC vector hand-off.
   - **STAR resolution**: if connecting fix exists and differs from `lastFix`, push a connecting direct.
   - **Final-leg-to-airport**: when no STAR is in play, push a final direct from `lastFix` to destination airport coord (so the en-route line lands at the airport rather than dangling at the last filed fix). With STAR present, the STAR's runway-tail handles the landing.
   - **Errors are non-fatal**: each unresolved token pushes `{token, reason}` into `route.errors[]` rather than throwing; partial render still happens.

4. **Render** (`routeGeojson.buildRouteGeometry` + `lib/overlay.ts`'s `buildRouteOverlay`, mounted via `components/AviationOverlayLayers.tsx`).
   - **Direct segments use great-circle interpolation** (slerp on unit vectors) with adaptive density (~50 NM per vertex, capped at 128 steps). Necessary because Mapbox renders LineStrings by projecting each vertex independently, so a 2-point direct on Mercator looks like a rhumb line. Antimeridian crossings keep longitudes continuous past ±180° (Mapbox wraps them visually).
   - **Airway segments** are rendered as straight hops between consecutive fixes — already densely sampled, the great-circle error is negligible.
   - **Direct segments carry a `dashed?: boolean`** flag (true for the first post-vector-exit-SID segment and route-warning fallbacks).
   - **Fix dedup**: `buildRouteGeometry` builds en-route `FixFeature[]` keyed by identifier, excluding `sidExitFix` and `starEntryFix` (those are drawn by the procedure renderer to avoid double-labels at the same coord).
   - Route line/arrow layers and the `route-fix-source` are emitted by the unified `AviationOverlayLayers` (one source per overlay, IDs `route-line-{id}` / `route-line-casing-{id}` / `route-arrow-{id}` etc., plus a single `route-fix-source` aggregated across route overlays). The order of `Overlay[]` passed in `App.tsx` controls the rendering stack: route overlays are placed before procedure overlays so route lines sit below procedure lines.

5. **SID/STAR push-through**. `routeProcedures: RouteProcedureEntry[]` (procedure + chosen transition) is merged with `displayedProcedures` (user-toggled) by an `overlays` memo in `App.tsx` before being passed to `AviationOverlayLayers`. Route entries are sequence-filtered (`filterProcedureForRoute` in `lib/overlay.ts`): include trunk (`!t || t === '' || t === procedureIdentifier || t === 'ALL'`), per-runway (`/^RW\d/`), and the chosen transition; exclude sibling transitions. **`'ALL'` is a critical trunk-marker** — the navdata uses it for runway-common tails (e.g., COMIX2 STAR's post-COMIX path, FQM3's post-FQM path). User-toggled procedures render in full and **win on key collision** (so toggling a procedure already pushed by the route renders the full version).

6. **Coord validity**. `isValidCoord(lat, lon)` (exported from `routeResolver.ts`) treats `lat === 0 && lon === 0`, missing, or non-finite as "no coords". The navdata API uses `0, 0` as a sentinel for "coords unknown" — those points sit on the equator at Greenwich and would otherwise draw stray lines. `procedureGeojson.hasCoords` applies the same rule for SID/STAR rendering. Airway slicing drops sentinel-zero points; if fewer than 2 valid fixes remain, the slice is skipped.

7. **Color / kind**. Route line color: `#3b82f6` (blue). `BaseMapColorSync` regex updated to `/^(sid|star|app|route)-(line-casing|arrow-casing)(-|$)/` to invert casing colors on dark/light style switches; the fix-points circle matcher includes `procedure-fix-points`, `route-fix-points`, and `fixes-fix-points`.

### Fixes pipeline

Lives in `components/FixesDropdown.tsx` + `components/FixesPanel.tsx` (UI), `lib/fixesTypes.ts` (types). Rendering shares `AviationOverlayLayers` via a dedicated `standaloneFixFeatures: FixFeature[]` prop and a third Mapbox source (`fixes-fix-source`, `fixes-fix-text-layer`, `fixes-fix-points`). State signal in `App.tsx`: `displayedFixes: DisplayedFix[]`. Session-only — not URL-encoded, not localStorage-persisted.

1. **Input forms** (handled in `App.tsx`'s `handleFixAdd`). Tried in this order:
   - **Lat/lon** (`latLonTokenToFix` from `routeResolver.ts`): same DMS/no-DMS variants the route parser accepts (`4530N12200W`, `5000N/10900W`, `45N120W`, etc.). Strict regex; never matches plain identifiers.
   - **FRD** `^[A-Z]{3,5}\d{3}\d{3}$` (`parseFixRadialDistance`): the underlying fix lookup uses the **current map viewport center** as the disambiguation anchor (since standalone fixes have no route context). Radial treated as TRUE for v1, same caveat as routes.
   - **Fix name** (`resolveFixAllCandidates`, new helper in `routeResolver.ts`): returns **every** valid candidate from `/v1/points/{id}` rather than picking the nearest. The user explicitly opted into "all matches" — when `PIRAT` exists at multiple airports, every dot renders.

2. **Resolution & dedup**. Each user entry becomes one `DisplayedFix { id, input, kind, candidates }` row in `displayedFixes()`. Duplicate entries (same uppercase input string) are rejected at submit time. The `standaloneFixFeatures` memo in `App.tsx` flat-maps each entry's candidates into one `FixFeature` per candidate with `text: entry.input`.

3. **Cross-source dedup against procedures/routes**. Standalone fixes do NOT go through `aggregateOverlayFixFeatures` (the procedure/route richer-label merger), but the `standaloneFixFeatures` memo in `App.tsx` filters out any candidate whose `identifier` already appears in `overlays()`'s fix features. This avoids drawing two overlapping dots at the same coord when, e.g., the user adds `OAK` standalone while a route is also displaying `OAK` — the route's label wins and the standalone copy is suppressed. Lat/lon and FRD entries use their raw input string as the identifier (e.g., `4530N12200W`, `OAK270030`), which never collides with API fix identifiers and so always renders. Removing an entry removes ALL its (rendered) candidate dots in one operation.

4. **Reuses**: `pointCache` in `routeResolver.ts` is shared with the route resolver, so adding a fix that the route panel already fetched is a free cache hit (and vice versa). `latLonTokenToFix` and `parseFixRadialDistance` are re-used as-is.

5. **Layer IDs match the existing color-sync hooks**: `-text-layer` suffix is auto-inverted by `BaseMapColorSync`, and `fixes-fix-points` is in the explicit circle list (alongside `procedure-fix-points` and `route-fix-points`). No new regex match is needed because standalone fixes don't draw line/casing layers.

### Color / dark-light sync

Procedure line colors are per-kind (`SID emerald #10b981`, `STAR amber #f59e0b`, `APP purple #a855f7`) with a 2px-wider casing layer underneath for contrast against arbitrary polygon fills. `BaseMapColorSync` listens for Mapbox `styledata` and `idle` events and re-paints on every style change:

- Layers ending in `-text-layer` get text color inverted.
- `procedure-fix-points`, `route-fix-points`, and `fixes-fix-points` get circle fill/stroke inverted.
- Layer ids matching `/^(sid|star|app|route)-(line-casing|arrow-casing)(-|$)/` get line color inverted (standalone fixes have no line layers, so they don't need this regex).

A feedback-loop guard (`applying` flag) prevents `setPaintProperty` from re-triggering itself via `styledata`.

The labelled-view label layer (`altitude-view-labels`) deliberately does not end in `-text-layer`: its per-sector text and outline colors come from feature properties and must not be repainted black/white.

### Mapbox integration quirks

- **North reference** (True N | Mag N toggle, `northReference` signal in `App.tsx`, persisted because the viewport — bearing included — is persisted). Mapbox is true-north-up at `bearing: 0`; STARS scopes are magnetic-north-up. Magnetic mode only rotates the camera to `bearing = MAGNETIC_VARIATION_DEG` (`lib/config.ts`, one facility-wide value, east positive — a positive Mapbox bearing puts that true direction at the top). No geometry changes: overlays are always in true coordinates (procedures already convert magnetic courses with `toTrue`). The 3D toggle adds `BEARING_3D_OFFSET` on top of the north bearing, and `MapReset` resets to / compares against a mode-aware default viewport. A single rotation is exact only near the view center — STARS/ERAM use a stereographic projection whose meridians converge, Web Mercator's don't, so a few degrees of skew remain far east/west at Center scale. Both the north and the 2D | 3D controls use `components/SegmentedToggleButton.tsx` (both values shown, active one highlighted, tooltips "Switch to …" / "Current: …").
- `StyleSwitchFix` wraps `setStyle` with `diff: false` to avoid "duplicate layer" errors when switching basemaps.
- Layer ids are meaningful — `BaseMapColorSync` matches by prefix/suffix patterns. When adding new layers, check that regex. Polygon layer id suffixes are `_line`/`_fill` (2D mode) or `_fill-extrusion` (3D mode); only one set is mounted at a time.
- solid-map-gl's `Layer` ignores the `visible` it mounts with: it adds every layer shown and applies only later changes. Polygon layers go through `components/PolygonLayer.tsx`, which hides the layer on mount when needed. Otherwise the 2D ↔ 3D switch brings back the polygons of unselected TRACON configs (transparent, but found by `queryRenderedFeatures`, so they end up in the hover popup). `layout: { visibility }` in the `style` doesn't work, because layout keys get the layer type as a prefix (`fill-visibility`).
- Dynamic Source/Layer via solid-map-gl: sources accept a `<Source>` wrapper with one or more child `<Layer>`s; the component tree mirrors Mapbox's source/layer hierarchy.
- **Z-order anchors** (`components/ZOrderAnchor.tsx`: an empty-source symbol layer; no `visibility: 'none'` because solid-map-gl turns layout keys into `symbol-visibility`, which Mapbox rejects). `map.addLayer(style)` with no `beforeId` appends to the TOP of the stack. Two anchors: `polygon-zorder-anchor`, mounted in `App.tsx` right after both `GeojsonPolyLayers`, so polygon layers that mount later (a TRACON config picked for the first time, the 2D ↔ 3D switch) insert below it instead of over procedures and labels (`GeojsonPolyLayers` passes it as `beforeId` once it exists); and `aviation-zorder-anchor` (`AviationOverlayLayers.tsx`): overlays added *after* the fix source mounts would otherwise paint over the fix dots/labels. To prevent this, `AviationOverlayLayers` mounts the always-on anchor `aviation-zorder-anchor` first; every per-overlay line/arrow `<Layer>` uses `beforeId="aviation-zorder-anchor"` to insert below it, while the procedure/route/fixes fix-sources remain `<Show>`-wrapped (mount only when there's data, so `addSource` sees populated features — the reactive `setData` path in solid-map-gl's Source races on first mount and can leave a source empty).

## Conventions

- **Imports**: Always use `~` path alias (e.g., `import { cn } from '~/lib/utils'`), never relative paths
- **Class names**: Use `cn()` utility (clsx + tailwind-merge) for merging Tailwind classes
- **SolidJS patterns**: `createSignal` for reactive state, `createStore` + `produce` for complex state, `createMemo` for derived values inside reactive scopes (required when derivation is expensive or referenced multiple times), `Show`/`For` for conditional/list rendering
- **Colors**: Hex colors in config, converted to RGBA dynamically via `color-string` library
- **Components**: PascalCase, one per file, descriptive suffixes (`*Dialog`, `*Popup`, `*Button`, `*Controls`)
- **Types**: `const` arrays + `(typeof X)[number]` pattern for literal union types that need runtime iteration (see `TRACON_AIRSPACE_CONFIGS`). Nullable API fields get `| null` in types (e.g., `Point.identifier/latitude/longitude` are null on altitude-only SID legs).
