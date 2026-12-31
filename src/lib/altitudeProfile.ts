import { distanceBetween, LineVertex, pointBetween } from '~/lib/mapGeometry';
import { buildProcedureOverlays, buildRouteOverlay, Overlay, OverlayKind, routeProcedures } from '~/lib/overlay';
import { procedureKey } from '~/lib/procedureGeojson';
import { isRunwayTransition, isTrunkTransition } from '~/lib/routeFilter';
import { DisplayedRoute, Route } from '~/lib/routeTypes';
import { Procedure, Sequence } from '~/lib/types';

/**
 * Altitudes for the 3D map. Kept apart from the overlays, because they depend on the cruise altitude:
 * a new one then only changes data, and the 2D map doesn't need any of this.
 */

/** A point of a 3D line. */
export interface ElevatedPoint {
  coord: [number, number];
  feet: number;
}

/** For each item of the overlay's own lists. */
export interface OverlayAltitudes {
  /** Per line segment: its vertices, and between them the points where a climb or descent starts or ends. */
  lines: ElevatedPoint[][];
  /** Feet. */
  arrows: number[];
  /** Feet. */
  fixes: number[];
}

/** 3,000 ft per minute at 360 knots. */
const CLIMB_FT_PER_NM = 500;
/** About 3 degrees. */
const DESCENT_FT_PER_NM = 300;
/** Flown at least between the end of a STAR and the runway. Some STARs end overhead the airport (STINS4 at KSFO). */
const MIN_NM_AFTER_STAR = 10;

/** Identifies a place on a line. Longitudes can be past 180° (see `continuousLon`). */
const positionKey = ([lon, lat]: [number, number]): string =>
  `${(((((lon + 180) % 360) + 360) % 360) - 180).toFixed(3)},${lat.toFixed(3)}`;

const knownAltitude = ({ altitude }: LineVertex): number | null => {
  if (!altitude) return null;
  const { min, max } = altitude;
  return min !== null && max !== null ? (min + max) / 2 : (min ?? max);
};

/** An altitude at a distance (NM) from the start of the line. */
interface ProfilePoint {
  at: number;
  feet: number;
}

/** The altitude along a line: straight between these points, level before the first and after the last. */
type Profile = ProfilePoint[];

const altitudeOn = (profile: Profile, at: number): number => {
  const next = profile.findIndex((p) => p.at >= at);
  if (next === -1) return profile[profile.length - 1].feet;
  if (next === 0) return profile[0].feet;
  const [a, b] = [profile[next - 1], profile[next]];
  return a.feet + ((b.feet - a.feet) * (at - a.at)) / (b.at - a.at);
};

/**
 * The points between `from` and `to` when the line gets as close to the cruise altitude as the climb
 * and descent rates allow: the top of climb and the top of descent, or where the two meet when cruise
 * can't be reached. Without `from` or `to`, the line is at cruise on that side. No points when `to`
 * is too close for these rates: then the line goes straight there.
 */
const pointsViaCruise = (from: ProfilePoint | null, to: ProfilePoint | null, cruise: number): Profile => {
  const feetAt = (at: number): number => {
    const highest = Math.min(
      from ? from.feet + CLIMB_FT_PER_NM * (at - from.at) : Infinity,
      to ? to.feet + DESCENT_FT_PER_NM * (to.at - at) : Infinity,
    );
    const lowest = Math.max(
      from ? from.feet - DESCENT_FT_PER_NM * (at - from.at) : -Infinity,
      to ? to.feet - CLIMB_FT_PER_NM * (to.at - at) : -Infinity,
    );
    return Math.max(lowest, Math.min(highest, cruise));
  };

  // Everywhere the line can bend. The altitude is right at each, also where it doesn't.
  const bends: number[] = [];
  if (from) {
    bends.push(from.at + (cruise - from.feet) / CLIMB_FT_PER_NM, from.at + (from.feet - cruise) / DESCENT_FT_PER_NM);
  }
  if (to) {
    bends.push(to.at - (cruise - to.feet) / DESCENT_FT_PER_NM, to.at - (to.feet - cruise) / CLIMB_FT_PER_NM);
  }
  if (from && to) {
    const length = to.at - from.at;
    const rise = to.feet - from.feet;
    if (rise > CLIMB_FT_PER_NM * length || -rise > DESCENT_FT_PER_NM * length) return [];
    const bothRates = CLIMB_FT_PER_NM + DESCENT_FT_PER_NM;
    bends.push(
      from.at + (DESCENT_FT_PER_NM * length + rise) / bothRates,
      from.at + (CLIMB_FT_PER_NM * length - rise) / bothRates,
    );
  }
  return bends
    .filter((at) => (!from || at > from.at) && (!to || at < to.at))
    .sort((a, b) => a - b)
    .map((at) => ({ at, feet: feetAt(at) }));
};

