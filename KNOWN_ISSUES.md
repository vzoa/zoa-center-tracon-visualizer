# Known Issues

Most severe first. Performance numbers were measured on 2026-12-27 (`24eb2c1`).

## Airspace data

1. **Tracy overlaps Travis below 030** (`sfoe-tracy.geojson`, `sfow-tracy.geojson`)
   - In the southern 6 NM² of Travis's SFC to 030 area, Tracy is drawn SFC to 070. To see it, check both sectors and hover 38.03, -121.785.
   - Proposed fix: start Tracy at 040 inside that Travis polygon, as it already does in the northern part.
   - On hold: don't change the polygons until an expert has confirmed the fix.

2. **No sector is drawn below the Travis west strip** (`center/north/40.geojson`)
   - Travis is 050 to 100 along its west border (112 NM²), and nothing covers SFC to 050 there.
   - Center sector 40 is the likely owner, because it is SFC to 080 directly west of the strip. A facility source must confirm this first.

## Routes

3. **An airway directly after radar vectors isn't followed** (`routeBuilder.ts`)
   - A SID that ends in radar vectors has no fix where the airway can start. So `OAK7 V6 SAC` from KOAK to KRNO is drawn as a dashed line from the airport to SAC, with the warning "Airway doesn't connect KOAK and SAC". `ISBRG1 V2 ELN` from KSEA gives the same with "VECTOR".
   - Workaround: type the fix where the airway starts (`OAK7 OAK V6 SAC`).
   - Proposed fix: join the airway at its fix closest to the end of the vectors, with a dashed line to it.

4. **A STAR without an entry fix leaves a gap in the route** (`routeBuilder.ts`)
   - This needs a STAR without a trunk, whose runway sequences start at different fixes, filed without a published transition. No line then goes to the STAR, and without a transition in the route there is no warning either.
   - It doesn't happen with the current nav data: none of the 131 STARs at 15 airports is like this (checked on 2027-01-01).
   - Proposed fix: add a problem to the route.

## Performance

5. **Sectors wait for the base map to load** (`App.tsx`)
   - Sectors only mount after all base map tiles and fonts have loaded: 1.4 s on Empty and 2.9 s on World Dark with a 205 ms ping.
   - Proposed fix: start with an inline empty style and let `MapStyleSwitch` apply the saved one (0.2 s and 1.3 s in a prototype).

6. **Changing a combination in the TRACON Altitudes view blocks the page** (`AltitudeViewLabels.tsx`, `altitudeView.ts`)
   - It takes 175 to 262 ms with all TRACON sectors checked, because all polygons are clipped again.
   - Proposed fix: calculate the label positions separately from the label text, which is the only part that depends on the combinations.

7. **The hover popup is rebuilt on every mouse move** (`altitudeHover` in `App.tsx`)
   - This also happens when the sectors under the pointer are the same, and the query searches the base map layers too (1.0 ms instead of 0.3 ms on World Dark).
   - Proposed fix: skip the update when nothing changed, and only query the sector fill layers.

## Won't fix (accepted)

- **A changed sector list breaks older links and resets the saved display**: packed links from before the change are ignored (an embed shows an empty map), and returning visitors lose their checked sectors and colors once.
- **Links and saved combinations from before the sector split of #32 show less airspace**: JSON links and saved combinations don't include the 12 sectors that were split off.
- **A combine button can show a sector that wasn't on the map**: a checked sector without airspace in the current config counts as shown. In SFOE with Quake checked, "Combine common sectors" also checks Sutro.
- **Overlapping altitude labels for rare sets of TRACON sectors**: clipping fails for about 1 in 1,350 random sets, and the map then shows one label per polygon.
- **Turning the map by hand during a camera move is undone**: this only affects a turn that starts within the 500 ms of a 3D, 2D, Mag N or Reset move.
- **Sectors of a newly picked TRACON config are stacked on top**: a reload or a map style switch restores the normal order.
- **Performance ideas without enough gain**: caching nav data in Cloudflare, one shared source for all polygons, the Mapbox ESM build, preloading the Mapbox script, moving the polygons out of the bundle, hiding unchecked sectors in 3D, and saving the viewport less often.
