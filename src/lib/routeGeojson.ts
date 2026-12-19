import {
  continuousLon,
  distanceBetween,
  fixKey,
  FixFeature,
  greatCircleCoords,
  isValidCoord,
  LineSegment,
  LineVertex,
} from '~/lib/mapGeometry';
import { NO_LIMITS } from '~/lib/altitude';
import { Route, RouteFix } from '~/lib/routeTypes';

export const routeTotalNm = (route: Route): number => {
  let total = 0;
  for (const seg of route.segments) {
    if (seg.kind === 'direct') {
      if (!isValidCoord(seg.from.lat, seg.from.lon)) continue;
      if (!isValidCoord(seg.to.lat, seg.to.lon)) continue;
      total += distanceBetween(seg.from.lat, seg.from.lon, seg.to.lat, seg.to.lon);
    } else {
      const fixes = seg.fixes.filter((f) => isValidCoord(f.lat, f.lon));
      for (let i = 1; i < fixes.length; i++) {
        const a = fixes[i - 1];
        const b = fixes[i];
        total += distanceBetween(a.lat, a.lon, b.lat, b.lon);
      }
    }
  }
  return total;
};

export interface RouteGeometry {
  lineSegments: LineSegment[];
  fixFeatures: FixFeature[];
}

export const buildRouteGeometry = (route: Route): RouteGeometry => {
  const altitudeAt = (fix: RouteFix): LineVertex['altitude'] =>
    fix.identifier === route.departure || fix.identifier === route.destination ? 'ground' : NO_LIMITS;
  const lineSegments: LineSegment[] = [];
  const fixByKey = new Map<string, RouteFix>();
  // SID exit / STAR entry fixes are labeled by the procedure renderer; exclude
  // them here so we don't double-label at the same coordinate.
  const excludeKeys = new Set<string>();
  if (route.sidExitFix) excludeKeys.add(fixKey(route.sidExitFix));
  if (route.starEntryFix) excludeKeys.add(fixKey(route.starEntryFix));

  const addFix = (f: RouteFix) => {
    if (!isValidCoord(f.lat, f.lon)) return;
    const key = fixKey(f);
    if (excludeKeys.has(key)) return;
    const existing = fixByKey.get(key);
    if (!existing) {
      fixByKey.set(key, f);
      return;
    }
    const existingLabelLen = (existing.label ?? existing.identifier).length;
    const newLabelLen = (f.label ?? f.identifier).length;
    if (newLabelLen > existingLabelLen) fixByKey.set(key, f);
  };

  for (const segment of route.segments) {
    if (segment.kind === 'direct') {
      if (!isValidCoord(segment.from.lat, segment.from.lon)) continue;
      if (!isValidCoord(segment.to.lat, segment.to.lon)) continue;
      const coords = greatCircleCoords(segment.from.lat, segment.from.lon, segment.to.lat, segment.to.lon);
      const vertices: LineVertex[] = coords.map((coord) => ({ coord }));
      vertices[0].altitude = altitudeAt(segment.from);
      vertices[vertices.length - 1].altitude = altitudeAt(segment.to);
      lineSegments.push({ vertices, dashed: segment.dashed === true });
      addFix(segment.from);
      addFix(segment.to);
    } else {
      // Airway hops are densely sampled by intermediate fixes, so straight
      // segments between consecutive fixes approximate the great circle well.
      const validFixes = segment.fixes.filter((f) => isValidCoord(f.lat, f.lon));
      if (validFixes.length < 2) continue;
      const vertices: LineVertex[] = [];
      for (const f of validFixes) {
        const previous = vertices[vertices.length - 1];
        const lon = previous ? continuousLon(f.lon, previous.coord[0]) : f.lon;
        vertices.push({ coord: [lon, f.lat], altitude: altitudeAt(f) });
      }
      lineSegments.push({ vertices, dashed: false });
      for (const f of validFixes) addFix(f);
    }
  }

  const fixFeatures: FixFeature[] = Array.from(fixByKey.values()).map((f) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [f.lon, f.lat] },
    properties: { text: f.label ?? f.identifier, identifier: f.identifier },
  }));

  return { lineSegments, fixFeatures };
};
