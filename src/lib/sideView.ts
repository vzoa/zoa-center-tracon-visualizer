import { SectorPolygon } from '~/lib/altitudeView';
import { EARTH_RADIUS_NM, mercatorY } from '~/lib/mapGeometry';
import { aboveTracon } from '~/lib/popupRows';
import { Coord } from '~/lib/routeTypes';
import { compareSectorNames, mergeAltitudeBands } from '~/lib/sectorCombinations';
import { clamp } from '~/lib/utils';

/**
 * The side view: a vertical cut through the sectors, seen from the side.
 *
 * The cut follows a straight line on the map (constant bearing), like the edges of the sectors. So it
 * goes through exactly the sectors that the line on the map goes through. The side view of a route bends
 * with it: it is a cut along each of its legs (see `lib/routePath.ts`).
 */

/** The cut goes through `point`, at a right angle to the direction in which the user looks. */
export interface Cut {
  point: Coord;
  /** Looking direction in degrees true. */
  heading: number;
}

const RAD = Math.PI / 180;
/** Far from any sector, and the map projection has no poles. */
const MAX_LATITUDE = 80;

/**
 * How much shorter the way between two latitudes (in radians) is than on the map, where distances grow
 * toward the poles.
 */
const shrinkage = (fromLat: number, toLat: number): number => {
  const onMap = mercatorY(toLat / RAD) - mercatorY(fromLat / RAD);
  return Math.abs(onMap) > 1e-9 ? (toLat - fromLat) / onMap : Math.cos(fromLat);
};

/** The point at a distance in a constant direction: on a straight line on the map, unlike `destinationPoint`. */
export const rhumbPoint = ({ lat, lon }: Coord, bearing: number, nm: number): Coord => {
  const angle = nm / EARTH_RADIUS_NM;
  const limit = MAX_LATITUDE * RAD;
  const toLat = Math.max(-limit, Math.min(limit, lat * RAD + angle * Math.cos(bearing * RAD)));
  const turn = (angle * Math.sin(bearing * RAD)) / shrinkage(lat * RAD, toLat);
  return { lat: toLat / RAD, lon: lon + turn / RAD };
};

/** The point at a fraction of the distance from one point to another, on the straight line on the map. */
export const rhumbPointBetween = (from: Coord, to: Coord, fraction: number): Coord => {
  const lat = from.lat + (to.lat - from.lat) * fraction;
  const onMap = mercatorY(to.lat) - mercatorY(from.lat);
  const along = Math.abs(onMap) > 1e-9 ? (mercatorY(lat) - mercatorY(from.lat)) / onMap : fraction;
  return { lat, lon: from.lon + (to.lon - from.lon) * along };
};

/** The direction of the straight line on the map from one point to another, in degrees true. */
export const rhumbBearing = (from: Coord, to: Coord): number =>
  normalizeHeading(Math.atan2((to.lon - from.lon) * RAD, mercatorY(to.lat) - mercatorY(from.lat)) / RAD);

/** The length in NM of the straight line on the map between two points. */
export const rhumbDistance = (from: Coord, to: Coord): number => {
  const onMap = Math.hypot((to.lon - from.lon) * RAD, mercatorY(to.lat) - mercatorY(from.lat));
  return onMap * EARTH_RADIUS_NM * shrinkage(from.lat * RAD, to.lat * RAD);
};

export const normalizeHeading = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** The direction along the cut, from left to right for the user. */
const rightOf = (cut: Cut): number => cut.heading + 90;

/** The point on the cut at a distance from its point, right positive. */
export const pointOnCut = (cut: Cut, nm: number): Coord => rhumbPoint(cut.point, rightOf(cut), nm);

export const moveForward = (cut: Cut, nm: number): Cut => ({ ...cut, point: rhumbPoint(cut.point, cut.heading, nm) });
/** Slides along the cut, so what it goes through stays the same. */
export const moveRight = (cut: Cut, nm: number): Cut => ({ ...cut, point: pointOnCut(cut, nm) });
export const turnRight = (cut: Cut, degrees: number): Cut => ({
  ...cut,
  heading: normalizeHeading(cut.heading + degrees),
});

/** A straight piece of the side view, which is also straight on the map. */
export interface Stretch {
  start: Coord;
  /** Degrees true. */
  bearing: number;
  /** Where `start` is on the horizontal axis of the side view, in NM. */
  at: number;
  /** NM. Without it, the stretch has no ends, also not at `start`. */
  length?: number;
}

