import { exactAltitude, NO_LIMITS } from '~/lib/altitude';
import { AltitudeLimits, distanceBetween, LineVertex, pointBetween } from '~/lib/mapGeometry';
import { buildProcedureOverlays, buildRouteOverlay, Overlay, OverlayKind, routeProcedures } from '~/lib/overlay';
import { procedureKey } from '~/lib/procedureGeojson';
import { isRunwayTransition, isTrunkTransition } from '~/lib/routeFilter';
import { DisplayedRoute, Route, RouteFix } from '~/lib/routeTypes';
import { Procedure, ProcedureKind, Sequence } from '~/lib/types';

/**
 * Altitudes for the 3D map and the side view of a route. Kept apart from the overlays, because they depend
 * on the cruise altitude: a new one then only changes data, and the 2D map doesn't need any of this.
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
export const DESCENT_FT_PER_NM = 300;
/** Flown at least between the end of a STAR and the runway. Some STARs end overhead the airport (STINS4 at KSFO). */
const MIN_NM_AFTER_STAR = 10;

/** Identifies a place on a line. Longitudes can be past 180° (see `continuousLon`). */
const positionKey = ([lon, lat]: [number, number]): string =>
  `${(((((lon + 180) % 360) + 360) % 360) - 180).toFixed(3)},${lat.toFixed(3)}`;

/** One altitude for a place, at airports and in approaches: the middle of a range, or else its only limit. */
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

/** The altitudes allowed at a distance (NM). */
interface Restriction {
  at: number;
  lowest: number;
  highest: number;
}

/**
 * The profile of a SID or STAR away from the airport: up at `rate`, as high as `levelOff` and the
 * restrictions allow. A STAR is calculated in this direction too, from its end back. It levels off
 * below a highest altitude, and is steeper than `rate` only where a lowest altitude requires it.
 */
const profileFromAirport = (
  start: ProfilePoint,
  restrictions: Restriction[],
  levelOff: number,
  rate: number,
): Profile => {
  // The altitude never goes down again, so the highest altitudes further on count too.
  const highest = restrictions.map(({ lowest }, i) =>
    Math.max(lowest, Math.min(levelOff, ...restrictions.slice(i).map((r) => r.highest))),
  );
  /** The start, and then one point per restriction. */
  const points: Profile = [start];
  /** The last point that is as high as allowed. The ones after it can go up when more is needed further on. */
  let fixed = 0;
  restrictions.forEach(({ at, lowest }, i) => {
    const reached = points[i].feet + rate * (at - points[i].at);
    const target = i + 1;
    points.push({ at, feet: Math.max(lowest, Math.min(reached, highest[i])) });
    if (reached >= highest[i]) fixed = target;
    if (reached >= lowest) return;
    // Too steep for `rate`: straight up from the last fixed point, by way of the highest altitudes in between.
    while (fixed < target) {
      const from = points[fixed];
      let next = target;
      const slopeTo = (point: ProfilePoint) => (point.feet - from.feet) / (point.at - from.at);
      for (let k = fixed + 1; k < target; k++) {
        const limit = { at: points[k].at, feet: highest[k - 1] };
        if (limit.at > from.at && slopeTo(limit) < slopeTo(points[next])) {
          points[k] = limit;
          next = k;
        }
      }
      for (let k = fixed + 1; k < next; k++) {
        if (points[k].at > from.at) points[k].feet = from.feet + slopeTo(points[next]) * (points[k].at - from.at);
      }
      fixed = next;
    }
  });

  const profile: Profile = [];
  points.forEach((point, i) => {
    const previous = points[i - 1];
    if (previous && point.feet > previous.feet) {
      const top = previous.at + (point.feet - previous.feet) / rate;
      if (top < point.at) profile.push({ at: top, feet: point.feet });
    }
    // The start is only a guess when there is a restriction at the same place.
    if (points[i + 1]?.at !== point.at) profile.push(point);
  });
  const last = points[points.length - 1];
  if (last.feet < levelOff) profile.push({ at: last.at + (levelOff - last.feet) / rate, feet: levelOff });
  return profile;
};

export type SequencePart = 'runway' | 'trunk' | 'enroute';

export const partOf = ({ identifier }: Procedure, { transition }: Sequence): SequencePart => {
  if (isTrunkTransition(transition, identifier)) return 'trunk';
  return isRunwayTransition(transition) ? 'runway' : 'enroute';
};

/**
 * The order in which the sequences get their altitudes. The first ones decide where they meet the
 * others. SIDs and STARs from the airport out. The trunk of an approach has most of its altitudes.
 */
