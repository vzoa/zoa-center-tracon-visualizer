import polygonClipping, { MultiPolygon, Pair, Polygon, Ring } from 'polygon-clipping';
import polylabel from 'polylabel';
import colorString from 'color-string';
import type { Feature, Point } from 'geojson';
import type { ExpressionSpecification } from 'mapbox-gl';
import { AltitudeBand, compareSectorNames, mergeAltitudeBands } from '~/lib/sectorCombinations';

/**
 * What the map shows: all sectors (`all`), or one labelled map of checked sectors: the center
 * sectors on the Low or High map (see {@link isBandInView}), or the TRACON sectors.
 */
export const ALTITUDE_VIEWS = ['all', 'low', 'high', 'tracon'] as const;
export type AltitudeView = (typeof ALTITUDE_VIEWS)[number];
export type LabelledView = Exclude<AltitudeView, 'all'>;

export const isCenterView = (view: AltitudeView): view is 'low' | 'high' => view === 'low' || view === 'high';

// Altitudes are in 100s of feet; 0 is the surface and 999 unlimited.
const UNLIMITED = 999;
export const formatMinAlt = (alt: number) => (alt === 0 ? 'SFC' : alt.toString().padStart(3, '0'));
export const formatMaxAlt = (alt: number) => (alt === UNLIMITED ? 'UNL' : alt.toString().padStart(3, '0'));

/** Bands that start below this are on the Low map: FL180, where Class A airspace starts. */
export const LOW_MAP_FLOOR_LIMIT = 180;

/**
 * Whether an altitude band is on the center Low or High map. Low: it starts below FL180. High: it
 * has no upper limit, or it starts at FL180 or above. A band can be on both (090 to UNL).
 */
export const isBandInView = (view: 'low' | 'high', { minAlt, maxAlt }: AltitudeBand): boolean =>
  view === 'low' ? minAlt < LOW_MAP_FLOOR_LIMIT : maxAlt === UNLIMITED || minAlt >= LOW_MAP_FLOOR_LIMIT;

/** One polygon of a sector, coordinates in [lon, lat]. */
export interface SectorPolygon {
  sector: string;
  minAlt: number;
  maxAlt: number;
  /** Outer ring first, then any holes. */
  rings: Ring[];
}

/** One owner's continuous altitude band within a label. */
export interface AltitudeLabelBlock {
  owner: string;
  minAlt: number;
  maxAlt: number;
}

export interface AltitudeLabel {
  /** [lon, lat] of the label's center. */
  coord: Pair;
  /** Highest band first, matching the vertical stack. */
  blocks: AltitudeLabelBlock[];
}

/** Per-facility tuning: TRACON shelves are about ten times smaller than center sectors. */
export interface AltitudeLabelOptions {
  /** Pieces with a smaller inner radius are slivers where neighboring outlines don't quite line up. */
  minRadiusNm: number;
  /**
   * How close to the best label position polylabel must get, in degrees of latitude. Kept well
   * under `minRadiusNm`, or a real piece could be measured thinner than it is and dropped.
   */
  precisionDeg: number;
}

/** Center sectors are 5 NM or more across inside; slivers between them are far thinner. */
export const CENTER_LABEL_OPTIONS: AltitudeLabelOptions = { minRadiusNm: 1, precisionDeg: 0.005 };
/** The thinnest TRACON shelf is about 0.4 NM inside. Slivers are up to 0.09 NM, and one in the SJCE and OAKE configs is 0.15 NM. */
export const TRACON_LABEL_OPTIONS: AltitudeLabelOptions = { minRadiusNm: 0.2, precisionDeg: 0.0005 };

const NM_PER_DEGREE = 60;

/**
 * Outlines, and every clipping result, are snapped to this grid (in degrees, about 10 cm).
 * Neighboring outlines share borders whose points differ only in the last digits, and the
 * intersection points clipping adds are no better; unsnapped, polygon-clipping fails on a few
 * percent of the sets of TRACON sectors one can check ("Unable to complete output ring").
 * Snapping only the outlines doesn't help.
 */