/** The whole cut. Its point is at 0 on the axis, right of it is positive. */
export const stretchOf = (cut: Cut): Stretch => ({ start: cut.point, bearing: rightOf(cut), at: 0 });

/** A sector polygon on the map (Mercator, in radians). */
export interface ProjectedPolygon {
  polygon: SectorPolygon;
  rings: [x: number, y: number][][];
}

export const projectPolygons = (polygons: readonly SectorPolygon[]): ProjectedPolygon[] =>
  polygons.map((polygon) => ({
    polygon,
    rings: polygon.rings.map((ring) => ring.map(([lon, lat]) => [lon * RAD, mercatorY(lat)])),
  }));

/** Where the side view goes through a polygon, in NM on its horizontal axis. */
interface Span {
  polygon: SectorPolygon;
  from: number;
  to: number;
}

function spansOf({ polygon, rings }: ProjectedPolygon, { start, bearing, at, length }: Stretch): Span[] {
  const [x0, y0] = [start.lon * RAD, mercatorY(start.lat)];
  const [dx, dy] = [Math.sin(bearing * RAD), Math.cos(bearing * RAD)];
  const crossings: number[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, ay] = ring[i === 0 ? ring.length - 1 : i - 1];
      const [bx, by] = ring[i];
      const sideA = (ax - x0) * dy - (ay - y0) * dx;
      const sideB = (bx - x0) * dy - (by - y0) * dx;
      if (sideA > 0 === sideB > 0) continue;
      const t = sideA / (sideA - sideB);
      crossings.push((ax + (bx - ax) * t - x0) * dx + (ay + (by - ay) * t - y0) * dy);
    }
  }
  const lat0 = start.lat * RAD;
  const toNm = (onMap: number) => onMap * EARTH_RADIUS_NM * shrinkage(lat0, Math.atan(Math.sinh(y0 + onMap * dy)));
  const ends = length === undefined ? [-Infinity, Infinity] : [0, length];
  const sorted = crossings.sort((a, b) => a - b).map((onMap) => at + clamp(toNm(onMap), ends[0], ends[1]));
  return Array.from({ length: Math.floor(sorted.length / 2) }, (_, i) => ({
    polygon,
    from: sorted[2 * i],
    to: sorted[2 * i + 1],
  })).filter(({ from, to }) => from < to);
}

/** One sector's airspace in the side view. A combined sector is one `owner`. */
export interface SliceBlock {
  owner: string;
  /** NM on the horizontal axis. */
  from: number;
  to: number;
  /** Hundreds of feet. */
  minAlt: number;
  maxAlt: number;
}

/**
 * The outlines of neighboring sectors don't meet exactly. Along random lines and along procedures, nearly
 * all such gaps are shorter than this, and nearly all real ones longer.
 */
const MAX_OUTLINE_GAP_NM = 0.3;

/**
 * Raises the dips in the TRACON's top that come from such gaps. In each of them, a center sector would
 * otherwise reach down to its floor. `tops[i]` is the top between `stops[i]` and `stops[i + 1]`.
 */
function withoutDips(tops: readonly number[], stops: readonly number[]): number[] {
  const filled = [...tops];
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 0; i < filled.length; i++) {
      let left = i - 1;
      while (left >= 0 && filled[left] <= filled[i]) left--;
      let right = i + 1;
      while (right < filled.length && filled[right] <= filled[i]) right++;
      if (left < 0 || right === filled.length || stops[right] - stops[left + 1] > MAX_OUTLINE_GAP_NM) continue;
      filled[i] = Math.min(filled[left], filled[right]);
      changed = true;
    }
  }
  return filled;
}

/**
 * What the side view goes through, over its whole length. `stretches` in the order of the axis.
 *
 * Like in the hover popup, center sectors start at the top of the TRACON airspace below them
 * ({@link aboveTracon}). Pass all of that in `traconAirspace`, also of unchecked sectors. Stacked
 * polygons of one owner are one block where their altitudes meet.
 */
