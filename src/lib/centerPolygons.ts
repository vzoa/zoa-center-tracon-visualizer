import type { FeatureCollection, Geometry } from 'geojson';
import type { Ring } from 'polygon-clipping';
import { CENTER_POLY_DEFINITIONS } from '~/lib/config';
import { CenterPolygon } from '~/lib/altitudeView';

let cache: Promise<CenterPolygon[]> | null = null;

const polygonsOf = (geometry: Geometry): Ring[][] => {
  if (geometry.type === 'Polygon') return [geometry.coordinates as Ring[]];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as Ring[][];
  return [];
};

async function fetchSector(sector: string, url: string): Promise<CenterPolygon[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Center sector ${sector}: HTTP ${res.status}`);
  const data = (await res.json()) as FeatureCollection;
  return data.features.flatMap((feature) =>
    polygonsOf(feature.geometry).map((rings) => ({
      sector,
      minAlt: Number(feature.properties?.minAlt),
      maxAlt: Number(feature.properties?.maxAlt),
      rings,
    })),
  );
}

/**
 * Every center sector polygon with its altitudes. The GeoJSON files are bundled as URLs that
 * Mapbox loads itself; the altitude view needs the shapes too, so they are fetched once here.
 */
export function loadCenterPolygons(): Promise<CenterPolygon[]> {
  cache ??= Promise.all(
    CENTER_POLY_DEFINITIONS.flatMap((area) => area.sectors).map((s) => fetchSector(s.sectorName, s.polyUrl)),
  )
    .then((sectors) => sectors.flat())
    .catch((err) => {
      cache = null; // let the next attempt retry
      throw err;
    });
  return cache;
}
