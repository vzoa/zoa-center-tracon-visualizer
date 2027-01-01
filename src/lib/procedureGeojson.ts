import { FixDescription, LegType, Point, Procedure, ProcedureKind, Sequence } from '~/lib/types';
import { exactAltitude, publishedLimits } from '~/lib/altitude';
import {
  AltitudeLimits,
  angleDifference,
  ARC_DISTANCE_NM,
  ARC_THRESHOLD_DEG,
  ArrowFeature,
  ARROW_LEGTYPES,
  bearingBetween,
  destinationPoint,
  distanceBetween,
  dmeArc,
  FixFeature,
  generateArcPoints,
  isValidCoord,
  LineSegment,
  LineVertex,
  manualLegTip,
  radiusToFixArc,
  runwayHeading,
  SequenceGeometry,
  toTrue,
} from '~/lib/mapGeometry';

const SID_SKIP_LEGTYPES: LegType[] = ['HeadingToAltitude', 'CourseToAltitude'];
const MISSED_APPROACH_STOPPERS: FixDescription[] = ['MissedApproach', 'MissedApproachFirstLeg'];

const ARROW_WING_LENGTH_NM = 0.6;
const ARROW_WING_ANGLE_DEG = 30;

export const makeAltitudesString = (minAlt?: string | null, maxAlt?: string | null) => {
  if (minAlt && maxAlt) {
    if (minAlt === maxAlt) return `\n${minAlt}`;
    return `\n${maxAlt}\n${minAlt}`;
  }
  if (minAlt) return `\nAoA ${minAlt}`;
  if (maxAlt) return `\nAoB ${maxAlt}`;
  return '';
};

const appLabelSuffix = (descriptions: FixDescription[]): string => {
  if (descriptions.includes('InitialApproach')) return ' (IAF)';
  if (descriptions.includes('IntermediateApproach')) return ' (IF)';
  if (descriptions.includes('FinalApproach')) return ' (FAF)';
  return '';
};

export const formatFixLabel = (point: Point, kind: ProcedureKind): string => {
  const base = point.identifier ?? '';
  const suffix = kind === 'app' ? appLabelSuffix(point.descriptions) : '';
  return `${base}${suffix}${makeAltitudesString(point.minAltitude, point.maxAltitude)}`;
};

const hasCoords = (p: Point): p is Point & { latitude: number; longitude: number } =>
  isValidCoord(p.latitude, p.longitude);

const isMissedApproachBoundary = (point: Point): boolean =>
  point.descriptions.some((d) => MISSED_APPROACH_STOPPERS.includes(d));

const isRunwayThreshold = (point: Point): boolean => point.descriptions.includes('RunwayHelipad');

const flushSegment = (
  segments: LineSegment[],
  vertices: LineVertex[],
  dashed: boolean,
): void => {
  if (vertices.length >= 2) segments.push({ vertices, dashed });
};

/** Points between two fixes, where no altitude is published. */
const verticesOf = (coords: [number, number][]): LineVertex[] => coords.map((coord) => ({ coord }));

/** A runway threshold sometimes has a published altitude. Without one, it is at the airport's elevation. */
const runwayAltitude = (point: Point, elevation: number): AltitudeLimits => {
  const limits = publishedLimits(point);
  return limits.min === null && limits.max === null ? exactAltitude(elevation) : limits;
};

/** The vertices between two consecutive fixes when the leg to the second one is curved. */
const curvedLegCoords = (
  from: Point | undefined,
  to: Point & { latitude: number; longitude: number },
  magneticCorrection: number,
): [number, number][] => {
  if (!from || !hasCoords(from)) return [];
  const course = toTrue(to.course, magneticCorrection);
  if (to.legType === 'ConstantRadiusArc') return radiusToFixArc(from, to, course);
  if (to.legType === 'ArcToFix') return dmeArc(from, to, course);
  return [];
};