export function sliceBlocks(
  stretches: readonly Stretch[],
  sectors: readonly ProjectedPolygon[],
  traconAirspace: readonly ProjectedPolygon[],
  owners: ReadonlyMap<string, string>,
): SliceBlock[] {
  const spansIn = (polygons: readonly ProjectedPolygon[]) =>
    stretches.flatMap((stretch) => polygons.flatMap((p) => spansOf(p, stretch)));
  const spans = spansIn(sectors);
  const traconSpans = spansIn(traconAirspace);
  const stops = [...new Set([...spans, ...traconSpans].flatMap(({ from, to }) => [from, to]))].sort((a, b) => a - b);
  // Between two stops, the polygons are the same everywhere.
  const middles = stops.slice(1).map((stop, i) => (stops[i] + stop) / 2);
  const isIn = (nm: number) => (span: Span) => span.from < nm && nm < span.to;
  const traconTops = withoutDips(
    middles.map((nm) => Math.max(0, ...traconSpans.filter(isIn(nm)).map((s) => s.polygon.maxAlt))),
    stops,
  );

  const blocks: SliceBlock[] = [];
  /** The last block with the same owner and altitudes. */
  const latest = new Map<string, SliceBlock>();
  middles.forEach((nm, i) => {
    const [from, to] = [stops[i], stops[i + 1]];
    const byOwner = new Map<string, SectorPolygon[]>();
    for (const { polygon } of spans.filter(isIn(nm))) {
      const worked = aboveTracon(polygon, traconTops[i]);
      if (!worked) continue;
      const owner = owners.get(polygon.sector) ?? polygon.sector;
      byOwner.set(owner, [...(byOwner.get(owner) ?? []), worked]);
    }
    for (const [owner, polygons] of byOwner) {
      for (const { minAlt, maxAlt } of mergeAltitudeBands(polygons)) {
        const key = `${owner} ${minAlt} ${maxAlt}`;
        const previous = latest.get(key);
        if (previous && from - previous.to <= MAX_OUTLINE_GAP_NM) {
          previous.to = to;
          continue;
        }
        const block = { owner, from, to, minAlt, maxAlt };
        latest.set(key, block);
        blocks.push(block);
      }
    }
  });
  return blocks;
}

/** Some sectors have airspace at a single altitude (050 to 050). */
export const isFlat = ({ minAlt, maxAlt }: Pick<SliceBlock, 'minAlt' | 'maxAlt'>): boolean => minAlt === maxAlt;

/** The limits of a block. A flat one gets `flatHeight`, otherwise there is nothing to draw or to point at. */
export const limitsWithHeight = (block: SliceBlock, flatHeight: number): [bottom: number, top: number] => {
  const extra = isFlat(block) ? flatHeight / 2 : 0;
  return [block.minAlt - extra, block.maxAlt + extra];
};

/** The blocks at a position in the side view, highest first. Flat ones count as `flatHeight` high. */
export const blocksAt = (blocks: readonly SliceBlock[], nm: number, alt: number, flatHeight: number): SliceBlock[] =>
  blocks
    .filter((b) => {
      const [bottom, top] = limitsWithHeight(b, flatHeight);
      return b.from <= nm && nm <= b.to && bottom <= alt && alt <= top;
    })
    .sort((a, b) => b.maxAlt - a.maxAlt || b.minAlt - a.minAlt || compareSectorNames(a.owner, b.owner));

const UNLIMITED = 999;
/** Room above the highest limit, in hundreds of feet. Sectors without a top need some to be visible. */
const HEADROOM = 10;
const HEADROOM_WITH_UNLIMITED = 30;
/** Leaves room for a center sector above a TRACON, which ends at 190. */
const MIN_TOP_WITH_UNLIMITED = 250;

/** Top of the altitude axis: just above the highest limit of the sectors, wherever the cut is. */
export function topAltitude(polygons: readonly SectorPolygon[]): number {
  const limits = polygons.flatMap(({ minAlt, maxAlt }) => [minAlt, maxAlt]);
  const highest = Math.max(0, ...limits.filter((alt) => alt !== UNLIMITED));
  return limits.includes(UNLIMITED)
    ? Math.max(MIN_TOP_WITH_UNLIMITED, highest + HEADROOM_WITH_UNLIMITED)
    : highest + HEADROOM;
}

/** Axis positions from `from` to `to` at a round step, at most about `count` of them. */
export function axisTicks(from: number, to: number, count: number): number[] {
  const rough = (to - from) / Math.max(1, count);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = magnitude * ([1, 2, 5].find((m) => m * magnitude >= rough) ?? 10);
  const first = Math.ceil(from / step);
  return Array.from({ length: Math.floor(to / step) - first + 1 }, (_, i) => (first + i) * step);
}