const SNAP_GRID_DEG = 1e-6;
const snap = (v: number) => Math.round(v / SNAP_GRID_DEG) * SNAP_GRID_DEG;
const snapAll = (geom: MultiPolygon): MultiPolygon =>
  geom.map((polygon) => polygon.map((ring) => ring.map(([x, y]): Pair => [snap(x), snap(y)])));

/** [minX, minY, maxX, maxY] */
export type BBox = [number, number, number, number];

export const bboxOf = (rings: readonly Ring[]): BBox => {
  const box: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of rings) {
    for (const [x, y] of ring) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
  }
  return box;
};

const bboxesOverlap = (a: BBox, b: BBox) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

interface Piece {
  geom: MultiPolygon;
  bbox: BBox;
  members: SectorPolygon[];
}

const piece = (geom: MultiPolygon, members: SectorPolygon[]): Piece => ({ geom, bbox: bboxOf(geom.flat()), members });

/**
 * Cuts the polygons into pieces that are each covered by one set of polygons. Neighbors stay
 * separate pieces; a polygon stacked over part of another splits it into covered and uncovered parts.
 * Pieces whose bounding box misses the polygon are kept as they are without clipping.
 * `project` must snap to {@link SNAP_GRID_DEG}, like the clipping results.
 */
function overlay(polygons: readonly SectorPolygon[], project: (p: Pair) => Pair): Piece[] {
  let pieces: Piece[] = [];
  for (const polygon of polygons) {
    const geom: Polygon = polygon.rings.map((ring) => ring.map(project));
    const box = bboxOf(geom);
    const next: Piece[] = [];
    const touched: Piece[] = [];
    for (const p of pieces) {
      if (!bboxesOverlap(p.bbox, box)) {
        next.push(p);
        continue;
      }
      touched.push(p);
      const inside = snapAll(polygonClipping.intersection(p.geom, geom));
      if (inside.length > 0) next.push(piece(inside, [...p.members, polygon]));
      const outside = snapAll(polygonClipping.difference(p.geom, geom));
      if (outside.length > 0) next.push(piece(outside, p.members));
    }
    const uncovered =
      touched.length > 0 ? snapAll(polygonClipping.difference(geom, ...touched.map((p) => p.geom))) : [geom];
    if (uncovered.length > 0) next.push(piece(uncovered, [polygon]));
    pieces = next;
  }
  return pieces;
}

/** One owner's continuous band at one location, with the polygons it consists of. */
type OwnerBand = AltitudeLabelBlock & { parts: SectorPolygon[] };

/**
 * One band per owner and continuous range: stacked polygons of one owner merge
 * (40 SFC to 080 + 41 090 to 230 → SFC to 230).
 */
function ownerBands(members: readonly SectorPolygon[], owners: ReadonlyMap<string, string>): OwnerBand[] {
  const byOwner = new Map<string, SectorPolygon[]>();
  for (const member of members) {
    const owner = owners.get(member.sector) ?? member.sector;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), member]);
  }
  return [...byOwner]
    .flatMap(([owner, polygons]) => mergeAltitudeBands(polygons).map((band) => ({ owner, ...band })))
    .sort((a, b) => b.minAlt - a.minAlt || b.maxAlt - a.maxAlt || compareSectorNames(a.owner, b.owner));
}

const toBlocks = (bands: readonly OwnerBand[]): AltitudeLabelBlock[] =>
  bands.map(({ owner, minAlt, maxAlt }) => ({ owner, minAlt, maxAlt }));

/** The pieces of the given polygons, in a flat projection where x is `lon * k`. */
interface CutPolygons {
  pieces: Piece[];
  k: number;
}

function cutIntoPieces(polygons: readonly SectorPolygon[]): CutPolygons {
  // Work in a flat projection scaled so one unit is a degree of latitude in both directions;
  // in raw lon/lat a label's "center" would be squeezed east–west.
  const lats = polygons.flatMap((p) => p.rings[0]?.map(([, lat]) => lat) ?? []);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const project = ([lon, lat]: Pair): Pair => [snap(lon * k), snap(lat)];
  try {
    return { pieces: overlay(polygons, project), k };
  } catch (err) {
    // Clipping can fail on degenerate outlines; fall back to one label per polygon.
    console.error('[altitude view] overlay failed, labelling polygons separately', err);
    return { pieces: polygons.map((p) => piece([p.rings.map((ring) => ring.map(project))], [p])), k };
  }
}

