import polygonClipping, { MultiPolygon, Pair, Polygon, Ring } from 'polygon-clipping';
import polylabel from 'polylabel';
import colorString from 'color-string';
import type { Feature, Point } from 'geojson';
import { CENTER_POLY_DEFINITIONS } from '~/lib/config';
import { compareSectorNames, mergeAltitudeBands } from '~/lib/centerCombinations';

/** Which center sectors the map shows: all of them, the low sectors, or the high sectors. */
export const ALTITUDE_VIEWS = ['all', 'low', 'high'] as const;
export type AltitudeView = (typeof ALTITUDE_VIEWS)[number];

// Altitudes are in 100s of feet; 0 is the surface and 999 unlimited.
export const formatMinAlt = (alt: number) => (alt === 0 ? 'SFC' : alt.toString().padStart(3, '0'));
export const formatMaxAlt = (alt: number) => (alt === 999 ? 'UNL' : alt.toString().padStart(3, '0'));

const STRATUM_BY_SECTOR = new Map(
  CENTER_POLY_DEFINITIONS.flatMap((a) => a.sectors.map((s) => [s.sectorName, s.stratum] as const)),
);

/**
 * Whether a center sector is on the view's map. Low and high are a facility designation per
 * sector (`stratum` in `lib/config.ts`), not derived from altitudes: a low sector shows with all
 * its polygons, shelves above FL240 included. A sector marked `both` is on both maps.
 */
export function isSectorInView(view: AltitudeView, sector: string): boolean {
  if (view === 'all') return true;
  const stratum = STRATUM_BY_SECTOR.get(sector);
  return stratum === 'both' || stratum === view;
}

/** One polygon of a center sector, coordinates in [lon, lat]. */
export interface CenterPolygon {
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

/** Pieces thinner than this are slivers where neighboring sector outlines don't quite line up. */
const MIN_LABEL_RADIUS_NM = 1;
const NM_PER_DEGREE = 60;
/** Label position precision, in degrees of latitude (~0.3 NM). */
const LABEL_PRECISION = 0.005;

interface Piece {
  geom: MultiPolygon;
  members: CenterPolygon[];
}

/**
 * Cuts the polygons into pieces that are each covered by one set of polygons. Neighbors stay
 * separate pieces; a polygon stacked over part of another splits it into covered and uncovered parts.
 */
function overlay(polygons: readonly CenterPolygon[], project: (p: Pair) => Pair): Piece[] {
  let pieces: Piece[] = [];
  for (const polygon of polygons) {
    const geom: Polygon = polygon.rings.map((ring) => ring.map(project));
    const next: Piece[] = [];
    for (const piece of pieces) {
      const inside = polygonClipping.intersection(piece.geom, geom);
      if (inside.length > 0) next.push({ geom: inside, members: [...piece.members, polygon] });
      const outside = polygonClipping.difference(piece.geom, geom);
      if (outside.length > 0) next.push({ geom: outside, members: piece.members });
    }
    const uncovered =
      pieces.length > 0 ? polygonClipping.difference(geom, ...pieces.map((p) => p.geom)) : [geom];
    if (uncovered.length > 0) next.push({ geom: uncovered, members: [polygon] });
    pieces = next;
  }
  return pieces;
}

/** One block per owner and continuous band: stacked polygons of one owner merge (40 SFC–080 + 41 090–230 → SFC–230). */
function labelBlocks(members: readonly CenterPolygon[], owners: ReadonlyMap<string, string>): AltitudeLabelBlock[] {
  const byOwner = new Map<string, CenterPolygon[]>();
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
  polygons: readonly CenterPolygon[],
  owners: ReadonlyMap<string, string>,
): AltitudeLabel[] {
  if (polygons.length === 0) return [];

  // Work in a flat projection scaled so one unit is a degree of latitude in both directions;
  // in raw lon/lat a label's "center" would be squeezed east–west.
  const lats = polygons.flatMap((p) => p.rings[0]?.map(([, lat]) => lat) ?? []);
  const midLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  const k = Math.cos((midLat * Math.PI) / 180);
  const project = ([lon, lat]: Pair): Pair => [lon * k, lat];

  let pieces: Piece[];
  try {
    pieces = overlay(polygons, project);
  } catch (err) {
    // Clipping can fail on degenerate outlines; fall back to one label per polygon.
    console.error('[altitude view] overlay failed, labelling polygons separately', err);
    pieces = polygons.map((p) => ({ geom: [p.rings.map((ring) => ring.map(project))], members: [p] }));
  }

  return pieces.flatMap((piece) => {
    const blocks = labelBlocks(piece.members, owners);
    return piece.geom.flatMap((part) => {
      const pole = polylabel(part, LABEL_PRECISION);
      if (pole.distance * NM_PER_DEGREE < MIN_LABEL_RADIUS_NM) return [];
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