const partOrder = (kind: ProcedureKind): SequencePart[] =>
  kind === 'app' ? ['trunk', 'enroute', 'runway'] : ['runway', 'trunk', 'enroute'];

/** The altitudes that both allow, or the first when there are none. */
const bothLimits = (a: AltitudeLimits, b: AltitudeLimits): AltitudeLimits => {
  const min = Math.max(a.min ?? -Infinity, b.min ?? -Infinity);
  const max = Math.min(a.max ?? Infinity, b.max ?? Infinity);
  if (min > max) return a;
  return { min: Number.isFinite(min) ? min : null, max: Number.isFinite(max) ? max : null };
};

/** How a sequence is flown. */
interface Flight {
  /** As filed. Published lowest altitudes above it don't count. */
  cruise: number;
  /** Where it levels off: the cruise altitude, or less on a route that is too short for it. */
  levelOff: number;
  /** Where the en-route line of a short route joins, and the altitude it can have there. */
  routeEnd?: { key: string; feet: number };
}

interface SequenceItem extends Flight {
  overlay: Overlay;
  vertices: LineVertex[];
  distances: number[];
  /**
   * Published, but no lowest altitude above cruise. In an approach, "at or above" is used as the exact
   * altitude, because that is normally flown.
   */
  limits: AltitudeLimits[];
  /** Per vertex, its position when this is where the other sequences join. */
  joins: (string | null)[];
  part: SequencePart;
  startsAtRunway: boolean;
}

const sequenceItem = (procedure: Procedure, overlay: Overlay, sequence: Sequence, flight: Flight): SequenceItem => {
  const vertices = verticesOf(overlay);
  const keys = vertices.map((v) => positionKey(v.coord));
  return {
    ...flight,
    overlay,
    vertices,
    distances: distancesAlong(vertices),
    limits: vertices.map((vertex) => {
      const { min, max } = vertex.altitude ?? NO_LIMITS;
      if (procedure.kind !== 'app') return { min: min === null ? null : Math.min(min, flight.cruise), max };
      const exact = knownAltitude(vertex);
      return exact === null ? NO_LIMITS : exactAltitude(exact);
    }),
    // At the last pass of a SID, and the first pass of a STAR or approach (see `altitudesByPosition`).
    joins: keys.map((key, i) => {
      const pass = procedure.kind === 'sid' ? keys.lastIndexOf(key) : keys.indexOf(key);
      return pass === i ? key : null;
    }),
    part: partOf(procedure, sequence),
    startsAtRunway: Boolean(sequence.runwayOrigin),
  };
};

/** Where sequences meet: what they publish there, and later the altitude that they get. */
interface Join {
  limits: AltitudeLimits;
  feet: number | null;
}

const sequenceProfile = (
  { kind, elevation = 0, airportPosition }: Procedure,
  { vertices, distances, levelOff, startsAtRunway }: SequenceItem,
  allowed: AltitudeLimits[],
): Profile => {
  const restrictions = allowed.flatMap(({ min, max }, i): Restriction[] =>
    min === null && max === null ? [] : [{ at: distances[i], lowest: min ?? -Infinity, highest: max ?? Infinity }],
  );

  if (kind === 'app') {
    // Exact altitudes, or only a highest one where sequences meet at a fix without a published altitude.
    return restrictions.length > 0
      ? restrictions.map(({ at, lowest, highest }) => ({ at, feet: Number.isFinite(lowest) ? lowest : highest }))
      : [{ at: 0, feet: elevation }];
  }

  const nmFromAirport = (vertex: LineVertex | undefined): number | null => {
    if (!vertex || !airportPosition) return null;
    const [lon, lat] = vertex.coord;
    return distanceBetween(lat, lon, airportPosition.latitude, airportPosition.longitude);
  };
  if (kind === 'sid') {
    // Without a runway, the line starts further out, after vectors (NUEVO9 at KOAK: 33 NM).
    const flown = startsAtRunway ? 0 : (nmFromAirport(vertices[0]) ?? 0);
    return profileFromAirport({ at: -flown, feet: elevation }, restrictions, levelOff, CLIMB_FT_PER_NM);
  }

  // From the end of the STAR back, with the airport as the start. Without its position, the end is as
  // high as the restrictions allow.
  const length = distances[distances.length - 1] ?? 0;
  const direct = nmFromAirport(vertices[vertices.length - 1]);
  const nmToAirport = direct === null ? levelOff / DESCENT_FT_PER_NM : Math.max(MIN_NM_AFTER_STAR, direct);
  const fromEnd = restrictions.map((r) => ({ ...r, at: length - r.at })).reverse();
  const profile = profileFromAirport({ at: -nmToAirport, feet: elevation }, fromEnd, levelOff, DESCENT_FT_PER_NM)
    .map((p) => ({ at: length - p.at, feet: p.feet }))
    .reverse();

  // On radar vectors after the last fix, the altitude of that fix is kept until ATC gives a lower one.
  const lastFix = distances[vertices.findLastIndex((v) => v.altitude)] ?? length;
  return [...profile.filter((p) => p.at < lastFix), { at: lastFix, feet: altitudeOn(profile, lastFix) }];
};

