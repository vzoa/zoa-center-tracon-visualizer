import { GeoJSONFeature } from 'mapbox-gl';
import { SECTOR_AREA_MAP } from '~/lib/config';
import {
  CENTER_SECTOR_NAMES,
  compareSectorNames,
  mergeAltitudeBands,
  TRACON_SECTOR_NAMES,
} from '~/lib/sectorCombinations';
import { getFillColor, isTransparentFill } from '~/lib/geojson';
import { FillPaint } from '~/lib/types';

export interface PopupRow {
  key: string;
  label: string;
  color: string;
  isTransparent: boolean;
  minAlt: number;
  maxAlt: number;
  /** A member sector listed under its combined sector's row. */
  isMember: boolean;
  /** A displayed center sector with nothing left above the TRACON here; its altitudes don't apply. */
  isInTracon: boolean;
}

interface Hit {
  sector: string;
  minAlt: number;
  maxAlt: number;
  color: string;
  isTransparent: boolean;
}

// Source ids are the sector name, plus `_<config>` for TRACON sectors (e.g. `Grove_SFO10`).
const sectorNameOf = (feature: GeoJSONFeature) => (feature.source ?? '').replace(/_[A-Z0-9]+$/, '');

const labelFor = (sector: string) => `${sector} [${(SECTOR_AREA_MAP.get(sector) ?? '').replace('Area ', '')}]`;

// Highest airspace first, matching the vertical stack.
const byAltitudeDesc = (a: { minAlt: number; maxAlt: number }, b: { minAlt: number; maxAlt: number }) =>
  b.minAlt - a.minAlt || b.maxAlt - a.maxAlt;

const toHit = (feature: GeoJSONFeature): Hit => {
  const paint = feature.layer?.paint as FillPaint;
  return {
    sector: sectorNameOf(feature),
    minAlt: Number(feature.properties?.minAlt),
    maxAlt: Number(feature.properties?.maxAlt),
    color: getFillColor(paint),
    isTransparent: isTransparentFill(paint),
  };
};

/**
 * Top of the TRACON airspace among the polygons under the pointer, 0 when there is none. Pass
 * every polygon, not only the checked sectors': the airspace is the TRACON's either way.
 */
export const traconCeilingOf = (features: readonly GeoJSONFeature[]): number =>
  Math.max(
    0,
    ...features.filter((f) => TRACON_SECTOR_NAMES.has(sectorNameOf(f))).map((f) => Number(f.properties?.maxAlt)),
  );

/**
 * The part of a polygon its sector works here, or null if there is none. Center polygons are
 * drawn through the TRACON airspace they overlie, but center only starts at the TRACON's top.
 * (Where a TRACON leaves airspace open below or between its shelves, the center sectors
 * overhead start at FL200 or higher, so one ceiling is enough.)
 */
export const aboveTracon = <T extends Pick<Hit, 'sector' | 'minAlt' | 'maxAlt'>>(
  hit: T,
  traconCeiling: number,
): T | null => {
  if (!CENTER_SECTOR_NAMES.has(hit.sector)) return hit;
  if (hit.maxAlt <= traconCeiling) return null;
  return { ...hit, minAlt: Math.max(hit.minAlt, traconCeiling) };
};

/**
 * Turns the polygons under the pointer into popup rows. Sectors in a combination collapse into
 * one row per continuous altitude band, labelled with the parent; with `expandCombined`, each
 * band is followed by the member sectors that make it up. `owners` maps the combined sectors
 * of both facilities (center sectors are numbered and TRACON sectors named, so they can't clash).
 *
 * Center sectors start at `traconCeiling` (see {@link traconCeilingOf}). One with nothing left
 * above it gets no row, unless it is displayed: its color is on the map there, so it is listed
 * last, marked `isInTracon`. A combination is only marked when none of its sectors is left;
 * `expandCombined` lists the lost ones under its (lowest) row either way.
 */
