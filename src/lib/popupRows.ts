import { GeoJSONFeature } from 'mapbox-gl';
import { SECTOR_AREA_MAP } from '~/lib/config';
import { compareSectorNames, mergeAltitudeBands } from '~/lib/sectorCombinations';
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
 * Turns the polygons under the pointer into popup rows. Sectors in a combination collapse into
 * one row per continuous altitude band, labelled with the parent; with `expandCombined`, each
 * band is followed by the member sectors that make it up. `owners` maps the combined sectors
 * of both facilities (center sectors are numbered and TRACON sectors named, so they can't clash).
 */
export function buildPopupRows(
  features: readonly GeoJSONFeature[],
  owners: ReadonlyMap<string, string>,
  expandCombined: boolean,
): PopupRow[] {
  const groups: { row: PopupRow; members: PopupRow[] }[] = [];
  const hitsByOwner = new Map<string, Hit[]>();

  for (const feature of features) {
    const hit = toHit(feature);
    const owner = owners.get(hit.sector);
    if (owner === undefined) {
      groups.push({
        row: { key: `${feature.layer?.id}:${hit.minAlt}:${hit.maxAlt}`, label: labelFor(hit.sector), ...hit, isMember: false },
        members: [],
      });
    } else {
      hitsByOwner.set(owner, [...(hitsByOwner.get(owner) ?? []), hit]);
    }
  }

  for (const [owner, hits] of hitsByOwner) {
    for (const band of mergeAltitudeBands(hits)) {
      const { color, isTransparent } = band.parts[0];
      const showMembers = expandCombined && (band.parts.length > 1 || band.parts[0].sector !== owner);
      groups.push({
        row: {
          key: `${owner}:${band.minAlt}:${band.maxAlt}`,
          label: labelFor(owner),
          color,
          isTransparent,
          minAlt: band.minAlt,
          maxAlt: band.maxAlt,
          isMember: false,
        },
        members: showMembers
          ? band.parts
              .toSorted((a, b) => byAltitudeDesc(a, b) || compareSectorNames(a.sector, b.sector))
              .map((part) => ({
                key: `${owner}:${part.sector}:${part.minAlt}:${part.maxAlt}`,
                label: labelFor(part.sector),
                ...part,
                isMember: true,
              }))
          : [],
      });
    }
  }

  return groups.toSorted((a, b) => byAltitudeDesc(a.row, b.row)).flatMap((g) => [g.row, ...g.members]);
}