/**
 * On a short route, a published altitude can be above what the route reaches before the STAR. Then the
 * climb continues on the STAR. In the same way, the descent can start on the SID. `feet`: the altitudes
 * of the profile at the vertices.
 */
const joinRoute = (
  kind: ProcedureKind,
  { distances, limits, joins, routeEnd }: SequenceItem,
  profile: Profile,
  feet: number[],
  isShared: (key: string) => boolean,
): Profile => {
  const end = routeEnd ? joins.indexOf(routeEnd.key) : -1;
  if (!routeEnd || end < 0 || routeEnd.feet >= feet[end]) return profile;
  const start = Math.max(routeEnd.feet, limits[end].min ?? 0);
  /** The distance from the join, along the rest of the sequence. */
  const distance = (at: number) => Math.max(0, kind === 'sid' ? distances[end] - at : at - distances[end]);

  // Steeper when it has to be for a published altitude, or to meet the other sequences.
  const rate = distances.reduce(
    (steepest, at, i) => {
      const required = isShared(joins[i] ?? '') ? feet[i] : (limits[i].min ?? 0);
      return distance(at) > MIN_POINT_DISTANCE_NM ? Math.max(steepest, (required - start) / distance(at)) : steepest;
    },
    kind === 'sid' ? DESCENT_FT_PER_NM : CLIMB_FT_PER_NM,
  );
  /** How far the profile is above the altitude that the route can have there. */
  const excess = ({ at, feet: height }: ProfilePoint) => height - (start + rate * distance(at));
  const points = [...profile, { at: distances[end], feet: feet[end] }].sort((a, b) => a.at - b.at);
  return points.flatMap((point, i) => {
    const lowered = { at: point.at, feet: point.feet - Math.max(0, excess(point)) };
    const previous = points[i - 1];
    if (!previous || excess(previous) > 0 === excess(point) > 0) return [lowered];
    const fraction = excess(previous) / (excess(previous) - excess(point));
    const at = previous.at + fraction * (point.at - previous.at);
    return [{ at, feet: previous.feet + fraction * (point.feet - previous.feet) }, lowered];
  });
};

/**
 * The altitudes of all sequences of a procedure, each with its own cruise altitude. Where
 * sequences meet, they get the same altitude: the lowest that the sequences of the first part reach
 * there, unless they publish different ones.
 */
