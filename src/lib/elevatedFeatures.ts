import type { Feature, FeatureCollection, LineString, Point } from 'geojson';
import { feetToMapMeters } from '~/lib/altitude';
import { OverlayAltitudes } from '~/lib/altitudeProfile';
import { fixFeatureKey, FixFeature } from '~/lib/mapGeometry';
import { Overlay, pickBetterFix } from '~/lib/overlay';
import { cutAtSectors, isPointInside, SectorVolume } from '~/lib/sectorVolumes';

/** GeoJSON for the 3D map. Heights are in map meters (`feetToMapMeters`). */

/** Fixes at the same place are marked once when their altitudes are closer than this. */
const SAME_ALTITUDE_FT = 500;

const collection = <G extends LineString | Point>(features: Feature<G>[]): FeatureCollection<G> => ({
  type: 'FeatureCollection',
  features,
});

/**
 * One feature per pair of points, with the heights of both ends in `elevation`. The layer
 * interpolates between them over `line-progress`, which is only exact for a line of two points.
 * Also cut where the line enters or leaves the `sectors`.
 */
export const elevatedLines = (
  overlay: Overlay,
  altitudes: OverlayAltitudes,
  sectors: SectorVolume[],
): FeatureCollection<LineString> =>
  collection(
    altitudes.lines.flatMap((points, s) =>
      points
        .slice(1)
        .flatMap((point, i) => cutAtSectors(points[i], point, sectors))
        .map(({ points: ends, inside }) => ({
          type: 'Feature' as const,
          geometry: { type: 'LineString' as const, coordinates: ends.map((p) => p.coord) },
          properties: {
            dashed: overlay.lineSegments[s].dashed,
            inside,
            elevation: ends.map((p) => feetToMapMeters(p.feet)),
          },
        })),
    ),
  );

export const elevatedArrows = (
  overlay: Overlay,
  altitudes: OverlayAltitudes,
  sectors: SectorVolume[],
): FeatureCollection<LineString> =>
  collection(
    overlay.arrowFeatures.map((arrow, i) => {
      const feet = altitudes.arrows[i];
      const tip = arrow.geometry.coordinates[1];
      return {
        ...arrow,
        properties: { inside: isPointInside({ coord: tip, feet }, sectors), height: feetToMapMeters(feet) },
      };
    }),
  );

export interface ElevatedFix {
  feature: FixFeature;
  feet: number;
}

/**
 * The fixes to mark. Lines can pass a fix at different altitudes, and then it is marked on each of
 * them. Dots that would overlap are merged, with the richest label.
 */
export const uniqueElevatedFixes = (fixes: ElevatedFix[]): ElevatedFix[] => {
  const byKey = new Map<string, ElevatedFix[]>();
  for (const fix of fixes) {
    if (!fix.feature.properties.identifier) continue;
    const key = fixFeatureKey(fix.feature);
    const marked = byKey.get(key) ?? [];
    byKey.set(key, marked);
    const same = marked.find((m) => Math.abs(m.feet - fix.feet) < SAME_ALTITUDE_FT);
    if (same) same.feature = pickBetterFix(same.feature, fix.feature);
    else marked.push({ ...fix });
  }
  return [...byKey.values()].flat();
};

/** For the dots and labels. */
export const elevatedPoints = (fixes: ElevatedFix[]): FeatureCollection<Point> =>
  collection(
    fixes.map(({ feature, feet }) => ({
      ...feature,
      properties: { text: feature.properties.text, height: feetToMapMeters(feet) },
    })),
  );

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
