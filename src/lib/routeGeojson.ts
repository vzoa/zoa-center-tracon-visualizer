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
import { exactAltitude, NO_LIMITS } from '~/lib/altitude';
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
  /** For each fix, its point on the line. */
  fixVertices: LineVertex[];
}

export const buildRouteGeometry = (route: Route): RouteGeometry => {
  const atFix = (coord: [number, number], { identifier, elevation }: RouteFix): LineVertex => ({
    coord,
    name: identifier,
    altitude: elevation === undefined ? NO_LIMITS : exactAltitude(elevation),
  });
  const lineSegments: LineSegment[] = [];
  const fixByKey = new Map<string, { fix: RouteFix; vertex: LineVertex }>();
  // SID exit / STAR entry fixes are labeled by the procedure renderer; exclude
  // them here so we don't double-label at the same coordinate.
  const excludeKeys = new Set<string>();
  if (route.sidExitFix) excludeKeys.add(fixKey(route.sidExitFix));
  if (route.starEntryFix) excludeKeys.add(fixKey(route.starEntryFix));

  const addFix = (fix: RouteFix, vertex: LineVertex) => {
    const key = fixKey(fix);
    if (excludeKeys.has(key)) return;
    const existing = fixByKey.get(key);
    if (!existing) {
      fixByKey.set(key, { fix, vertex });
      return;
    }
    const existingLabelLen = (existing.fix.label ?? existing.fix.identifier).length;
    const newLabelLen = (fix.label ?? fix.identifier).length;
    if (newLabelLen > existingLabelLen) existing.fix = fix;
  };

  for (const segment of route.segments) {
    if (segment.kind === 'direct') {
      if (!isValidCoord(segment.from.lat, segment.from.lon)) continue;
      if (!isValidCoord(segment.to.lat, segment.to.lon)) continue;
      const coords = greatCircleCoords(segment.from.lat, segment.from.lon, segment.to.lat, segment.to.lon);
      const vertices: LineVertex[] = coords.map((coord) => ({ coord }));
      vertices[0] = atFix(coords[0], segment.from);
      vertices[vertices.length - 1] = atFix(coords[coords.length - 1], segment.to);
      lineSegments.push({ vertices, dashed: segment.dashed === true });
      addFix(segment.from, vertices[0]);
      addFix(segment.to, vertices[vertices.length - 1]);
    } else {
      // Airway hops are densely sampled by intermediate fixes, so straight
      // segments between consecutive fixes approximate the great circle well.
      const validFixes = segment.fixes.filter((f) => isValidCoord(f.lat, f.lon));
      if (validFixes.length < 2) continue;
      const vertices: LineVertex[] = [];
      for (const f of validFixes) {
        const previous = vertices[vertices.length - 1];
        const lon = previous ? continuousLon(f.lon, previous.coord[0]) : f.lon;
        vertices.push(atFix([lon, f.lat], f));
      }
      lineSegments.push({ vertices, dashed: false });
      validFixes.forEach((f, i) => addFix(f, vertices[i]));
    }
  }

  const fixes = [...fixByKey.values()];
  const fixFeatures = fixes.map(({ fix }): FixFeature => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [fix.lon, fix.lat] },
    properties: { text: fix.label ?? fix.identifier, identifier: fix.identifier },
  }));

  return { lineSegments, fixFeatures, fixVertices: fixes.map(({ vertex }) => vertex) };
};