const procedureAltitudes = (procedure: Procedure, flights: Flight[]): Map<Overlay, OverlayAltitudes> => {
  const sequences = buildProcedureOverlays(procedure).map((overlay, i) =>
    sequenceItem(procedure, overlay, procedure.sequences[i], flights[i]),
  );
  const order = partOrder(procedure.kind);
  const inOrder = order.flatMap((part) => sequences.filter((s) => s.part === part));

  const joinAt = new Map<string, Join>();
  const seen = new Set<string>();
  for (const { vertices, limits, joins } of inOrder) {
    joins.forEach((key, i) => {
      if (key === null || !vertices[i].altitude) return;
      const join = joinAt.get(key);
      joinAt.set(key, { limits: join ? bothLimits(join.limits, limits[i]) : limits[i], feet: null });
      if (join) seen.add(key);
    });
  }
  for (const key of joinAt.keys()) if (!seen.has(key)) joinAt.delete(key);

  const allowedAt = ({ limits, joins, cruise }: SequenceItem): AltitudeLimits[] =>
    limits.map((own, i) => {
      const join = joinAt.get(joins[i] ?? '');
      if (!join) return own;
      if (join.feet !== null) return bothLimits(own, exactAltitude(join.feet));
      // The other sequences can have a higher cruise altitude (transitions that the route doesn't use).
      const { min, max } = join.limits;
      return bothLimits(own, { min: min === null || procedure.kind === 'app' ? min : Math.min(min, cruise), max });
    });

  // A SID doesn't go down again, and a STAR not up. So where sequences meet, the highest altitudes
  // further from the airport count too, and the lowest ones closer to it.
  const passOn = (sequence: SequenceItem, side: 'min' | 'max') => {
    const allowed = allowedAt(sequence);
    const path = sequence.joins.map((key, i) => ({ join: joinAt.get(key ?? ''), limit: allowed[i][side] }));
    if ((procedure.kind === 'sid') === (side === 'max')) path.reverse();
    let passed: number | null = null;
    for (const { join, limit } of path) {
      if (limit !== null) passed = passed === null ? limit : Math[side === 'max' ? 'min' : 'max'](passed, limit);
      if (join) join.limits = bothLimits(join.limits, { ...NO_LIMITS, [side]: passed });
    }
  };
  if (procedure.kind !== 'app') {
    [...inOrder].reverse().forEach((sequence) => passOn(sequence, 'max'));
    inOrder.forEach((sequence) => passOn(sequence, 'min'));
  }

  const solve = (sequence: SequenceItem) => {
    const allowed = allowedAt(sequence);
    const profile = sequenceProfile(procedure, sequence, allowed);
    // In an approach, a line can have two altitudes at the same place (a procedure turn at APIME, KRNO I35L).
    const feet = sequence.distances.map(
      (at, i) => (procedure.kind === 'app' && allowed[i].min) || altitudeOn(profile, at),
    );
    return { profile, feet };
  };

  // A single fix doesn't reach an altitude by itself, so it comes last and takes the one of the others.
  const hasLine = ({ overlay }: SequenceItem) => overlay.lineSegments.length > 0;
  for (const part of order) {
    const ofPart = sequences.filter((s) => s.part === part && hasLine(s));
    const lowest = new Map<string, number>();
    // A lower altitude at one join can lower the next one too, so repeat until nothing changes.
    for (let changed = true; changed;) {
      changed = false;
      for (const sequence of ofPart) {
        const { feet } = solve(sequence);
        sequence.joins.forEach((key, i) => {
          const join = joinAt.get(key ?? '');
          // Whole feet, like the published altitudes: 8,999.99 would conflict with "at or above 9,000".
          const reached = Math.round(feet[i]);
          if (key === null || !join || join.feet !== null || reached >= (lowest.get(key) ?? Infinity)) return;
          lowest.set(key, reached);
          join.limits = bothLimits(join.limits, { min: null, max: reached });
          changed = true;
        });
      }
    }
    lowest.forEach((feet, key) => joinAt.set(key, { ...joinAt.get(key)!, feet }));
  }
  return new Map(
    sequences.map((sequence) => {
      const { feet, profile } = solve(sequence);
      if (!sequence.routeEnd) return [sequence.overlay, toOverlayAltitudes(sequence.overlay, feet, profile)];
      const joined = joinRoute(procedure.kind, sequence, profile, feet, (key) => joinAt.has(key));
      const joinedFeet = sequence.distances.map((at) => altitudeOn(joined, at));
      return [sequence.overlay, toOverlayAltitudes(sequence.overlay, joinedFeet, joined)];
    }),
  );
};

/** The last result per procedure, so that a change elsewhere on the map doesn't set the same data again. */
const procedureCache = new WeakMap<Procedure, { key: string; altitudes: Map<Overlay, OverlayAltitudes> }>();