/** The visual center (the point farthest from the edges) of each part of a piece, in [lon, lat]. Slivers have none. */
function labelCoords(geom: MultiPolygon, k: number, options: AltitudeLabelOptions): Pair[] {
  return geom.flatMap((part) => {
    const pole = polylabel(part, options.precisionDeg);
    if (pole.distance * NM_PER_DEGREE < options.minRadiusNm) return [];
    return [[pole[0] / k, pole[1]] as Pair];
  });
}

/**
 * Labels for the given polygons (already filtered to the displayed ones). Each area covered by the
 * same polygons gets one label, placed at its visual center, listing every owner's band there.
 * `owners` maps combined sectors to their parent; other sectors label as themselves.
 */
export function buildAltitudeLabels(
  polygons: readonly SectorPolygon[],
  owners: ReadonlyMap<string, string>,
  options: AltitudeLabelOptions,
): AltitudeLabel[] {
  if (polygons.length === 0) return [];
  const { pieces, k } = cutIntoPieces(polygons);
  return pieces.flatMap((p) => {
    const blocks = toBlocks(ownerBands(p.members, owners));
    return labelCoords(p.geom, k, options).map((coord) => ({ coord, blocks }));
  });
}

/** The center Low or High map. */
export interface CenterMap {
  /** The polygons on this map. Always drawn whole. */
  shown: SectorPolygon[];
  /** The other polygons of the displayed sectors. */
  hidden: SectorPolygon[];
  labels: AltitudeLabel[];
}

/** Polygons of one sector with the same altitudes are shown or hidden together (see `hiddenPolygonFilter`). */
const shelfKey = (p: SectorPolygon) => `${p.sector} ${p.minAlt} ${p.maxAlt}`;

/**
 * Builds the Low or High map from the polygons of all displayed center sectors.
 *
 * A polygon is on the map if its own altitudes are ({@link isBandInView}), unless combining it
 * with the airspace below takes all of it off the map: 29's 240 to 290 shelf above 44 becomes
 * SFC to 290 when 44 and 29 are combined, which is only on Low. If that is true for just a part of a
 * polygon, it stays, because polygons are never cut.
 *
 * Labels show the owner's full band at that location, including polygons that are only on the
 * other map (10 SFC to 190 + 14 200 to UNL → SFC to UNL on both).
 */
export function buildCenterMap(
  view: 'low' | 'high',
  polygons: readonly SectorPolygon[],
  owners: ReadonlyMap<string, string>,
): CenterMap {
  if (polygons.length === 0) return { shown: [], hidden: [], labels: [] };
  const { pieces, k } = cutIntoPieces(polygons);
  const located = pieces.map((p) => ({ ...p, bands: ownerBands(p.members, owners) }));

  // Slivers don't count here: a polygon isn't on the map because of a border that doesn't quite line up.
  const inView = new Set(
    located
      .filter((p) => labelCoords(p.geom, k, CENTER_LABEL_OPTIONS).length > 0)
      .flatMap((p) => p.bands.filter((band) => isBandInView(view, band)).flatMap((band) => band.parts.map(shelfKey))),
  );
  const isShown = (p: SectorPolygon) => isBandInView(view, p) && inView.has(shelfKey(p));

  // A hidden polygon also cuts the shown ones. Where that changes neither the shown polygons nor
  // the text, the pieces go back together, so that they get one label. That includes slivers, which
  // can lie between two pieces.
  const areas = new Map<string, { geoms: MultiPolygon[]; blocks: AltitudeLabelBlock[] }>();
  for (const { geom, members, bands } of located) {
    const blocks = toBlocks(bands.filter((band) => band.parts.some(isShown)));
    if (blocks.length === 0) continue;
    const key = JSON.stringify([members.filter(isShown).map((p) => polygons.indexOf(p)), blocks]);
    const area = areas.get(key);
    if (area) area.geoms.push(geom);
    else areas.set(key, { geoms: [geom], blocks });
  }

  return {
    shown: polygons.filter(isShown),
    hidden: polygons.filter((p) => !isShown(p)),
    labels: [...areas.values()].flatMap(({ geoms, blocks }) =>
      labelCoords(joinPieces(geoms), k, CENTER_LABEL_OPTIONS).map((coord) => ({ coord, blocks })),
    ),
  };
}