export function buildPopupRows(
  features: readonly GeoJSONFeature[],
  owners: ReadonlyMap<string, string>,
  expandCombined: boolean,
  traconCeiling: number,
): PopupRow[] {
  const groups: { row: PopupRow; members: PopupRow[] }[] = [];
  const hitsByOwner = new Map<string, Hit[]>();
  // Sectors with airspace left here, and the displayed ones without, by the sector their row is labelled with.
  const working = new Set<string>();
  const lostByLabel = new Map<string, Map<string, Hit>>();

  for (const feature of features) {
    const published = toHit(feature);
    const owner = owners.get(published.sector);
    const labelSector = owner ?? published.sector;
    const hit = aboveTracon(published, traconCeiling);
    if (hit === null) {
      if (!published.isTransparent) {
        lostByLabel.set(labelSector, (lostByLabel.get(labelSector) ?? new Map()).set(published.sector, published));
      }
      continue;
    }
    working.add(hit.sector);
    if (owner === undefined) {
      groups.push({
        row: {
          key: `${feature.layer?.id}:${hit.minAlt}:${hit.maxAlt}`,
          label: labelFor(hit.sector),
          ...hit,
          isMember: false,
          isInTracon: false,
        },
        members: [],
      });
    } else {
      hitsByOwner.set(owner, [...(hitsByOwner.get(owner) ?? []), hit]);
    }
  }

  // Another polygon of the same sector can still reach above the TRACON.
  const lostSectors = (labelSector: string): Hit[] =>
    [...(lostByLabel.get(labelSector)?.values() ?? [])]
      .filter((hit) => !working.has(hit.sector))
      .sort((a, b) => byAltitudeDesc(a, b) || compareSectorNames(a.sector, b.sector));
  const lostMemberRows = (owner: string, lost: readonly Hit[]): PopupRow[] =>
    lost.map((hit) => ({
      key: `${owner}:${hit.sector}:in-tracon`,
      label: labelFor(hit.sector),
      ...hit,
      isMember: true,
      isInTracon: true,
    }));

  for (const [owner, hits] of hitsByOwner) {
    // Bands come lowest first; the TRACON is below them all.
    for (const [i, band] of mergeAltitudeBands(hits).entries()) {
      const { color, isTransparent } = band.parts[0];
      const lost = i === 0 ? lostSectors(owner) : [];
      const showMembers =
        expandCombined && (band.parts.length > 1 || band.parts[0].sector !== owner || lost.length > 0);
      groups.push({
        row: {
          key: `${owner}:${band.minAlt}:${band.maxAlt}`,
          label: labelFor(owner),
          color,
          isTransparent,
          minAlt: band.minAlt,
          maxAlt: band.maxAlt,
          isMember: false,
          isInTracon: false,
        },
        members: showMembers
          ? [
              ...band.parts
                .toSorted((a, b) => byAltitudeDesc(a, b) || compareSectorNames(a.sector, b.sector))
                .map((part) => ({
                  key: `${owner}:${part.sector}:${part.minAlt}:${part.maxAlt}`,
                  label: labelFor(part.sector),
                  ...part,
                  isMember: true,
                  isInTracon: false,
                })),
              ...lostMemberRows(owner, lost),
            ]
          : [],
      });
    }
  }

  const inTraconGroups = [...lostByLabel.keys()]
    .filter((sector) => !working.has(sector) && !hitsByOwner.has(sector))
    .map((sector) => {
      const lost = lostSectors(sector);
      const showMembers = expandCombined && (lost.length > 1 || lost[0].sector !== sector);
      return {
        row: { key: `${sector}:in-tracon`, label: labelFor(sector), ...lost[0], isMember: false, isInTracon: true },
        members: showMembers ? lostMemberRows(sector, lost) : [],
      };
    });

  const byRowAltitudeDesc = (a: { row: PopupRow }, b: { row: PopupRow }) => byAltitudeDesc(a.row, b.row);
  return [...groups.toSorted(byRowAltitudeDesc), ...inTraconGroups.toSorted(byRowAltitudeDesc)].flatMap((g) => [
    g.row,
    ...g.members,
  ]);
}
