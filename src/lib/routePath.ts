import { DESCENT_FT_PER_NM, OverlayAltitudes, partOf } from '~/lib/altitudeProfile';
import { continuousLon, distanceBetween, EARTH_RADIUS_NM, mercatorY, pointBetween } from '~/lib/mapGeometry';
import { buildProcedureOverlays, buildRouteOverlay, Overlay, routeProcedures } from '~/lib/overlay';
import { isRunwayTransition } from '~/lib/routeFilter';
import { Coord, DisplayedRoute, Route } from '~/lib/routeTypes';
import { rhumbBearing, rhumbDistance, rhumbPointBetween, Stretch } from '~/lib/sideView';
import { Procedure, Sequence } from '~/lib/types';
import { clamp } from '~/lib/utils';

/**
 * One line from the departure to the end of a route, for the side view: the lines on the map, with their
 * 3D altitudes. A route has several lines, and its SID and STAR one for each runway.
 */

/** The runways of a route: what is chosen, or what there is to choose from. By transition, such as `RW28B`. */
export interface RouteRunways<T> {
  departure: T;
  arrival: T;
}

export interface PathPoint {
  coord: [number, number];
  feet: number;
  /** Whether the line to this point is dashed: radar vectors, so the way isn't known. */
  dashed: boolean;
  /** The name of the fix or airport here. */
  name?: string;
  /** A published leg ends here in radar vectors. */
  isVectorTip?: boolean;
  /** NM from the start. */
  at: number;
}

/** The straight line between two points with different positions. */
interface PathLeg extends Stretch {
  length: number;
  end: Coord;
}

export interface RoutePath {
  /** Two points can be at the same place, where sequences publish different altitudes. */
  points: PathPoint[];
  legs: PathLeg[];
  /** NM. */
  length: number;
  /** Feet. */
  highest: number;
}

type DraftPoint = Omit<PathPoint, 'at'>;

const NM_AT_SAME_PLACE = 0.05;
/** Altitudes are calculated in whole feet where sequences meet. */
const FEET_AT_SAME_ALTITUDE = 1;

const nmBetween = (a: [number, number], b: [number, number]) => distanceBetween(a[1], a[0], b[1], b[0]);
const isSamePlace = (a: DraftPoint, b: DraftPoint) => nmBetween(a.coord, b.coord) < NM_AT_SAME_PLACE;

const runwaysIn = (procedure: Procedure | null): string[] =>
  (procedure?.sequences ?? []).flatMap(({ transition }) =>
    transition && isRunwayTransition(transition) ? [transition] : [],
  );

/** The runways that the SID and STAR of a route are published for. */
export const routeRunways = ({ sidProcedure, starProcedure }: Route): RouteRunways<string[]> => ({
  departure: runwaysIn(sidProcedure),
  arrival: runwaysIn(starProcedure),
});

/** Adds a line. It is dashed where it doesn't start at the end of the path. */
const append = (path: DraftPoint[], line: DraftPoint[]): DraftPoint[] => {
  const last = path[path.length - 1];
  const [first, ...rest] = line;
  if (!last || !first) return [...path, ...line];
  if (!isSamePlace(last, first)) return [...path, { ...first, dashed: true }, ...rest];
  // The route calls the end of a vector a fix too, but it has no name.
  const joined = { ...last, name: last.isVectorTip ? undefined : (last.name ?? first.name) };
  const isLevel = Math.abs(last.feet - first.feet) < FEET_AT_SAME_ALTITUDE;
  return [...path.slice(0, -1), joined, ...(isLevel ? [] : [{ ...first, name: undefined, dashed: false }]), ...rest];
};

