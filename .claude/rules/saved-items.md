---
paths:
  - "src/lib/savedItems.ts"
  - "src/lib/savedMapSettings.ts"
  - "src/lib/useAirportSections.ts"
  - "src/lib/displayedRoutes.ts"
  - "src/lib/fixLookup.ts"
---

# Saved airports, routes and fixes

Only the visitor's choices are saved (localStorage keys `airports`, `routes`, `fixes`): checked identifiers per airport, route text with color and own cruise altitude, and fix input. The nav data is loaded again on every visit. The map style and base maps are saved the same way: the choice is saved, and the definition comes from `config.ts`.

- **Saved items are in their lists from the start**, before their nav data has loaded. Don't add them only after loading: an effect saves the lists, so one failed request at startup would delete them.
- **Retry** keeps the checks, color, cruise altitude and place in the list, and only sends the failed requests again. Answers without data (a 404 or an empty list) stay cached until a page reload, so until then a retry of "Not found" gives the same result.
- Checked procedures that haven't loaded are in `ProcedureSubsection.unloadedChecks`, and are saved with the checked ones.
- **New nav data** (`applyPack`): a checked SID or STAR that is gone is replaced by the one with the same name and another number (OAK6 by OAK7), if there is exactly one. Otherwise it is unchecked, and so is an approach. The airport's section says so until the next reload. An empty list never unchecks anything, because it can be a wrong answer.
- Route text stays as typed, so an old SID name becomes a problem of the route.
- Saved airports start collapsed. So their messages and Retry are outside the collapsible part, and a red dot on the menu button shows that an item in it has a problem.
- Each item is drawn as soon as it has loaded. Where lines overlap, another one can be on top after a reload.
- Not saved: expanded sections, and the runways chosen in the side view of a route.
