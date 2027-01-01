import { MapStyle, Settings } from '~/lib/types';

/** Multiplier to convert minAlt/maxAlt (100s of feet) to meters, with a visual amplification factor. */
export const ALTITUDE_SCALE = 100 * 0.3048 * 3.0; // ≈ 91.44
/** Cap for maxAlt: 999 (unlimited) → FL600. */
export const MAX_ALT_VALUE = 600;

export const DEFAULT_MAP_STYLE: MapStyle = {
  value: 'mapbox://styles/mapbox/empty-v9',
  label: 'Empty',
  disabled: false,
};

/** Tilt of the map in 3D mode. */
export const PITCH_3D = 50;
/** Extra bearing applied on top of the north reference when the map is in 3D mode. */
export const BEARING_3D_OFFSET = -15;

/** Cruise altitude of routes in 3D and the side view, in feet. */
export const DEFAULT_CRUISE_ALTITUDE = 35000;
export const MIN_CRUISE_ALTITUDE = 1000;
export const MAX_CRUISE_ALTITUDE = MAX_ALT_VALUE * 100;

export const DEFAULT_SETTINGS: Settings = {
  popup: {
    showUncheckedSectors: false,
    uncheckedSectorsInVisibleSectorsOnly: false,
    followMouse: true,
    expandCombinedSectors: false,
  },
  route: {
    cruiseAltitude: DEFAULT_CRUISE_ALTITUDE,
  },
};
