import { distanceBetween, LineVertex } from '~/lib/mapGeometry';
import { buildProcedureOverlays, buildRouteOverlay, Overlay, OverlayKind, routeProcedures } from '~/lib/overlay';
import { procedureKey } from '~/lib/procedureGeojson';
import { isRunwayTransition, isTrunkTransition } from '~/lib/routeFilter';
import { DisplayedRoute } from '~/lib/routeTypes';
import { Procedure, Sequence } from '~/lib/types';

/**
 * Altitudes for the 3D map. Kept apart from the overlays, because they depend on the cruise altitude:
 * a new one then only changes data, and the 2D map doesn't need any of this.
 */

/** Feet, for each item of the overlay's own lists. */
export interface OverlayAltitudes {
  /** Per line segment, one per vertex. */
  lines: number[][];
  arrows: number[];
  fixes: number[];
}

/** 3,000 ft per minute at 360 knots. */
const CLIMB_FT_PER_NM = 500;

/** Identifies a place on a line. Longitudes can be past 180° (see `continuousLon`). */
const positionKey = ([lon, lat]: [number, number]): string =>
  `${(((((lon + 180) % 360) + 360) % 360) - 180).toFixed(3)},${lat.toFixed(3)}`;

const knownAltitude = ({ altitude }: LineVertex): number | null => {
  if (!altitude) return null;
  const { min, max } = altitude;
  return min !== null && max !== null ? (min + max) / 2 : (min ?? max);
};

/** Where a line without any known altitude starts, and what it climbs to after its last known one. */
interface Ends {
  start: number;
  climbTo?: number;
}

/** Fills in the unknown altitudes along a line, in proportion to the distance between the known ones. */
const fillAltitudes = (vertices: LineVertex[], known: (number | null)[], ends: Ends): number[] => {
  const distance: number[] = [];
  vertices.forEach(({ coord: [lon, lat] }, i) => {
    const previous = vertices[i - 1]?.coord;
    distance.push(previous ? distance[i - 1] + distanceBetween(previous[1], previous[0], lat, lon) : 0);
  });
  const climb = (from: number, nm: number) =>
    ends.climbTo === undefined ? from : Math.max(from, Math.min(ends.climbTo, from + nm * CLIMB_FT_PER_NM));

  const anchors = known.flatMap((feet, i) => (feet === null ? [] : [{ feet, at: distance[i], i }]));
  return known.map((feet, i) => {
    if (feet !== null) return feet;
    const after = anchors.find((a) => a.i > i);
    const before = anchors.findLast((a) => a.i < i);
    if (!before) return after ? after.feet : climb(ends.start, distance[i]);
    if (!after) return climb(before.feet, distance[i] - before.at);
    const length = after.at - before.at;
    return length > 0 ? before.feet + ((after.feet - before.feet) * (distance[i] - before.at)) / length : before.feet;
  });
};

/** The points of the lines, or the only fix of a sequence without a line. */
const verticesOf = ({ lineSegments, fixVertices }: Overlay): LineVertex[] =>
  lineSegments.length > 0 ? lineSegments.flatMap((s) => s.vertices) : fixVertices;

/**
 * The altitude per position where other lines can join. When a line passes a position twice, a SID
 * is joined at the last pass (RICHY7 at KTVL: 8,300 ft, then 13,000 ft), a STAR or approach at the first.
 */
const altitudesByPosition = (
  kind: OverlayKind,
  vertices: LineVertex[],
  feet: (number | null)[],
): Map<string, number> => {
  const byPosition = new Map<string, number>();
  vertices.forEach(({ coord }, i) => {
    const key = positionKey(coord);
    const value = feet[i];
    if (value !== null && (kind === 'sid' || !byPosition.has(key))) byPosition.set(key, value);
  });
  return byPosition;
};

/** `feet`: one altitude for each of `verticesOf(overlay)`. */
const toOverlayAltitudes = (overlay: Overlay, feet: number[], start: number): OverlayAltitudes => {
  const vertices = verticesOf(overlay);
  const byVertex = new Map(vertices.map((vertex, i) => [vertex, feet[i]]));
  const byPosition = altitudesByPosition(overlay.kind, vertices, feet);
  let offset = 0;
  return {
    lines: overlay.lineSegments.map((s) => feet.slice(offset, (offset += s.vertices.length))),
    // The middle one of the three points of an arrow is its tip, where the line ends.
    arrows: overlay.arrowFeatures.map((f) => byPosition.get(positionKey(f.geometry.coordinates[1])) ?? start),
    fixes: overlay.fixVertices.map((vertex) => byVertex.get(vertex) ?? start),
  };
};

const procedureEnds = ({ kind, elevation = 0 }: Procedure, cruise: number): Ends => {
  if (kind === 'sid') return { start: elevation, climbTo: cruise };
  return { start: kind === 'star' ? cruise : elevation };
};

/** Sequences with a lower number decide the altitude where they meet the others. */
const sequenceRank = ({ kind, identifier }: Procedure, { transition }: Sequence): number => {
  const part = isTrunkTransition(transition, identifier) ? 'trunk' : isRunwayTransition(transition) ? 'runway' : 'enroute';
  // A SID gets its altitude from the climb off the runway. The trunk of a STAR has most of the published altitudes.
  return (kind === 'sid' ? ['runway', 'trunk', 'enroute'] : ['trunk', 'enroute', 'runway']).indexOf(part);
};

/**
 * The altitudes of all sequences of a procedure, with a cruise altitude for each sequence. Where
 * sequences meet, they get the same altitude: the published one, or else the lowest that the
 * sequences of the first rank reach there.
 */