/** Layer filter that leaves out the given polygons of one sector, matched by their altitudes. */
export const hiddenPolygonFilter = (hidden: readonly SectorPolygon[]): ExpressionSpecification => [
  '!',
  [
    'any',
    ...hidden.map(({ minAlt, maxAlt }): ExpressionSpecification => [
      'all',
      ['==', ['get', 'minAlt'], minAlt],
      ['==', ['get', 'maxAlt'], maxAlt],
    ]),
  ],
];

/** Layer filter with the same rule as {@link isBandInView}, for polygons that aren't loaded yet. */
export const bandInViewFilter = (view: 'low' | 'high'): ExpressionSpecification =>
  view === 'low'
    ? ['<', ['get', 'minAlt'], LOW_MAP_FLOOR_LIMIT]
    : ['any', ['==', ['get', 'maxAlt'], UNLIMITED], ['>=', ['get', 'minAlt'], LOW_MAP_FLOOR_LIMIT]];

function joinPieces([first, ...rest]: MultiPolygon[]): MultiPolygon {
  if (rest.length === 0) return first;
  try {
    return snapAll(polygonClipping.union(first, ...rest));
  } catch (err) {
    console.error('[altitude view] joining pieces failed, labelling them separately', err);
    return [first, ...rest].flat();
  }
}

export interface AltitudeLabelProperties {
  text: string;
  color: string;
  halo: string;
  /** Text offset in ems, stacking a label's blocks vertically around its center. */
  offset: [number, number];
}

/** Vertical distance between stacked blocks, in ems: three lines plus a gap. */
const BLOCK_SPACING_EM = 4.2;
/** Minimum text/outline contrast ratio (WCAG AA for normal text). */
const MIN_LABEL_CONTRAST = 4.5;

const relativeLuminance = (rgb: readonly number[]) => {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * Text and outline colors for a label in a sector's color. The outline follows the map (white on
 * light maps, black on dark ones); the sector color is darkened (light maps) or lightened (dark
 * maps) just enough to read against it, so pale yellows and dark navies stay legible.
 */
export function labelColors(color: string, darkMap: boolean): { text: string; halo: string } {
  const halo = darkMap ? '#000000' : '#ffffff';
  const fallback = darkMap ? '#ffffff' : '#000000';
  const rgb = colorString.get.rgb(color);
  if (!rgb) return { text: fallback, halo };
  const haloLuminance = darkMap ? 0 : 1;
  const toward = darkMap ? 255 : 0;
  for (let step = 0; step <= 20; step++) {
    const mixed = rgb.slice(0, 3).map((c) => Math.round(c + ((toward - c) * step) / 20));
    const a = relativeLuminance(mixed);
    const ratio = (Math.max(a, haloLuminance) + 0.05) / (Math.min(a, haloLuminance) + 0.05);
    if (ratio >= MIN_LABEL_CONTRAST)
      return { text: colorString.to.hex(mixed[0], mixed[1], mixed[2]) ?? fallback, halo };
  }
  return { text: fallback, halo };
}

/** One point feature per block: owner, top and bottom on three lines, in the owner's color. */
export function altitudeLabelFeatures(
  labels: readonly AltitudeLabel[],
  colorOf: (owner: string) => string,
  darkMap: boolean,
): Feature<Point, AltitudeLabelProperties>[] {
  return labels.flatMap((label) =>
    label.blocks.map((block, i) => {
      const { text, halo } = labelColors(colorOf(block.owner), darkMap);
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: label.coord },
        properties: {
          text: `${block.owner}\n${formatMaxAlt(block.maxAlt)}\n${formatMinAlt(block.minAlt)}`,
          color: text,
          halo,
          offset: [0, (i - (label.blocks.length - 1) / 2) * BLOCK_SPACING_EM] as [number, number],
        },
      };
    }),
  );
}
