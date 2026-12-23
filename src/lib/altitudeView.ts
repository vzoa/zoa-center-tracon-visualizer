import polygonClipping, { MultiPolygon, Pair, Polygon, Ring } from 'polygon-clipping';
import polylabel from 'polylabel';
import colorString from 'color-string';
import type { Feature, Point } from 'geojson';
import { CENTER_POLY_DEFINITIONS } from '~/lib/config';
import { compareSectorNames, mergeAltitudeBands } from '~/lib/sectorCombinations';

/**
 * What the map shows: all sectors (`all`), or one labelled map of checked sectors: the center
 * low or high sectors, or the TRACON sectors.
 */
export const ALTITUDE_VIEWS = ['all', 'low', 'high', 'tracon'] as const;
export type AltitudeView = (typeof ALTITUDE_VIEWS)[number];
export type LabelledView = Exclude<AltitudeView, 'all'>;

export const isCenterView = (view: AltitudeView): view is 'low' | 'high' => view === 'low' || view === 'high';

// Altitudes are in 100s of feet; 0 is the surface and 999 unlimited.
export const formatMinAlt = (alt: number) => (alt === 0 ? 'SFC' : alt.toString().padStart(3, '0'));
export const formatMaxAlt = (alt: number) => (alt === 999 ? 'UNL' : alt.toString().padStart(3, '0'));

const STRATUM_BY_SECTOR = new Map(
  CENTER_POLY_DEFINITIONS.flatMap((a) => a.sectors.map((s) => [s.sectorName, s.stratum] as const)),
);

/**
 * Whether a center sector is on the view's map. Low and high are a facility designation per
 * sector (`stratum` in `lib/config.ts`), not derived from altitudes: a low sector shows with all
 * its polygons, shelves above FL240 included. A sector marked `both` is on both maps. The TRACON
 * map has no center sectors.
 */
export function isSectorInView(view: AltitudeView, sector: string): boolean {
  if (view === 'all') return true;
  if (!isCenterView(view)) return false;
  const stratum = STRATUM_BY_SECTOR.get(sector);
  return stratum === 'both' || stratum === view;
}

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
/** The thinnest TRACON shelf is about 0.4 NM inside; slivers between TRACON outlines stay under 0.05 NM. */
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

/** One block per owner and continuous band: stacked polygons of one owner merge (40 SFC–080 + 41 090–230 → SFC–230). */
function labelBlocks(members: readonly SectorPolygon[], owners: ReadonlyMap<string, string>): AltitudeLabelBlock[] {
  const byOwner = new Map<string, SectorPolygon[]>();
  for (const member of members) {
    const owner = owners.get(member.sector) ?? member.sector;
    byOwner.set(owner, [...(byOwner.get(owner) ?? []), member]);
  }
  return [...byOwner]
    .flatMap(([owner, polygons]) =>
      mergeAltitudeBands(polygons).map((band) => ({ owner, minAlt: band.minAlt, maxAlt: band.maxAlt })),
    )
    .sort((a, b) => b.minAlt - a.minAlt || b.maxAlt - a.maxAlt || compareSectorNames(a.owner, b.owner));
}

/**
 * Labels for the given polygons (already filtered to one view's sectors and to the displayed ones).
 * Each area covered by the same polygons gets one label, placed at its visual center (the
 * point farthest from its edges), listing every owner's band there. `owners` maps combined
 * sectors to their parent; other sectors label as themselves.
 */
export function buildAltitudeLabels(
  polygons: readonly SectorPolygon[],
  owners: ReadonlyMap<string, string>,
  options: AltitudeLabelOptions = CENTER_LABEL_OPTIONS,
): AltitudeLabel[] {
  if (polygons.length === 0) return [];

  // Work in a flat projection scaled so one unit is a degree of latitude in both directions;
  // in raw lon/lat a label's "center" would be squeezed east–west.
  const lats = polygons.flatMap((p) => p.rings[0]?.map(([, lat]) => lat) ?? []);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const project = ([lon, lat]: Pair): Pair => [snap(lon * k), snap(lat)];

  let pieces: Piece[];
  try {
    pieces = overlay(polygons, project);
  } catch (err) {
    // Clipping can fail on degenerate outlines; fall back to one label per polygon.
    console.error('[altitude view] overlay failed, labelling polygons separately', err);
    pieces = polygons.map((p) => piece([p.rings.map((ring) => ring.map(project))], [p]));
  }

  return pieces.flatMap((p) => {
    const blocks = labelBlocks(p.members, owners);
    return p.geom.flatMap((part) => {
      const pole = polylabel(part, options.precisionDeg);
      if (pole.distance * NM_PER_DEGREE < options.minRadiusNm) return [];
      return [{ coord: [pole[0] / k, pole[1]] as Pair, blocks }];
    });
  });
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
    if (ratio >= MIN_LABEL_CONTRAST) return { text: colorString.to.hex(mixed[0], mixed[1], mixed[2]) ?? fallback, halo };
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
