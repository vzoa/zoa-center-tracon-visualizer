---
paths:
  - "src/lib/procedureApi.ts"
  - "src/lib/procedureGeojson.ts"
  - "src/lib/mapGeometry.ts"
  - "src/lib/useAirportSections.ts"
  - "src/components/AirportProcedures.tsx"
---

# Airport procedures (SIDs, STARs, approaches)

## Nav data

- `loadAirportProcedures` sends four requests per airport (SIDs, STARs, approaches, airport info) and returns one `AirportProcedurePack`. The Procedures panel and the route builder share it.
- A 404 means that nothing is published. Other errors add the kind to `pack.failed`. What did load is still drawn, and an incomplete pack isn't cached, so Retry loads it again.
- For an unknown airport, nav data answers procedure requests with empty lists. Use `isUnknownAirport` to find a typo.
- Without the airport info, courses have no magnetic correction and the elevation is 0 ft. Without the approaches, SIDs have no legs from the runway, because runway positions come from the approaches. The airport's section shows a warning for both.
- After a retry, all displayed procedures of the airport are replaced, because what has loaded now can change how the others are drawn.

## Geometry

- **SIDs start at the opposite end of the runway**: a takeoff on RW10L leaves the ground near the threshold of RW28R (`annotateSidRunwayOrigins`).
- **Magnetic and true**: every magnetic value goes through `toTrue` before it reaches a geometry function. The exception is the angle check in `manualLegTip`, which compares two magnetic values.
- A leg that ends in radar vectors gets an arrow. When another fix follows, a dashed line goes from the arrow to it, because the way isn't published.
- Approaches are drawn up to the runway, without the missed approach.
- A SID leg that turns more than 60° from the runway heading starts with a smooth arc.

## Ids and labels

- Layer and source ids contain kind, airport, identifier and transition, because procedures at different airports have the same names (PIRAT3 at KSFO and KOAK).
- `fixKey` is the name plus the position, because runway names like `RW28R` exist at many airports. Each fix is labelled once across all displayed procedures, with the longest label.