const distancesAlong = (vertices: LineVertex[]): number[] => {
  const distances: number[] = [];
  vertices.forEach(({ coord: [lon, lat] }, i) => {
    const previous = vertices[i - 1]?.coord;
    distances.push(previous ? distances[i - 1] + distanceBetween(previous[1], previous[0], lat, lon) : 0);
  });
  return distances;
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
  vertices: Pick<LineVertex, 'coord'>[],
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

/** Points of the profile this close (NM) to a vertex aren't added to the line. */
const MIN_POINT_DISTANCE_NM = 0.01;

/** `feet`: one altitude for each of `verticesOf(overlay)`. */
const toOverlayAltitudes = (overlay: Overlay, feet: number[], profile: Profile): OverlayAltitudes => {
  const vertices = verticesOf(overlay);
  const distances = distancesAlong(vertices);
  const byVertex = new Map(vertices.map((vertex, i) => [vertex, feet[i]]));
  const byPosition = altitudesByPosition(overlay.kind, vertices, feet);

  let offset = 0;
  const lines = overlay.lineSegments.map((segment) => {
    const first = offset;
    offset += segment.vertices.length;
    return segment.vertices.flatMap(({ coord }, i): ElevatedPoint[] => {
      const point = { coord, feet: feet[first + i] };
      if (i === 0) return [point];
      const [start, end] = [distances[first + i - 1], distances[first + i]];
      const between = profile.filter((p) => p.at > start + MIN_POINT_DISTANCE_NM && p.at < end - MIN_POINT_DISTANCE_NM);
      const previous = segment.vertices[i - 1].coord;
      return [
        ...between.map((p) => ({ coord: pointBetween(previous, coord, (p.at - start) / (end - start)), feet: p.feet })),
        point,
      ];
    });
  });

  return {
    lines,
    // The middle one of the three points of an arrow is its tip, where the line ends.
    arrows: overlay.arrowFeatures.map((f) => byPosition.get(positionKey(f.geometry.coordinates[1])) ?? 0),
    fixes: overlay.fixVertices.map((vertex) => byVertex.get(vertex) ?? 0),
  };
};

/**
 * The profile of a sequence. `known`: the altitude at each vertex, where there is one. In between,
 * altitudes follow the distance. After the last one, a SID climbs to cruise. Before the first one, a
 * STAR descends from cruise. A STAR without any descends towards the airport.
 */
const sequenceProfile = (
  { kind, elevation = 0, airportPosition }: Procedure,
  vertices: LineVertex[],
  known: (number | null)[],
  cruise: number,
): Profile => {
  const distances = distancesAlong(vertices);
  const points: Profile = known.flatMap((feet, i) => (feet === null ? [] : [{ at: distances[i], feet }]));
  if (points.length === 0) {
    if (kind !== 'star') {
      points.push({ at: 0, feet: elevation });
    } else if (vertices.length > 0 && airportPosition) {
      const [lon, lat] = vertices[vertices.length - 1].coord;
      const direct = distanceBetween(lat, lon, airportPosition.latitude, airportPosition.longitude);
      const nm = Math.max(MIN_NM_AFTER_STAR, direct);
      points.push({ at: distances[distances.length - 1], feet: Math.min(cruise, elevation + nm * DESCENT_FT_PER_NM) });
    } else {
      points.push({ at: 0, feet: cruise });
    }
  }
  if (kind === 'sid') return [...points, ...pointsViaCruise(points[points.length - 1], null, cruise)];
  if (kind === 'star') return [...pointsViaCruise(null, points[0], cruise), ...points];
  return points;
};

type SequencePart = 'runway' | 'trunk' | 'enroute';

const partOf = ({ identifier }: Procedure, { transition }: Sequence): SequencePart => {
  if (isTrunkTransition(transition, identifier)) return 'trunk';
  return isRunwayTransition(transition) ? 'runway' : 'enroute';
};

/** The order in which the sequences get their altitudes. The first ones decide where they meet the others. */
const partOrder = (procedure: Procedure): SequencePart[] => {
  // From the climb off the runway.
  if (procedure.kind === 'sid') return ['runway', 'trunk', 'enroute'];
  // The trunk of a STAR has most of the published altitudes. When only its runway sequences have one,
  // or none has, the descent is counted back from the end.
  const isPublishedBefore = buildProcedureOverlays(procedure).some(
    (overlay, i) =>
      partOf(procedure, procedure.sequences[i]) !== 'runway' &&
      verticesOf(overlay).some((vertex) => knownAltitude(vertex) !== null),
  );
  return procedure.kind === 'app' || isPublishedBefore ? ['trunk', 'enroute', 'runway'] : ['runway', 'trunk', 'enroute'];
};

/**
 * The altitudes of all sequences of a procedure, with a cruise altitude for each sequence. Where
 * sequences meet, they get the same altitude: the published one, or else the lowest that the
 * sequences of the first part reach there.
 */
const procedureAltitudes = (procedure: Procedure, cruises: number[]): Map<Overlay, OverlayAltitudes> => {
  const sequences = buildProcedureOverlays(procedure).map((overlay, i) => ({
    overlay,
    vertices: verticesOf(overlay),
    cruise: cruises[i],
    part: partOf(procedure, procedure.sequences[i]),
  }));
  type SequenceItem = (typeof sequences)[number];

  const uses = new Map<string, number>();
  for (const { vertices } of sequences) {
    const fixes = new Set(vertices.filter((v) => v.altitude !== undefined).map((v) => positionKey(v.coord)));
    fixes.forEach((key) => uses.set(key, (uses.get(key) ?? 0) + 1));
  }
  const isShared = (key: string) => (uses.get(key) ?? 0) > 1;

  const order = partOrder(procedure);
  const shared = new Map<string, number>();
  for (const { vertices } of order.flatMap((part) => sequences.filter((s) => s.part === part))) {
    altitudesByPosition(procedure.kind, vertices, vertices.map(knownAltitude)).forEach((feet, key) => {
      if (isShared(key) && !shared.has(key)) shared.set(key, feet);
    });
  }

  const solve = ({ vertices, cruise }: SequenceItem) => {
    const known = vertices.map((v) => knownAltitude(v) ?? shared.get(positionKey(v.coord)) ?? null);
    const profile = sequenceProfile(procedure, vertices, known, cruise);
    const distances = distancesAlong(vertices);
    return { profile, feet: known.map((feet, i) => feet ?? altitudeOn(profile, distances[i])) };
  };

  const result = new Map<Overlay, OverlayAltitudes>();
  const hasLine = ({ overlay }: SequenceItem) => overlay.lineSegments.length > 0;
  for (const part of order) {
    const solved = sequences
      .filter((s) => s.part === part && hasLine(s))
      .map((sequence) => ({ sequence, own: solve(sequence) }));
    const lowest = new Map<string, number>();
    for (const { sequence, own } of solved) {
      altitudesByPosition(procedure.kind, sequence.vertices, own.feet).forEach((feet, key) => {
        if (isShared(key) && !shared.has(key)) lowest.set(key, Math.min(feet, lowest.get(key) ?? Infinity));
      });
    }
    lowest.forEach((feet, key) => shared.set(key, feet));
    for (const { sequence, own } of solved) {
      // Again only when another sequence is lower somewhere: known altitudes straighten the bends between them.
      const isLowest = sequence.vertices.every(
        ({ coord }, i) => own.feet[i] <= (lowest.get(positionKey(coord)) ?? Infinity) + 1,
      );
      const { feet, profile } = isLowest ? own : solve(sequence);
      result.set(sequence.overlay, toOverlayAltitudes(sequence.overlay, feet, profile));
    }
  }
  // A single fix doesn't reach an altitude by itself, so it takes the one of the others.
  for (const sequence of sequences.filter((s) => !hasLine(s))) {
    const { feet, profile } = solve(sequence);
    result.set(sequence.overlay, toOverlayAltitudes(sequence.overlay, feet, profile));
  }
  return result;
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

/** The altitude at the end of the route's SID or the start of its STAR. */
const joinAltitude = (route: Route, kind: 'sid' | 'star', altitudes: Map<Overlay, OverlayAltitudes>): number | null => {
  const fix = kind === 'sid' ? route.sidExitFix : route.starEntryFix;
  if (!fix) return null;
  // By position, because the end of a SID can be the tip of an arrow, which isn't a fix.
  const key = positionKey([fix.lon, fix.lat]);
  let feet: number | null = null;
  for (const overlay of routeProcedures(route).filter((p) => p.kind === kind).flatMap(buildProcedureOverlays)) {
    const points = altitudes.get(overlay)?.lines.flat() ?? [];
    feet = altitudesByPosition(kind, points, points.map((p) => p.feet)).get(key) ?? feet;
  }
  return feet;
};

/** Both ends of the en-route line. Without a line, the SID ends where the STAR starts. */
const routeEnds = (
  entry: DisplayedRoute,
  altitudes: Map<Overlay, OverlayAltitudes>,
): { from: ProfilePoint | null; to: ProfilePoint | null } => {
  const vertices = verticesOf(buildRouteOverlay(entry));
  const airportAltitude = (vertex: LineVertex | undefined) => (vertex ? knownAltitude(vertex) : null);
  const from = airportAltitude(vertices[0]) ?? joinAltitude(entry.route, 'sid', altitudes);
  const to = airportAltitude(vertices[vertices.length - 1]) ?? joinAltitude(entry.route, 'star', altitudes);
  const length = distancesAlong(vertices).at(-1) ?? 0;
  return {
    from: from === null ? null : { at: 0, feet: from },
    to: to === null ? null : { at: length, feet: to },
  };
};

/**
 * The cruise altitude, or less on a route that is too short for it: what the SID can reach before the
 * descent has to start, and the STAR before the climb has ended (KSFO to KRNO, `TRUKN2 ORRCA ORRCA1`).
 */
const reachableCruise = (entry: DisplayedRoute, cruise: number): number => {
  const altitudes = new Map<Overlay, OverlayAltitudes>();
  for (const procedure of [entry.route.sidProcedure, entry.route.starProcedure]) {
    if (!procedure) continue;
    procedureAltitudes(procedure, procedure.sequences.map(() => cruise)).forEach((v, overlay) => altitudes.set(overlay, v));
  }
  const { from, to } = routeEnds(entry, altitudes);
  if (!from || !to) return cruise;
  return Math.min(cruise, from.feet + CLIMB_FT_PER_NM * to.at, to.feet + DESCENT_FT_PER_NM * to.at);
};

/**
 * The en-route line: from the departure airport or the end of the SID up to cruise, and down to the
 * start of the STAR or the destination.
 */
const routeAltitudes = (
  entry: DisplayedRoute,
  cruise: number,
  procedures: Map<Overlay, OverlayAltitudes>,
): OverlayAltitudes => {
  const overlay = buildRouteOverlay(entry);
  const { from, to } = routeEnds(entry, procedures);
  const points = [from, ...pointsViaCruise(from, to, cruise), to].filter((p) => p !== null);
  const profile = points.length > 0 ? points : [{ at: 0, feet: cruise }];
  const feet = distancesAlong(verticesOf(overlay)).map((at) => altitudeOn(profile, at));
  return toOverlayAltitudes(overlay, feet, profile);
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
  const cruiseByRoute = new Map(routes.map((entry) => [entry, reachableCruise(entry, cruiseOf(entry.id))]));
  for (const [{ id, route }, cruise] of cruiseByRoute) {
    for (const procedure of [route.sidProcedure, route.starProcedure]) {
      if (!procedure) continue;
      all.add(procedure);
      // For the sequences that no route uses, when the procedure is also checked in the sidebar.
      cruiseByProcedure.set(procedureKey(procedure), cruiseOf(id));
    }
    for (const overlay of routeProcedures(route).flatMap(buildProcedureOverlays)) {
      cruiseByOverlay.set(overlay.id, cruise);
    }
  }

  const altitudes = new Map<Overlay, OverlayAltitudes>();
  for (const procedure of all) {
    const cruise = cruiseByProcedure.get(procedureKey(procedure)) ?? defaultCruise;
    const cruises = buildProcedureOverlays(procedure).map((o) => cruiseByOverlay.get(o.id) ?? cruise);
    cachedProcedureAltitudes(procedure, cruises).forEach((value, overlay) => altitudes.set(overlay, value));
  }
  cruiseByRoute.forEach((cruise, entry) => {
    altitudes.set(buildRouteOverlay(entry), routeAltitudes(entry, cruise, altitudes));
  });
  return altitudes;
};