const procedureAltitudes = (procedure: Procedure, cruises: number[]): Map<Overlay, OverlayAltitudes> => {
  const parts = buildProcedureOverlays(procedure)
    .map((overlay, i) => {
      const vertices = verticesOf(overlay);
      const ends = procedureEnds(procedure, cruises[i]);
      return { overlay, vertices, ends, rank: sequenceRank(procedure, procedure.sequences[i]) };
    })
    .sort((a, b) => a.rank - b.rank);

  const uses = new Map<string, number>();
  for (const { vertices } of parts) {
    const fixes = new Set(vertices.filter((v) => v.altitude !== undefined).map((v) => positionKey(v.coord)));
    fixes.forEach((key) => uses.set(key, (uses.get(key) ?? 0) + 1));
  }
  const isShared = (key: string) => (uses.get(key) ?? 0) > 1;

  const shared = new Map<string, number>();
  for (const { vertices } of parts) {
    altitudesByPosition(procedure.kind, vertices, vertices.map(knownAltitude)).forEach((feet, key) => {
      if (isShared(key) && !shared.has(key)) shared.set(key, feet);
    });
  }

  const solve = ({ vertices, ends }: (typeof parts)[number]): number[] =>
    fillAltitudes(
      vertices,
      vertices.map((v) => knownAltitude(v) ?? shared.get(positionKey(v.coord)) ?? null),
      ends,
    );

  for (const rank of new Set(parts.map((p) => p.rank))) {
    const lowest = new Map<string, number>();
    // A single fix doesn't reach an altitude by itself.
    for (const part of parts.filter((p) => p.rank === rank && p.overlay.lineSegments.length > 0)) {
      altitudesByPosition(procedure.kind, part.vertices, solve(part)).forEach((feet, key) => {
        if (isShared(key) && !shared.has(key)) lowest.set(key, Math.min(feet, lowest.get(key) ?? Infinity));
      });
    }
    lowest.forEach((feet, key) => shared.set(key, feet));
  }

  return new Map(parts.map((p) => [p.overlay, toOverlayAltitudes(p.overlay, solve(p), p.ends.start)]));
};

/** The last result per procedure, so that a change elsewhere on the map doesn't set the same data again. */
const procedureCache = new WeakMap<Procedure, { key: string; altitudes: Map<Overlay, OverlayAltitudes> }>();

const cachedProcedureAltitudes = (procedure: Procedure, cruises: number[]): Map<Overlay, OverlayAltitudes> => {
  const key = cruises.join();
  const cached = procedureCache.get(procedure);
  if (cached?.key === key) return cached.altitudes;
  const altitudes = procedureAltitudes(procedure, cruises);
  procedureCache.set(procedure, { key, altitudes });
  return altitudes;
};

/** The en-route line: at cruise, except where it meets its own SID and STAR and at the airports. */
const routeAltitudes = (
  entry: DisplayedRoute,
  cruise: number,
  procedures: Map<Overlay, OverlayAltitudes>,
): OverlayAltitudes => {
  const joins = new Map<string, number>();
  for (const overlay of routeProcedures(entry.route).flatMap(buildProcedureOverlays)) {
    const feet = procedures.get(overlay)?.lines.flat();
    if (!feet?.length) continue;
    altitudesByPosition(overlay.kind, verticesOf(overlay), feet).forEach((value, key) => joins.set(key, value));
  }
  const overlay = buildRouteOverlay(entry);
  const vertices = verticesOf(overlay);
  const known = vertices.map((vertex) => {
    // The end of a SID can be the tip of an arrow, which isn't a fix.
    const join = joins.get(positionKey(vertex.coord));
    return knownAltitude(vertex) ?? join ?? (vertex.altitude ? cruise : null);
  });
  return toOverlayAltitudes(overlay, fillAltitudes(vertices, known, { start: cruise }), cruise);
};

/**
 * The altitudes of everything on the map. `routes` in the order they were built: a sequence that
 * several routes use is drawn once, with the cruise altitude of the last one.
 */
export const buildOverlayAltitudes = (
  routes: DisplayedRoute[],
  procedures: Procedure[],
  cruiseOf: (routeId: string) => number,
  defaultCruise: number,
): Map<Overlay, OverlayAltitudes> => {
  // By id: the sidebar and the routes have their own copies of a procedure, and both get the same altitudes.
  const cruiseByProcedure = new Map<string, number>();
  const cruiseByOverlay = new Map<string, number>();
  const all = new Set(procedures);
  for (const { id, route } of routes) {
    for (const procedure of [route.sidProcedure, route.starProcedure]) {
      if (!procedure) continue;
      all.add(procedure);
      // For the sequences that no route uses, when the procedure is also checked in the sidebar.
      cruiseByProcedure.set(procedureKey(procedure), cruiseOf(id));
    }
    for (const overlay of routeProcedures(route).flatMap(buildProcedureOverlays)) {
      cruiseByOverlay.set(overlay.id, cruiseOf(id));
    }
  }

  const altitudes = new Map<Overlay, OverlayAltitudes>();
  for (const procedure of all) {
    const cruise = cruiseByProcedure.get(procedureKey(procedure)) ?? defaultCruise;
    const cruises = buildProcedureOverlays(procedure).map((o) => cruiseByOverlay.get(o.id) ?? cruise);
    cachedProcedureAltitudes(procedure, cruises).forEach((value, overlay) => altitudes.set(overlay, value));
  }
  for (const entry of routes) {
    altitudes.set(buildRouteOverlay(entry), routeAltitudes(entry, cruiseOf(entry.id), altitudes));
  }
  return altitudes;
};