/** All lines of an overlay, or its only fix. */
const pointsOf = (overlay: Overlay, altitudes: OverlayAltitudes): DraftPoint[] => {
  const { lineSegments, fixVertices, arrowFeatures } = overlay;
  // The points of the lines have the same coordinate objects as the vertices.
  const names = new Map(lineSegments.flatMap((s) => s.vertices).map(({ coord, name }) => [coord, name]));
  const tips = arrowFeatures.map(({ geometry }) => geometry.coordinates[1]);
  const isTip = ([lon, lat]: [number, number]) => tips.some((tip) => tip[0] === lon && tip[1] === lat);
  if (lineSegments.length === 0) {
    return fixVertices.slice(0, 1).map(({ coord, name }) => ({ coord, feet: altitudes.fixes[0], dashed: false, name }));
  }
  return altitudes.lines
    .map((line, i) =>
      line.map(({ coord, feet }, k): DraftPoint => ({
        coord,
        feet,
        dashed: lineSegments[i].dashed,
        name: names.get(coord),
        isVectorTip: k === line.length - 1 && isTip(coord),
      })),
    )
    .reduce(append, []);
};

/** One line for each part of the SID or STAR, in the order they are flown. */
const procedureLines = (
  procedure: Procedure,
  altitudes: ReadonlyMap<Overlay, OverlayAltitudes>,
  runway: string | undefined,
): { sequence: Sequence; points: DraftPoint[] }[] => {
  const runways = runwaysIn(procedure);
  const chosen = runway !== undefined && runways.includes(runway) ? runway : runways[0];
  const overlays = buildProcedureOverlays(procedure);
  const lines = procedure.sequences
    .map((sequence, i) => {
      const own = altitudes.get(overlays[i]);
      return { sequence, part: partOf(procedure, sequence), points: own ? pointsOf(overlays[i], own) : [] };
    })
    .filter(({ sequence, part, points }) => points.length > 0 && (part !== 'runway' || sequence.transition === chosen));
  // The only other transition is the one of the route (`routeProcedures`).
  const order = ['runway', 'trunk', 'enroute'] as const;
  return (procedure.kind === 'sid' ? order : order.toReversed()).flatMap((part) =>
    lines.filter((l) => l.part === part),
  );
};

/** Adds the next part of the same SID or STAR. The part before it can go on past the fix where it starts. */
const appendPart = (path: DraftPoint[], part: DraftPoint[]): DraftPoint[] => {
  const join = path.findLastIndex((p) => part[0] && isSamePlace(p, part[0]));
  return append(join < 0 ? path : path.slice(0, join + 1), part);
};

/**
 * Adds a line that starts at the airport to the line from the runway. This is how radar vectors to the
 * first fix are published (SFO4 at KSFO) and drawn. The aircraft is already on its way, so the path goes
 * on to the next point that is further out.
 */
const appendAfterTakeoff = (path: DraftPoint[], line: DraftPoint[]): DraftPoint[] => {
  const [airport, ...rest] = line;
  const last = path[path.length - 1];
  const nextFix = rest.find((p) => p.name);
  // SFO4 from runway 10 passes OSI, where the transition to OSI ends.
  const passed = nextFix ? path.findLastIndex((p) => isSamePlace(p, nextFix)) : -1;
  if (passed >= 0) return append(path.slice(0, passed + 1), rest.slice(rest.indexOf(nextFix!)));
  const flown = nmBetween(airport.coord, last.coord);
  const next = rest.findIndex(
    (p) => p.name || p === rest[rest.length - 1] || nmBetween(airport.coord, p.coord) > flown,
  );
  return append(path, rest.slice(next));
};

const sidPath = (
  sid: Procedure,
  altitudes: ReadonlyMap<Overlay, OverlayAltitudes>,
  runway: string | undefined,
): DraftPoint[] => {
  const lines = procedureLines(sid, altitudes, runway);
  const { airport, airportPosition, elevation = 0 } = sid;
  const path = lines.reduce<DraftPoint[]>(
    (flown, { points }) =>
      flown.length > 0 && points[0].name === airport ? appendAfterTakeoff(flown, points) : appendPart(flown, points),
    [],
  );
  if (path.length === 0) return path;
  const [first, ...rest] = path;
  if (lines[0].sequence.runwayOrigin) return [{ ...first, name: airport }, ...rest];
  // Published from a fix further out (NIMI6 at KOAK from REBAS).
  if (first.name === airport || !airportPosition) return path;
  const { longitude, latitude } = airportPosition;
  return append([{ coord: [longitude, latitude], feet: elevation, dashed: false, name: airport }], path);
};

