import {
  ArrowFeature,
  fixFeatureKey,
  FixFeature,
  LineSegment,
  LineVertex,
} from '~/lib/mapGeometry';
import { Procedure, Sequence } from '~/lib/types';
import { buildSequenceGeometry, sequenceLayerId } from '~/lib/procedureGeojson';
import { isRouteRelevantSequence } from '~/lib/routeFilter';
import { DisplayedRoute, Route } from '~/lib/routeTypes';
import { buildRouteGeometry } from '~/lib/routeGeojson';

export type OverlayKind = 'sid' | 'star' | 'app' | 'route';

export const KIND_LINE_COLOR: Record<OverlayKind, string> = {
  sid: '#10b981',
  star: '#f59e0b',
  app: '#a855f7',
  route: '#3b82f6',
};

export const LINE_WIDTH = 3;
export const CASING_WIDTH = LINE_WIDTH + 2;
export const DASH_PATTERN: [number, number] = [4, 3];

export interface Overlay {
  // Used as the Mapbox source-id suffix; must be unique across simultaneously-
  // rendered overlays.
  id: string;
  kind: OverlayKind;
  /** Line color, when it isn't the color of the kind. */
  color?: string;
  lineSegments: LineSegment[];
  arrowFeatures: ArrowFeature[];
  fixFeatures: FixFeature[];
  /** For each fix, its point on the line. The only fix of a sequence has no line. */
  fixVertices: LineVertex[];
}

// One Overlay per sequence, kept: with new objects on every run of the overlays memo, Mapbox would
// remove and add every source and layer. Routes that file the same SID or STAR with different
// transitions get the same overlays for the sequences they share.
const sequenceOverlayCache = new WeakMap<Sequence, Overlay>();

const buildSequenceOverlay = (procedure: Procedure, sequence: Sequence): Overlay => {
  const cached = sequenceOverlayCache.get(sequence);
  if (cached) return cached;
  const { kind, magneticCorrection = 0, elevation = 0 } = procedure;
  const geom = buildSequenceGeometry(sequence, kind, magneticCorrection, elevation);
  const overlay: Overlay = {
    id: sequenceLayerId(procedure, sequence),
    kind,
    lineSegments: geom.lineSegments,
    arrowFeatures: geom.arrowFeatures,
    fixFeatures: geom.fixFeatures,
    fixVertices: geom.fixVertices,
  };
  sequenceOverlayCache.set(sequence, overlay);
  return overlay;
};

export const buildProcedureOverlays = (procedure: Procedure): Overlay[] =>
  procedure.sequences.map((sequence) => buildSequenceOverlay(procedure, sequence));

const filterProcedureForRoute = (procedure: Procedure, transition: string | null): Procedure => ({
  ...procedure,
  sequences: procedure.sequences.filter((s) => isRouteRelevantSequence(s, procedure.identifier, transition)),
});

/** The SID and STAR of a route, with only the sequences that the route can use. */
export const routeProcedures = (route: Route): Procedure[] => {
  const procedures: Procedure[] = [];
  if (route.sidProcedure) procedures.push(filterProcedureForRoute(route.sidProcedure, route.sidTransition));
  if (route.starProcedure) procedures.push(filterProcedureForRoute(route.starProcedure, route.starTransition));
  return procedures;
};

const routeOverlayCache = new WeakMap<DisplayedRoute, Overlay>();

export const buildRouteOverlay = (entry: DisplayedRoute): Overlay => {
  const cached = routeOverlayCache.get(entry);
  if (cached) return cached;
  const geom = buildRouteGeometry(entry.route);
  const overlay: Overlay = {
    id: entry.id,
    kind: 'route',
    color: entry.color,
    lineSegments: geom.lineSegments,
    arrowFeatures: [],
    fixFeatures: geom.fixFeatures,
    fixVertices: geom.fixVertices,
  };
  routeOverlayCache.set(entry, overlay);
  return overlay;
};

/**
 * Keeps one overlay per id, because Mapbox rejects a second source with the same id. The last one
 * wins, so pass the overlays of the newest build last: it has the most nav data, because every build
 * loads what failed before and keeps what has loaded.
 */
export const uniqueOverlays = (overlays: Overlay[]): Overlay[] => [
  ...new Map(overlays.map((o) => [o.id, o])).values(),
];

export const pickBetterFix = (a: FixFeature, b: FixFeature): FixFeature =>
  b.properties.text.length > a.properties.text.length ? b : a;

export const aggregateOverlayFixFeatures = (overlays: Overlay[]): FixFeature[] => {
  const bestByKey = new Map<string, FixFeature>();
  for (const overlay of overlays) {
    for (const feat of overlay.fixFeatures) {
      if (!feat.properties.identifier) continue;
      const key = fixFeatureKey(feat);
      const existing = bestByKey.get(key);
      bestByKey.set(key, existing ? pickBetterFix(existing, feat) : feat);
    }
  }
  return Array.from(bestByKey.values());
};