const cachedProcedureAltitudes = (procedure: Procedure, flights: Flight[]): Map<Overlay, OverlayAltitudes> => {
  const key = JSON.stringify(flights);
  const cached = procedureCache.get(procedure);
  if (cached?.key === key) return cached.altitudes;
  const altitudes = procedureAltitudes(procedure, flights);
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
  for (const overlay of routeProcedures(route)
    .filter((p) => p.kind === kind)
    .flatMap(buildProcedureOverlays)) {
    const own = altitudes.get(overlay);
    if (!own) continue;
    const { lines, fixes } = own;
    // Some SIDs end at a fix without a line to it, after radar vectors (EDGGE1 at KTVL).
    const points =
      lines.length > 0 ? lines.flat() : overlay.fixVertices.map(({ coord }, i) => ({ coord, feet: fixes[i] }));
    feet =
      altitudesByPosition(
        kind,
        points,
        points.map((p) => p.feet),
      ).get(key) ?? feet;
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
 * How the SID and STAR of a route are flown. On a route that is too short for its cruise altitude, they
 * level off at what the SID can reach before the descent has to start, and the STAR before the climb
 * has ended (KSFO to KRNO, `TRUKN2 ORRCA ORRCA1`).
 */
const routeFlights = (entry: DisplayedRoute, cruise: number): { sid: Flight; star: Flight } => {
  const { sidProcedure, starProcedure, sidExitFix, starEntryFix } = entry.route;
  const altitudes = new Map<Overlay, OverlayAltitudes>();
  for (const procedure of [sidProcedure, starProcedure]) {
    if (!procedure) continue;
    const flights = procedure.sequences.map(() => ({ cruise, levelOff: cruise }));
    procedureAltitudes(procedure, flights).forEach((v, overlay) => altitudes.set(overlay, v));
  }
  const { from, to } = routeEnds(entry, altitudes);
  if (!from || !to) return { sid: { cruise, levelOff: cruise }, star: { cruise, levelOff: cruise } };
  const afterClimb = from.feet + CLIMB_FT_PER_NM * to.at;
  const beforeDescent = to.feet + DESCENT_FT_PER_NM * to.at;
  const levelOff = Math.min(cruise, afterClimb, beforeDescent);
  const endAt = (fix: RouteFix | null, feet: number) => fix && { key: positionKey([fix.lon, fix.lat]), feet };
  return {
    sid: { cruise, levelOff, routeEnd: endAt(sidExitFix, beforeDescent) ?? undefined },
    star: { cruise, levelOff, routeEnd: endAt(starEntryFix, afterClimb) ?? undefined },
  };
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
 * The cruise altitude of each sequence. Without a route, nothing is filed. So the default cruise altitude
 * doesn't lower the altitudes that are published for the fixes of a sequence, and of the runways and the
 * trunk before or after it. Those of fixes that only other transitions pass don't count: on HOOVR8
 * (KLAS), only the transition to BAVPE has to be at FL180.
 */
const cruisesWithoutRoute = (procedure: Procedure, defaultCruise: number): number[] => {
  const vertices = buildProcedureOverlays(procedure).map(verticesOf);
  if (!vertices.flat().some((v) => (v.altitude?.min ?? 0) > defaultCruise)) return vertices.map(() => defaultCruise);

  const keys = vertices.map((own) => own.map((v) => positionKey(v.coord)));
  /** Per position, the highest "at or above" of all sequences. */
  const lowestAt = new Map<string, number>();
  vertices.forEach((own, i) =>
    own.forEach(({ altitude }, k) => {
      const key = keys[i][k];
      lowestAt.set(key, Math.max(lowestAt.get(key) ?? 0, altitude?.min ?? 0));
    }),
  );
  const cruiseFor = (passed: string[]) => Math.max(defaultCruise, ...passed.map((key) => lowestAt.get(key) ?? 0));
  const shared = cruiseFor(keys.filter((_, i) => partOf(procedure, procedure.sequences[i]) !== 'enroute').flat());
  return keys.map((own) => Math.max(shared, cruiseFor(own)));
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
  const flightByOverlay = new Map<string, Flight>();
  const all = new Set(procedures);
  for (const entry of routes) {
    const cruise = cruiseOf(entry.id);
    const flights = routeFlights(entry, cruise);
    for (const procedure of [entry.route.sidProcedure, entry.route.starProcedure]) {
      if (!procedure) continue;
      all.add(procedure);
      // For the sequences that no route uses, when the procedure is also checked in the sidebar.
      cruiseByProcedure.set(procedureKey(procedure), cruise);
    }
    for (const overlay of routeProcedures(entry.route).flatMap(buildProcedureOverlays)) {
      flightByOverlay.set(overlay.id, overlay.kind === 'sid' ? flights.sid : flights.star);
    }
  }

  const altitudes = new Map<Overlay, OverlayAltitudes>();
  for (const procedure of all) {
    const filed = cruiseByProcedure.get(procedureKey(procedure));
    const cruises = filed === undefined ? cruisesWithoutRoute(procedure, defaultCruise) : [];
    const flights = buildProcedureOverlays(procedure).map((overlay, i): Flight => {
      const cruise = filed ?? cruises[i];
      return flightByOverlay.get(overlay.id) ?? { cruise, levelOff: cruise };
    });
    cachedProcedureAltitudes(procedure, flights).forEach((value, overlay) => altitudes.set(overlay, value));
  }
  for (const entry of routes) {
    altitudes.set(buildRouteOverlay(entry), routeAltitudes(entry, cruiseOf(entry.id), altitudes));
  }
  return altitudes;
};
