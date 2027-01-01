---
paths:
  - "src/lib/sectorCombinations.ts"
  - "src/lib/popupRows.ts"
  - "src/lib/useSectorState.ts"
  - "src/lib/useLayerManagement.ts"
  - "src/components/SectorCombinePanel.tsx"
  - "src/components/SectorDisplayWithControls.tsx"
  - "src/components/InfoPopup.tsx"
  - "src/polys/**/*.geojson"
---

# Sectors, combinations and the hover popup

## Sectors and configs

- Definitions and default colors are in `src/lib/config.ts`, the display state is `AppDisplayState` in `src/lib/types.ts`.
- 2D draws `fill` and `line` layers, 3D draws `fill-extrusion` layers from `minAlt` to `maxAlt`. Heights are scaled by `ALTITUDE_SCALE`, and unlimited sectors end at `MAX_ALT_VALUE` (FL600).
- The `selectedConfig` of Areas A to D and RAPCON is derived from the bay and airport configs. An effect in `SectorDisplayWithControls` writes it while the TRACON tab is mounted, and overwrites a value set elsewhere. A change of the bay config also resets the SFO, OAK and SJC configs.
- Some sectors have no polygons in some configs, because another sector works that airspace: Mulford in SFOE and SFO10, Quake in SFOE, Diablo in OAKE. Checking them there draws nothing.
- A new area also needs a `SectorDisplayWithControls` in the sidebar (`App.tsx`), and a TRACON area a place in `TRACON_AREA_ORDER`. The config options in the sidebar are hard-coded. `possibleConfigs` in `config.ts` isn't read.
- Config names can only contain uppercase letters and digits. `sectorNameOf` in `popupRows.ts` removes `_<config>` from the source id to get the sector name.
- Unchecked 2D polygons have opacity 0, and their color has to stay `transparent`: `queryRenderedFeatures` still finds them for the popup, and `isTransparentFill` reads that color.

## Combined sectors

A `SectorCombination` says that the parent sector works its own airspace and that of its children. There is one level, each sector is in at most one combination, and Center and TRACON sectors never mix.

- Combinations are in their own signals (`centerCombinations`, `traconCombinations`), outside `AppDisplayState`. So a member keeps its own color, and gets it back when the combination is split.
- `centerOwners` and `traconOwners` map each combined sector to its parent, parents included. Read a sector's color and visibility through them. A TRACON member keeps the config of its own area, so combinations across areas work (Elkhorn under Boulder).
- Edits in the panel and **Split** don't change the `isDisplayed` of members. Creating a combination checks its parent, so that it shows on the map.
- The preset buttons do change `isDisplayed`. They go through `applyTraconCombinations`, which keeps what is on the map: each sector that isn't a member afterwards is checked if any of its airspace was shown.
- "Combine common sectors" counts as combined whichever sector is the owner, so also after "Combine all NCT". The area presets and "Combine all NCT" (`combineGroup`) count only when their own parent is the owner. So Area D can be moved from Boulder to Sutro after combining NCT.
- The sidebar and the panel use `TRACON_AREA_ORDER`. `TRACON_POLY_DEFINITIONS` keeps its own order, because links store positions in it.

## Hover popup

- Center polygons are drawn through the TRACON airspace below them. `aboveTracon` starts them at the top of it, also where the TRACON sector isn't checked. The side view uses the same function. The labelled views show the full published limits.
- Bands of one owner merge when they overlap or meet at the 10 step (`ALTITUDE_BAND_STEP`: 230 and 240). Other bands get separate rows.
- The popup is off in 3D and in the labelled views. `altitudeHover` only runs while the mouse is over the map, so code that switches to one of these also has to hide the popup.
