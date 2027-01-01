import { ALTITUDE_SCALE, MAX_ALT_VALUE } from '~/lib/defaults';
import type { AltitudeLimits } from '~/lib/mapGeometry';
import { Point } from '~/lib/types';

const MAX_FEET = MAX_ALT_VALUE * 100;

export const NO_LIMITS: AltitudeLimits = { min: null, max: null };

export const exactAltitude = (feet: number): AltitudeLimits => ({ min: feet, max: feet });

/**
 * Height on the 3D map, with the same exaggeration as the sectors. The map is flat at sea level, so
 * what is below it (KTRM is at -114 ft) is drawn on it.
 */
export const feetToMapMeters = (feet: number): number => (Math.max(0, feet) * ALTITUDE_SCALE) / 100;

/** Navdata altitudes are feet (`10000`) or flight levels (`FL240`). */
export const parseAltitude = (value: string | null | undefined): number | null => {
  const match = /^(FL)?\s*(\d+)$/i.exec(value?.trim() ?? '');
  if (!match) return null;
  const feet = Number(match[2]) * (match[1] ? 100 : 1);
  return feet > 0 ? Math.min(feet, MAX_FEET) : null;
};

export const publishedLimits = (point: Point): AltitudeLimits => ({
  min: parseAltitude(point.minAltitude),
  max: parseAltitude(point.maxAltitude),
});
