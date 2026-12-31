import { distanceBetween, mercatorY, pointBetween } from '~/lib/mapGeometry';
import { ElevatedPoint } from '~/lib/altitudeProfile';
import { SectorPolygon } from '~/lib/altitudeView';
import { mergeAltitudeBands } from '~/lib/sectorCombinations';

/** Which parts of a 3D line are inside the sectors on the map. */

type Position = [number, number];

/** A sector polygon in Mercator, where its edges and the lines on the map are straight. */
export interface SectorVolume {
  rings: Position[][];
  min: Position;
  max: Position;
  /** Hundreds of feet. */
  minAlt: number;
  maxAlt: number;
}

/** Limits belong to the sector: a line at FL190 is inside a sector up to FL190. */
const TOLERANCE_FT = 1;
/**
 * The outlines of neighboring sectors don't meet exactly. Along the procedures of nine airports, with all
 * sectors checked, such gaps are up to 0.27 NM long, and the real ones more than 1 NM.
 */
const MIN_GAP_NM = 0.5;

export const sectorVolumes = (polygons: SectorPolygon[]): SectorVolume[] =>
  polygons.map(({ rings, minAlt, maxAlt }) => {
    const projected = rings.map((ring) => ring.map(([lon, lat]): Position => [lon, mercatorY(lat)]));
    const [xs, ys] = [0, 1].map((axis) => projected[0].map((p) => p[axis]));
    return {
      rings: projected,
      min: [Math.min(...xs), Math.min(...ys)],
      max: [Math.max(...xs), Math.max(...ys)],
      minAlt,
      maxAlt,
    };
  });

/** Longitudes on a line can be past 180° (see `continuousLon`), those of the sectors can't. */
const project = ([lon, lat]: Position, turns: number): Position => [lon - 360 * turns, mercatorY(lat)];

/** Whether a horizontal ray from the position crosses the rings an odd number of times. */
const covers = ({ rings }: SectorVolume, [x, y]: Position): boolean =>
  rings
    .flatMap((ring) => ring.slice(1).map((b, i): [Position, Position] => [ring[i], b]))
    .filter(([a, b]) => a[1] > y !== b[1] > y && x < a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1])).length %
    2 ===
  1;

/** Bands that meet are one: there is no gap between a sector up to FL190 and one from FL200. */
const isInside = (volumes: SectorVolume[], position: Position, feet: number): boolean =>
  mergeAltitudeBands(volumes.filter((v) => covers(v, position))).some(
    ({ minAlt, maxAlt }) => feet >= 100 * minAlt - TOLERANCE_FT && feet <= 100 * maxAlt + TOLERANCE_FT,
  );

export const isPointInside = ({ coord, feet }: ElevatedPoint, volumes: SectorVolume[]): boolean =>
  isInside(volumes, project(coord, Math.round(coord[0] / 360)), feet);

/** How far along the line from `a` to `b` it crosses the edge from `c` to `d`, as a fraction. */
const crossing = (a: Position, b: Position, c: Position, d: Position): number | null => {
  const [rx, ry, sx, sy] = [b[0] - a[0], b[1] - a[1], d[0] - c[0], d[1] - c[1]];
  const cross = rx * sy - ry * sx;
  if (cross === 0) return null;
  const [qx, qy] = [c[0] - a[0], c[1] - a[1]];
  const onEdge = (qx * ry - qy * rx) / cross;
  return onEdge >= 0 && onEdge <= 1 ? (qx * sy - qy * sx) / cross : null;
};

export interface LinePiece {
  points: [ElevatedPoint, ElevatedPoint];
  inside: boolean;
}

/** Cuts the straight line between two points where it enters or leaves the sectors. */
const cutAtSectors = (from: ElevatedPoint, to: ElevatedPoint, volumes: SectorVolume[]): LinePiece[] => {
  const turns = Math.round((from.coord[0] + to.coord[0]) / 720);
  const [a, b] = [project(from.coord, turns), project(to.coord, turns)];
  const near = volumes.filter(({ min, max }) =>
    [0, 1].every((axis) => Math.min(a[axis], b[axis]) <= max[axis] && Math.max(a[axis], b[axis]) >= min[axis]),
  );
  if (near.length === 0) return [{ points: [from, to], inside: false }];

  const climb = to.feet - from.feet;
  const cuts = near.flatMap(({ rings, minAlt, maxAlt }) => [
    ...rings.flatMap((ring) => ring.slice(1).map((d, i) => crossing(a, b, ring[i], d))),
    ...(climb === 0 ? [] : [minAlt, maxAlt].map((alt) => (100 * alt - from.feet) / climb)),
  ]);
  const stops = [0, ...cuts.filter((t): t is number => t !== null && t > 0 && t < 1).sort((p, q) => p - q), 1];

  const parts: { end: number; inside: boolean }[] = [];
  stops.slice(1).forEach((end, i) => {
    if (end === stops[i]) return;
    const middle = (stops[i] + end) / 2;
    const position: Position = [a[0] + (b[0] - a[0]) * middle, a[1] + (b[1] - a[1]) * middle];
    const inside = isInside(near, position, from.feet + climb * middle);
    const previous = parts[parts.length - 1];
    if (previous?.inside === inside) previous.end = end;
    else parts.push({ end, inside });
  });
  const pointAt = (t: number): ElevatedPoint =>
    t === 0 ? from : t === 1 ? to : { coord: pointBetween(from.coord, to.coord, t), feet: from.feet + climb * t };
  return parts.map(({ end, inside }, i) => ({ points: [pointAt(parts[i - 1]?.end ?? 0), pointAt(end)], inside }));
};

const lengthNm = ({ points: [a, b] }: LinePiece): number =>
  distanceBetween(a.coord[1], a.coord[0], b.coord[1], b.coord[0]);

/** The pieces of a line, cut at its points and where it enters or leaves the sectors. */
export const cutLineAtSectors = (points: ElevatedPoint[], volumes: SectorVolume[]): LinePiece[] => {
  const pieces = points.slice(1).flatMap((point, i) => cutAtSectors(points[i], point, volumes));
  /** The pieces outside since the line left the sectors. */
  let gap: LinePiece[] = [];
  let hasBeenInside = false;
  for (const piece of pieces) {
    if (!piece.inside) {
      gap.push(piece);
      continue;
    }
    if (hasBeenInside && gap.reduce((nm, p) => nm + lengthNm(p), 0) < MIN_GAP_NM) gap.forEach((p) => (p.inside = true));
    gap = [];
    hasBeenInside = true;
  }
  return pieces;
};