export const buildSequenceGeometry = (
  sequence: Sequence,
  kind: ProcedureKind,
  magneticCorrection: number = 0,
  elevation: number = 0,
): SequenceGeometry => {
  const lineSegments: LineSegment[] = [];
  const fixFeatures: FixFeature[] = [];
  const fixVertices: LineVertex[] = [];
  const arrowFeatures: ArrowFeature[] = [];

  let currentVertices: LineVertex[] = [];
  let previous: { latitude: number; longitude: number } | null = null;
  let dashOrigin: [number, number] | null = null;
  let isAtRunwayOrigin = false;

  if (kind === 'sid' && sequence.runwayOrigin) {
    currentVertices.push({
      coord: [sequence.runwayOrigin.longitude, sequence.runwayOrigin.latitude],
      altitude: exactAltitude(elevation),
    });
    previous = {
      latitude: sequence.runwayOrigin.latitude,
      longitude: sequence.runwayOrigin.longitude,
    };
    isAtRunwayOrigin = true;
  }

  for (const [index, point] of sequence.points.entries()) {
    if (kind === 'app' && isMissedApproachBoundary(point)) {
      if (isRunwayThreshold(point) && hasCoords(point)) {
        const vertex: LineVertex = {
          coord: [point.longitude, point.latitude],
          name: point.identifier ?? undefined,
          altitude: runwayAltitude(point, elevation),
        };
        currentVertices.push(vertex);
        fixVertices.push(vertex);
        fixFeatures.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [point.longitude, point.latitude] },
          properties: { text: formatFixLabel(point, kind), identifier: point.identifier ?? '' },
        });
      }
      break;
    }

    if (kind === 'sid' && SID_SKIP_LEGTYPES.includes(point.legType)) continue;

    if (ARROW_LEGTYPES.includes(point.legType)) {
      if (previous) {
        const { tip, arc, courseTrue } = manualLegTip(
          previous,
          point.course,
          magneticCorrection,
          isAtRunwayOrigin ? sequence.transition ?? null : null,
        );
        if (arc) currentVertices.push(...verticesOf(arc.coords));
        currentVertices.push({ coord: [tip.longitude, tip.latitude] });
        flushSegment(lineSegments, currentVertices, false);
        currentVertices = [];

        const backBearing = (courseTrue + 180) % 360;
        const leftWing = destinationPoint(
          tip.latitude,
          tip.longitude,
          (backBearing - ARROW_WING_ANGLE_DEG + 360) % 360,
          ARROW_WING_LENGTH_NM,
        );
        const rightWing = destinationPoint(
          tip.latitude,
          tip.longitude,
          (backBearing + ARROW_WING_ANGLE_DEG) % 360,
          ARROW_WING_LENGTH_NM,
        );
        arrowFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [leftWing.longitude, leftWing.latitude],
              [tip.longitude, tip.latitude],
              [rightWing.longitude, rightWing.latitude],
            ],
          },
          properties: {},
        });

        dashOrigin = [tip.longitude, tip.latitude];
        previous = tip;
      }
      isAtRunwayOrigin = false;
      continue;
    }

    if (!hasCoords(point)) continue;

    const coord: [number, number] = [point.longitude, point.latitude];
    const vertex: LineVertex = { coord, name: point.identifier ?? undefined, altitude: publishedLimits(point) };

    if (dashOrigin) {
      lineSegments.push({ vertices: [{ coord: dashOrigin }, vertex], dashed: true });
      dashOrigin = null;
      currentVertices = [vertex];
    } else {
      // Arc from runway if the angle to this fix is steep
      if (isAtRunwayOrigin && previous) {
        const rwyHdgMag = runwayHeading(sequence.transition);
        if (rwyHdgMag !== null) {
          // bearingBetween returns true; convert rwyHdg to true so both
          // operands live in the same domain.
          const rwyHdgTrue = toTrue(rwyHdgMag, magneticCorrection);
          const bearing = bearingBetween(
            previous.latitude,
            previous.longitude,
            point.latitude,
            point.longitude,
          );
          if (angleDifference(rwyHdgTrue, bearing) > ARC_THRESHOLD_DEG) {
            const dist = distanceBetween(
              previous.latitude,
              previous.longitude,
              point.latitude,
              point.longitude,
            );
            const arcDist = Math.min(dist / 2, ARC_DISTANCE_NM);
            const arc = generateArcPoints(previous, rwyHdgTrue, bearing, arcDist);
            currentVertices.push(...verticesOf(arc.coords));
          }
        }
      }
      const curve = curvedLegCoords(sequence.points[index - 1], point, magneticCorrection);
      currentVertices.push(...verticesOf(curve), vertex);
    }

    fixVertices.push(vertex);
    fixFeatures.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: coord },
      properties: { text: formatFixLabel(point, kind), identifier: point.identifier ?? '' },
    });
    previous = { latitude: point.latitude, longitude: point.longitude };
    isAtRunwayOrigin = false;
  }

  flushSegment(lineSegments, currentVertices, false);

  return { lineSegments, fixFeatures, fixVertices, arrowFeatures };
};

export const procedureKey = (procedure: Procedure): string =>
  `${procedure.kind}:${procedure.airport}:${procedure.identifier}`;

export const sequenceLayerId = (procedure: Procedure, sequence: Sequence): string => {
  const transition = sequence.transition ? sequence.transition : 'null';
  return `${procedure.kind}-${procedure.airport}-${procedure.identifier}-${transition}`;
};