/** `altitudes`: of this route alone, because routes that share a SID or STAR can have different cruise altitudes. */
export const buildRoutePath = (
  entry: DisplayedRoute,
  altitudes: ReadonlyMap<Overlay, OverlayAltitudes>,
  runways: Partial<RouteRunways<string>>,
): RoutePath => {
  const { route } = entry;
  const procedures = routeProcedures(route);
  const sid = procedures.find((p) => p.kind === 'sid');
  const star = procedures.find((p) => p.kind === 'star');
  const overlay = buildRouteOverlay(entry);
  const enRoute = pointsOf(overlay, altitudes.get(overlay) ?? { lines: [], arrows: [], fixes: [] });

  const departed = sid ? sidPath(sid, altitudes, runways.departure) : [];
  // Without an exit fix, the en-route line starts at the airport.
  const isFromAirport = departed.length > 0 && enRoute[0]?.name === route.departure;
  const toStar = isFromAirport ? appendAfterTakeoff(departed, enRoute) : append(departed, enRoute);
  const arrived = star ? procedureLines(star, altitudes, runways.arrival).map((l) => l.points) : [];
  const path = measured(append(toStar, arrived.reduce(appendPart, [])));
  // Not the vectors at the end of the STAR.
  const points = withoutDescentAfterVector(
    path,
    toStar.findIndex((p) => p.isVectorTip),
  );
  return { ...path, points, highest: Math.max(0, ...points.map((p) => p.feet)) };
};

const coordOf = ([lon, lat]: [number, number]): Coord => ({ lon, lat });
/** Longitudes of a line can be past 180° (see `continuousLon`), those of the sectors can't. */
const withinMap = (lon: number) => lon - 360 * Math.round(lon / 360);

const measured = (draft: DraftPoint[]): Omit<RoutePath, 'highest'> => {
  const points: PathPoint[] = [];
  const legs: PathLeg[] = [];
  for (const point of draft) {
    const previous = points[points.length - 1];
    if (!previous) {
      points.push({ ...point, at: 0 });
      continue;
    }
    const start = { lon: withinMap(previous.coord[0]), lat: previous.coord[1] };
    const end = { lon: continuousLon(point.coord[0], start.lon), lat: point.coord[1] };
    const length = rhumbDistance(start, end);
    if (length > 0) legs.push({ start, end, bearing: rhumbBearing(start, end), at: previous.at, length });
    points.push({ ...point, at: previous.at + length });
  }
  return { points, legs, length: points[points.length - 1]?.at ?? 0 };
};

/**
 * The altitudes after radar vectors count the climb from the airport, without the detour. So the path stays
 * level after the vector (at the point `tip`) until they are higher: GAPP7 at KSFO from runway 10 to OAK has
 * 15,974 ft, then 4,846 ft. On a short route they never are. Then it descends to the highest point after the
 * vector, where the route's own descent starts.
 */
const withoutDescentAfterVector = (path: Omit<RoutePath, 'highest'>, tip: number): PathPoint[] => {
  const { points } = path;
  if (tip < 0 || tip === points.length - 1) return points;
  const { at, feet } = points[tip];
  const higher = points.findIndex((p, i) => i > tip && p.feet >= feet);
  if (higher >= 0) return points.map((p, i) => (i > tip && i < higher ? { ...p, feet } : p));

  const after = points.slice(tip + 1);
  const highest = Math.max(...after.map((p) => p.feet));
  const peakIndex = after.findLastIndex((p) => p.feet > highest - FEET_AT_SAME_ALTITUDE);
  const peak = after[peakIndex];
  // Steeper where there isn't enough distance.
  const rate = Math.max(DESCENT_FT_PER_NM, (feet - peak.feet) / Math.max(peak.at - at, NM_AT_SAME_PLACE));
  const descentAt = peak.at - (feet - peak.feet) / rate;
  const adjusted = after.map((p, i) =>
    i < peakIndex ? { ...p, feet: Math.min(feet, peak.feet + rate * (peak.at - p.at)) } : p,
  );
  const next = adjusted.findIndex((p) => p.at > descentAt);
  const { lon, lat } = pointOnPath(path, descentAt)!;
  const top: PathPoint = { coord: [lon, lat], feet, dashed: adjusted[next]?.dashed ?? false, at: descentAt };
  const isBetween = next >= 0 && descentAt > (adjusted[next - 1]?.at ?? at);
  return [...points.slice(0, tip + 1), ...(isBetween ? adjusted.toSpliced(next, 0, top) : adjusted)];
};

