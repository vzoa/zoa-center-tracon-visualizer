---
paths:
  - "src/lib/urlState.ts"
  - "src/lib/bitPacking.ts"
  - "src/components/ShareButton.tsx"
  - "src/components/CopyLinkButton.tsx"
  - "src/components/FitToPolygons.tsx"
---

# Share links and embedded maps

## Link format (`?s=`)

The doc comment of `encodeStateToURL` lists the bits. `decodeStateFromURL` returns the same `CompactSectorState` for packed links and for the older JSON links.

- **Positions**: links store positions of sectors, TRACON areas, configs, map styles and base maps. Raise `PACKED_VERSION` when you add, remove or reorder sectors, or reorder one of the other lists. Older packed links are then ignored. Without that, they show the wrong sectors.
- **JSON links store positions too, and have no version.** Inserting, removing or reordering sectors or areas makes them show the wrong sectors without an error. Adding a sector at the end of its area is safe for them.
- **Keep the JSON decoder.** Old links may be embedded on other sites.
- Packed links always set the recipient's four top-level configs. JSON links leave out default configs, and the recipient's own stay.
- A share link replaces the sectors and the combinations of both facilities. Airports, routes and fixes aren't in links, so the visitor's own stay.
- A packed link that is cut off, too long or has an unknown version is ignored as a whole, so that it can't overwrite the saved state with a part of itself.
- `App.tsx` applies the link once, saves it, and removes `?s=` from the address bar. So a reload keeps later edits.

## Embedded maps (`?embed=low|high|tracon`)

One labelled view for an iframe on another site, without sidebar, top bar or buttons. An unknown value gives the normal app.

- **Nothing is read from or written to localStorage** (`NO_STORAGE`), so `?s=` stays in the address bar.
- Only embed links include the map style, base maps and north reference. Share links never do, and the normal app ignores them.
- TRACON configs come only from the link, because the sidebar components that derive them aren't mounted.
- `FitToPolygons` frames the labelled polygons again on each resize, until the visitor moves the map. It compares the camera with the last fit, because Mapbox's move events don't tell who moved it. It defers the move with `queueMicrotask` (see the comment there before you change that).
