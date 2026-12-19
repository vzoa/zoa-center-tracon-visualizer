import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { feetToMapMeters } from '~/lib/altitude';
import { OverlayAltitudes } from '~/lib/altitudeProfile';
import { destinationPoint, fixFeatureKey, FixFeature } from '~/lib/mapGeometry';
import { Overlay, pickBetterFix } from '~/lib/overlay';

/** GeoJSON for the 3D map. Heights are in map meters (`feetToMapMeters`). */

const MARKER_RADIUS_NM = 0.25;
const MARKER_SIDES = 16;
/** Markers reach this far above and below their altitude, but not below the ground. */
const MARKER_HALF_HEIGHT_FT = 250;

const collection = <G extends LineString | Point | Polygon>(features: Feature<G>[]): FeatureCollection<G> => ({
  type: 'FeatureCollection',
  features,
});

/**
 * One feature per pair of vertices, with the heights of both ends in `elevation`. The layer
 * interpolates between them over `line-progress`, which is only exact for a line of two points.
 */
export const elevatedLines = (overlay: Overlay, altitudes: OverlayAltitudes): FeatureCollection<LineString> =>
  collection(
    overlay.lineSegments.flatMap(({ vertices, dashed }, s) =>
      vertices.slice(1).map((vertex, i) => ({
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: [vertices[i].coord, vertex.coord] },
        properties: { dashed, elevation: [altitudes.lines[s][i], altitudes.lines[s][i + 1]].map(feetToMapMeters) },
      })),
    ),
  );

export const elevatedArrows = (overlay: Overlay, altitudes: OverlayAltitudes): FeatureCollection<LineString> =>
  collection(
    overlay.arrowFeatures.map((arrow, i) => ({
      ...arrow,
      properties: { height: feetToMapMeters(altitudes.arrows[i]) },
    })),
  );

export interface ElevatedFix {
  feature: FixFeature;
  feet: number;
}

/**
 * The fixes to mark. Lines can pass a fix at different altitudes, and then it is marked on each of
 * them. Markers that would overlap are merged, with the richest label.
 */
export const uniqueElevatedFixes = (fixes: ElevatedFix[]): ElevatedFix[] => {
  const byKey = new Map<string, ElevatedFix[]>();
  for (const fix of fixes) {
    if (!fix.feature.properties.identifier) continue;
    const key = fixFeatureKey(fix.feature);
    const marked = byKey.get(key) ?? [];
    byKey.set(key, marked);
    const same = marked.find((m) => Math.abs(m.feet - fix.feet) < 2 * MARKER_HALF_HEIGHT_FT);
    if (same) same.feature = pickBetterFix(same.feature, fix.feature);
    else marked.push({ ...fix });
  }
  return [...byKey.values()].flat();
};

export const elevatedLabels = (fixes: ElevatedFix[]): FeatureCollection<Point> =>
  collection(
    fixes.map(({ feature, feet }) => ({
      ...feature,
      properties: { text: feature.properties.text, height: feetToMapMeters(feet) },
    })),
  );

const circleAround = ([lon, lat]: [number, number]): [number, number][] => {
  const ring = Array.from({ length: MARKER_SIDES }, (_, i): [number, number] => {
    const p = destinationPoint(lat, lon, (i * 360) / MARKER_SIDES, MARKER_RADIUS_NM);
    return [p.longitude, p.latitude];
  });
  return [...ring, ring[0]];
};

/** Flat cylinders, because circle layers can't be raised. */
export const elevatedMarkers = (fixes: ElevatedFix[]): FeatureCollection<Polygon> =>
  collection(
    fixes.map(({ feature, feet }) => ({
      type: 'Feature' as const,
      geometry: { type: 'Polygon' as const, coordinates: [circleAround(feature.geometry.coordinates)] },
      properties: {
        base: feetToMapMeters(Math.max(0, feet - MARKER_HALF_HEIGHT_FT)),
        top: feetToMapMeters(feet + MARKER_HALF_HEIGHT_FT),
      },
    })),
  );