/** The place on the path at a distance from its start. Null when the path has no points. */
export const pointOnPath = ({ legs, points }: Pick<RoutePath, 'legs' | 'points'>, at: number): Coord | null => {
  const leg = legs.find((l) => at <= l.at + l.length) ?? legs[legs.length - 1];
  if (leg) return rhumbPointBetween(leg.start, leg.end, clamp((at - leg.at) / leg.length, 0, 1));
  return points.length > 0 ? coordOf(points[0].coord) : null;
};

/** The altitude (feet) at a distance from the start. */
export const feetOnPath = ({ points }: RoutePath, at: number): number => {
  const next = points.findIndex((p) => p.at >= at);
  if (next < 0) return points[points.length - 1]?.feet ?? 0;
  if (next === 0) return points[0].feet;
  const [a, b] = [points[next - 1], points[next]];
  return a.feet + ((b.feet - a.feet) * (at - a.at)) / (b.at - a.at);
};

/** The lowest and highest altitude (feet) between two distances from the start. Null outside the path. */
export const feetRangeOnPath = (
  path: RoutePath,
  from: number,
  to: number,
): [lowest: number, highest: number] | null => {
  if (to < 0 || from > path.length) return null;
  const feet = [
    feetOnPath(path, from),
    ...path.points.filter((p) => p.at > from && p.at < to).map((p) => p.feet),
    feetOnPath(path, to),
  ];
  return [Math.min(...feet), Math.max(...feet)];
};

/** How much closer another part of the path has to be for a drag to go there, per NM along the path. */
const DRAG_RELUCTANCE = 0.05;
/**
 * In NM. Where the path turns back over itself (RICHY7 at KTVL), both ways are equally close. A drag then
 * goes on to the way back when it comes this close to the turn. The cursor rarely reaches the turn itself.
 */
const DRAG_AHEAD = 0.5;
/** How far a movement has to go back before it counts as turned around, in NM. A hand isn't steady. */
const MIN_TURN_NM = 2;

/** The direction of the movement along the path, and how far it came in that direction. */
export type PathMovement = { direction: 1 | -1; furthest: number };

export const nextMovement = (last: PathMovement, at: number): PathMovement => {
  const ahead = last.direction * (at - last.furthest);
  if (ahead >= 0) return { ...last, furthest: at };
  return ahead < -MIN_TURN_NM ? { direction: last.direction === 1 ? -1 : 1, furthest: at } : last;
};

/**
 * The distance from the start to the place on the path that is closest to a position. With `drag`, where
 * the path comes close to itself, it stays on the part that is being followed, in the same direction.
 */
export const nearestOnPath = ({ legs }: RoutePath, to: Coord, drag?: { from: number; direction: 1 | -1 }): number => {
  const RAD = Math.PI / 180;
  const nmPerRadian = EARTH_RADIUS_NM * Math.cos(to.lat * RAD);
  let best = { at: 0, cost: Infinity };
  for (const { start, end, at, length } of legs) {
    const a = [start.lon * RAD, mercatorY(start.lat)];
    const b = [end.lon * RAD, mercatorY(end.lat)];
    const p = [continuousLon(to.lon, start.lon) * RAD, mercatorY(to.lat)];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy), 0, 1);
    const away = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) * nmPerRadian;
    const closest = at + rhumbDistance(start, coordOf(pointBetween([start.lon, start.lat], [end.lon, end.lat], t)));
    const detour = drag ? Math.abs(closest - (drag.from + drag.direction * DRAG_AHEAD)) : 0;
    const cost = away + DRAG_RELUCTANCE * detour;
    if (cost < best.cost) best = { at: Math.min(closest, at + length), cost };
  }
  return best.at;
};
