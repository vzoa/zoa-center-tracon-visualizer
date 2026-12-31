import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import { feetToMapMeters } from '~/lib/altitude';
import { OverlayAltitudes } from '~/lib/altitudeProfile';
import { destinationPoint, fixFeatureKey, FixFeature } from '~/lib/mapGeometry';
import { Overlay, pickBetterFix } from '~/lib/overlay';

/** GeoJSON for the 3D map. Heights are in map meters (`feetToMapMeters`). */

const MARKER_RADIUS_NM = 0.25;
const MARKER_SIDES = 16;
/** Markers reach this far above and below their altitude. */
const MARKER_HALF_HEIGHT_FT = 250;

const collection = <G extends LineString | Point | Polygon>(features: Feature<G>[]): FeatureCollection<G> => ({
  type: 'FeatureCollection',
  features,
});

/**
 * One feature per pair of points, with the heights of both ends in `elevation`. The layer
 * interpolates between them over `line-progress`, which is only exact for a line of two points.
 */
export const elevatedLines = (overlay: Overlay, altitudes: OverlayAltitudes): FeatureCollection<LineString> =>
  collection(
    altitudes.lines.flatMap((points, s) =>
      points.slice(1).map((point, i) => ({
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: [points[i].coord, point.coord] },
        properties: {
          dashed: overlay.lineSegments[s].dashed,
          elevation: [points[i].feet, point.feet].map(feetToMapMeters),
        },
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

/** Length of the lines that posts are made of (degrees). Shorter ones can disappear at zoom 5. */
const POST_LENGTH_DEG = 0.0014;

/**
 * Posts from the ground up to the fixes. Each is a line of almost no length that climbs from 0 ft, so
 * that its width is in pixels, unlike that of an extrusion. A line has no width seen along it, so a
 * post is made of two, across each other.
 */
export const fixPosts = (fixes: ElevatedFix[]): FeatureCollection<LineString> =>
  collection(
    fixes
      .filter(({ feet }) => feet > 0)
      .flatMap(({ feature, feet }) => {
        const [lon, lat] = feature.geometry.coordinates;
        const half = POST_LENGTH_DEG / 2;
        return [
          [
            [lon - half, lat],
            [lon + half, lat],
          ],
          [
            [lon, lat - half],
            [lon, lat + half],
          ],
        ].map((coordinates) => ({
          type: 'Feature' as const,
          geometry: { type: 'LineString' as const, coordinates },
          properties: { elevation: [0, feetToMapMeters(feet)] },
        }));
      }),
  );

/** Flat cylinders, because circle layers can't be raised. */
export const elevatedMarkers = (fixes: ElevatedFix[]): FeatureCollection<Polygon> =>
  collection(
    fixes.map(({ feature, feet }) => ({
      type: 'Feature' as const,
      geometry: { type: 'Polygon' as const, coordinates: [circleAround(feature.geometry.coordinates)] },
      properties: {
        base: feetToMapMeters(feet - MARKER_HALF_HEIGHT_FT),
        top: feetToMapMeters(feet + MARKER_HALF_HEIGHT_FT),
      },
    })),
  );
