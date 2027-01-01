import type { FeatureCollection, Geometry } from 'geojson';
import type { Ring } from 'polygon-clipping';
import { CENTER_POLY_DEFINITIONS, TRACON_POLY_DEFINITIONS } from '~/lib/config';
import { SectorPolygon } from '~/lib/altitudeView';
import { TraconAirspaceConfig, TraconAirspaceConfigDependentGroup } from '~/lib/types';

/** A TRACON sector polygon, part of its area's map in each of `configs`. */
export interface TraconPolygon extends SectorPolygon {
  area: TraconAirspaceConfigDependentGroup;
  configs: readonly TraconAirspaceConfig[];
}

/** Three corners plus the closing position. */
const MIN_RING_POSITIONS = 4;

/**
 * The polygons of a feature's geometry. Degenerate rings are dropped: the TRACON data once had a
 * polygon with an empty ring, which polygon-clipping rejects. A polygon whose outer ring is
 * degenerate is dropped whole rather than letting a hole stand in for it.
 */
const polygonsOf = (geometry: Geometry | null): Ring[][] => {
  const polygons =
    geometry?.type === 'Polygon'
      ? [geometry.coordinates as Ring[]]
      : geometry?.type === 'MultiPolygon'
        ? (geometry.coordinates as Ring[][])
        : [];
  return polygons.flatMap(([outer, ...holes]) =>
    outer && outer.length >= MIN_RING_POSITIONS
      ? [[outer, ...holes.filter((hole) => hole.length >= MIN_RING_POSITIONS)]]
      : [],
  );
};

async function fetchShapes(url: string, what: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status}`);
  const data = (await res.json()) as FeatureCollection;
  return data.features.flatMap((feature) =>
    polygonsOf(feature.geometry).map((rings) => ({
      minAlt: Number(feature.properties?.minAlt),
      maxAlt: Number(feature.properties?.maxAlt),
      rings,
    })),
  );
}

/** Loads once and keeps the result; a failed load is forgotten so the next call tries again. */
const loadOnce = <T>(load: () => Promise<T>) => {
  let cache: Promise<T> | null = null;
  return (): Promise<T> => {
    cache ??= load().catch((err) => {
      cache = null;
      throw err;
    });
    return cache;
  };
};

/*
 * The GeoJSON files are bundled as URLs that Mapbox loads itself. The labelled views, the side view
 * and 3D overlays need the shapes too. Each facility's are fetched when the first of these needs them.
 */

/** Every center sector polygon with its altitudes. */
export const loadCenterPolygons = loadOnce(async (): Promise<SectorPolygon[]> => {
  const sectors = await Promise.all(
    CENTER_POLY_DEFINITIONS.flatMap((area) => area.sectors).map(async (s) =>
      (await fetchShapes(s.polyUrl, `Center sector ${s.sectorName}`)).map((shape) => ({
        sector: s.sectorName,
        ...shape,
      })),
    ),
  );
  return sectors.flat();
});

/** Every TRACON sector polygon in every config, with its altitudes. */
export const loadTraconPolygons = loadOnce(async (): Promise<TraconPolygon[]> => {
  const files = TRACON_POLY_DEFINITIONS.flatMap((def) =>
    def.polys.sectorConfigs.flatMap((s) =>
      s.configPolyUrls.map((file) => ({ area: def.name, sector: s.sectorName, configs: file.configs, url: file.url })),
    ),
  );
  const sectors = await Promise.all(
    files.map(async ({ url, ...file }) =>
      (await fetchShapes(url, `TRACON sector ${file.sector} (${file.configs.join('/')})`)).map((shape) => ({
        ...file,
        ...shape,
      })),
    ),
  );
  return sectors.flat();
});
