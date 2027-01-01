# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

SolidJS app that shows the airspace of Oakland Center (ZOA) and NorCal TRACON (NCT) on a Mapbox GL map, with airport procedures (SIDs, STARs, approaches), filed routes and single fixes on top. Stack: SolidJS, solid-map-gl, Mapbox GL 3, TailwindCSS 4, Kobalte (headless UI), Corvu (dialogs).

## Commands

Requires Node 24: run `nvm use 24` before pnpm, npx or tsc.

- `pnpm install`: install dependencies
- `pnpm dev`: dev server on port 42635
- `npx tsc --noEmit`: typecheck. Run it after every code change, because the build doesn't typecheck.
- `pnpm run build`: production build to `dist/`
- `pnpm run serve`: preview the production build
- `npx prettier --check <file>`: formatting, with the settings in `.prettierrc`. Some files in `src` aren't formatted (24 in January 2027). In a file that already failed the check before your change, format only the lines you change, and don't run `--write` on it.

There are no tests and no linter. Check behavior in the running app.

Before a code, performance or airspace data review, read `KNOWN_ISSUES.md`: don't report its open issues as new, and don't report or fix what is under "Won't fix (accepted)".

## Environment and deployment

- `VITE_MAPBOX_KEY` (required): Mapbox access token, from the environment or a gitignored `.env*` file. Vite puts it in the bundle at build time.
- Nav data (procedures, airports, airways, points) comes from `https://navdata.oakartcc.org`, API v1. Build its URLs with the `navdata…Url` helpers in `src/lib/config.ts`.
- Cloudflare Workers Builds deploys every push to `main`. It is configured in the Cloudflare dashboard (the repo has no wrangler file), reads `.nvmrc`, and has `VITE_MAPBOX_KEY` as a build variable.

## Architecture

- `src/App.tsx`: all app state, and the connections between the features
- `src/lib/`: calculations (mostly pure functions), nav data requests, and hooks (`use*.ts`)
- `src/lib/config.ts`: sector definitions, colors, configs, map styles, base maps, facility values
- `src/components/`: UI and map layers
- `src/polys/`: sector polygons as GeoJSON

Four feature families share the map:

| Family | State in `App.tsx` | Drawn by |
|---|---|---|
| Sectors (Center and TRACON) | `allStore`, `centerCombinations`, `traconCombinations` | `GeojsonPolySources`, `GeojsonPolyLayers` |
| Procedures | `displayedProcedures` (from `useAirportSections`) | `Overlay[]` |
| Routes | `displayedRoutes` | `Overlay[]`, including the SID and STAR of each route |
| Fixes | `displayedFixes` | `standaloneFixFeatures` |

`AviationOverlayLayers` (2D) or `AviationOverlayLayers3D` (3D) draws the last three. Both get the same `Overlay[]` (`src/lib/overlay.ts`).

Saved in localStorage: sectors, configs, combinations, map settings, viewport, settings, airports, routes and fixes. Session-only: 3D, the labelled views and the side view.

### Feature rules

Claude Code loads these files when you read a source file that matches their `paths`. `App.tsx`, `config.ts` and `types.ts` belong to all features and match none, so read the rule file yourself before you change a feature there.

| File in `.claude/rules/` | Covers |
|---|---|
| `sectors.md` | sector configs, combined sectors, hover popup |
| `labelled-views.md` | the Low, High and TRACON altitude maps and their labels |
| `links-and-embeds.md` | the `?s=` link format and `?embed=` maps |
| `saved-items.md` | saved airports, routes and fixes, Retry |
| `procedures.md` | nav data packs, SID, STAR and approach geometry |
| `routes-and-fixes.md` | route parsing and building, the route list, standalone fixes |
| `side-view.md` | the vertical cut, also along a route |
| `overlays-3d.md` | altitudes and drawing of procedures and routes in 3D |
| `map-layers.md` | layer order, layer ids, map styles, camera, north reference |

## Rules for every change

**Saved state**

- Pass `storage` from `App.tsx` to every `makePersisted` call. In an embedded map it is `NO_STORAGE`. With `localStorage`, the visitor's saved state gets into the embed, and browsers that block storage in third-party iframes throw.
- A new field in `Settings` is undefined for returning visitors, because their saved settings replace `DEFAULT_SETTINGS`. Add a fallback, like the one for `settings.route` in `App.tsx`.
- The order of sectors, areas, configs, map styles and base maps in `config.ts` and `types.ts` is part of the link format. Read `links-and-embeds.md` before you add, remove or reorder any.
- Changed area or sector names, or a changed order, reset the saved display of returning visitors once. A changed default color doesn't reach them, because colors are saved per sector.

**Map**

- Render all sources and layers inside `MapStyleSwitch`. Mapbox throws when a layer is added or changed while a style loads.
- For GeoJSON data that changes, give `Source` only the initial data (`untrack`) and put `<SourceData data={…} />` inside it. Other updates get lost.
- Use `ToggledLayer` for a layer that can mount hidden. solid-map-gl's `Layer` ignores the `visible` it mounts with.
- Mapbox puts a new layer on top of all others. Pass the matching z-order anchor as `beforeId` (see `map-layers.md`).
- `BaseMapColorSync` recolors layers by their id. Check its patterns when you name a layer.
- Move the camera with `moveCamera` in `App.tsx`, from event handlers and animation frames only. From a Solid effect or a Mapbox `resize` handler, solid-map-gl can loop without end.

**Menus and dialogs**

- While the side view is open, it uses letter and arrow keys, and clicks on the map move it. It recognizes an open menu by `[role=dialog]` or `[role=listbox]` (`isMenuOpen` in `useSideView.ts`, `handlePress` in `App.tsx`). Give a new kind of menu one of these roles, and check both places.

**Data**

- Nav data gives courses and runway headings in magnetic degrees. The geometry functions need true degrees: convert with `toTrue`.
- Nav data uses latitude 0, longitude 0 for unknown coordinates. Check with `isValidCoord`.
- `minAlt` and `maxAlt` of a sector polygon are in hundreds of feet, and 999 means unlimited. Altitudes of procedures and routes are in feet.
- Overlays and routes are compared by object identity. Don't clone or change an `Overlay` or a `DisplayedRoute` (see `map-layers.md` and `routes-and-fixes.md`).

## Conventions

- Import with the `~/` alias (`import { cn } from '~/lib/utils'`). Some older files still have `./` imports.
- Merge Tailwind classes with `cn()`.
- Derive literal union types from a `const` array when the values are needed at runtime: `(typeof X)[number]`, see `TRACON_AIRSPACE_CONFIGS`.
- Give nullable nav data fields `| null` in `types.ts`. `Point.identifier`, `latitude` and `longitude` are null on SID legs that only have an altitude.

## Keeping these files short

- Explain a single function or constant in a comment at the code. Add to a rule file only what affects several files, a decision that the code doesn't show, or a mistake that is easy to make.
- Keep this file below 200 lines. It loads in every session.
- When a change makes a statement here or in a rule file wrong, correct it in the same change.
