import {
  AppDisplayState,
  CenterAirspaceDisplayState,
  CenterAreaDefinition,
  MapStyle,
  NorthReference,
  SectorCombination,
  TRACON_AIRSPACE_CONFIGS,
  TraconAirspaceConfig,
  TraconAirspaceDisplayState,
  TRACON_AIRPORT_CONFIGS,
  TraconAirportConfig,
  TraconPolyDefinition,
} from '~/lib/types';
import { ALTITUDE_VIEWS, LabelledView } from '~/lib/altitudeView';
import { BASE_MAPS, MAP_STYLES } from '~/lib/config';
import { DEFAULT_MAP_STYLE } from '~/lib/defaults';
import { CENTER_SECTOR_NAMES, sanitizeCombinations, TRACON_SECTOR_NAMES } from '~/lib/sectorCombinations';

/**
 * Compact representation of sector state for URL encoding.
 * Uses delta compression - only includes values that differ from defaults.
 *
 * Structure:
 * - c: { areaIdx: { sectorIdx: [displayed, color?] } } - center sectors
 * - t: { areaIdx: { sectorIdx: [displayed, color?] } } - tracon sectors
 * - tc: { areaIdx: configString } - tracon area selectedConfigs (only non-defaults)
 * - bc, sc, oc, jc: top-level configs (only if different from defaults)
 * - cb: { parentSector: [memberSector, ...] } - combined center sectors, by sector name
 * - tb: { parentSector: [memberSector, ...] } - combined TRACON sectors, by sector name
 *
 * Embed links only (a share link leaves the recipient's own map settings alone):
 * - ms: map style label (only if not the default style)
 * - bm: names of the checked base maps (only if different from the default ones)
 * - nr: 'magnetic' (only if magnetic north is up)
 */
interface CompactSectorState {
  c?: Record<number, Record<number, [number, string?]>>; // center
  t?: Record<number, Record<number, [number, string?]>>; // tracon
  tc?: Record<number, string>; // tracon area selectedConfigs (only non-defaults)
  bc?: string; // bayConfig (only if not 'SFOW')
  sc?: string; // sfoConfig (only if not 'SFOW')
  oc?: string; // oakConfig (only if not 'OAKW')
  jc?: string; // sjcConfig (only if not 'SJCW')
  cb?: Record<string, string[]>; // combined center sectors (only if any)
  tb?: Record<string, string[]>; // combined TRACON sectors (only if any)
  ms?: string; // map style label (embed links)
  bm?: string[]; // checked base maps (embed links)
  nr?: NorthReference; // north reference (embed links)
}

/** The map settings an embed link carries besides the shared sector state. */
export interface MapDisplay {
  mapStyle: MapStyle;
  /** Names of the checked base maps. */
  baseMaps: readonly string[];
  northReference: NorthReference;
}

/** Combined sectors of each facility. */
export interface SectorCombinations {
  center: readonly SectorCombination[];
  tracon: readonly SectorCombination[];
}

/**
 * Top-level config values extracted from URL
 */
export interface URLConfigState {
  bayConfig?: TraconAirspaceConfig;
  sfoConfig?: TraconAirportConfig;
  oakConfig?: TraconAirportConfig;
  sjcConfig?: TraconAirportConfig;
}

// ============================================================================
// Validation Constants and Helpers
// ============================================================================

/** URL parameter name for state - single source of truth */
export const URL_STATE_PARAM = 's';

/** URL parameter that shows one labelled map without any controls: `embed=low|high|tracon`. */
export const URL_EMBED_PARAM = 'embed';

const DEFAULT_BASE_MAP_NAMES = BASE_MAPS.filter((m) => m.showDefault).map((m) => m.name);

/** Validation Set derived from TRACON_AIRSPACE_CONFIGS in types.ts */
const VALID_TRACON_AIRSPACE_CONFIGS = new Set<string>(TRACON_AIRSPACE_CONFIGS);

/** Validation Set derived from TRACON_AIRPORT_CONFIGS in types.ts */
const VALID_TRACON_AIRPORT_CONFIGS = new Set<string>(TRACON_AIRPORT_CONFIGS);

/** Default values for top-level configs (used for delta compression) */
export const DEFAULT_CONFIGS = {
  bayConfig: 'SFOW' as TraconAirspaceConfig,
  sfoConfig: 'SFOW' as TraconAirportConfig,
  oakConfig: 'OAKW' as TraconAirportConfig,
  sjcConfig: 'SJCW' as TraconAirportConfig,
};

/** Check if value is a valid TraconAirspaceConfig */
function isValidTraconAirspaceConfig(value: unknown): value is TraconAirspaceConfig {
  return typeof value === 'string' && VALID_TRACON_AIRSPACE_CONFIGS.has(value);
}

/** Check if value is a valid TraconAirportConfig */
function isValidTraconAirportConfig(value: unknown): value is TraconAirportConfig {
  return typeof value === 'string' && VALID_TRACON_AIRPORT_CONFIGS.has(value);
}

/**
 * Check if value is a valid CSS color string.
 * Accepts: hex (#rgb, #rrggbb, #rrggbbaa), rgb(), rgba()
 */
function isValidColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;

  // Hex colors: #rgb, #rrggbb, or #rrggbbaa (with alpha)
  const hexPattern = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/;
  if (hexPattern.test(value)) return true;

  // rgb/rgba: rgb(r,g,b) or rgba(r,g,b,a)
  const rgbPattern = /^rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(,\s*[\d.]+\s*)?\)$/;
  if (rgbPattern.test(value)) return true;

  return false;
}

/**
 * Validate the structure of a sector map from URL state.
 * Expected: { numericKey: { numericKey: [0|1, optionalColorString?] } }
 */
function isValidSectorMap(obj: unknown): boolean {
  if (typeof obj !== 'object' || obj === null) return false;

  for (const [areaIdx, sectors] of Object.entries(obj)) {
    // Area index must be numeric string
    if (!/^\d+$/.test(areaIdx)) return false;

    if (typeof sectors !== 'object' || sectors === null) return false;

    for (const [sectorIdx, value] of Object.entries(sectors)) {
      // Sector index must be numeric string
      if (!/^\d+$/.test(sectorIdx)) return false;

      // Value must be array
      if (!Array.isArray(value)) return false;

      // First element must be 0 or 1 (displayed flag)
      if (value[0] !== 0 && value[0] !== 1) return false;

      // Second element (if present) must be a string (color)
      if (value.length > 1 && typeof value[1] !== 'string') return false;
    }
  }

  return true;
}

/**
 * Validate the structure of a combined-sectors map from URL state.
 * Expected: { sectorName: [sectorName, ...] }. Sector names are checked later by sanitizeCombinations.
 */
function isValidCombinationMap(obj: unknown): obj is Record<string, string[]> {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return false;
  return Object.values(obj).every((members) => Array.isArray(members) && members.every((m) => typeof m === 'string'));
}

/**
 * Validate the structure of a tracon config map from URL state.
 * Expected: { numericKey: configString }
 */
function isValidTraconConfigMap(obj: unknown): boolean {
  if (typeof obj !== 'object' || obj === null) return false;

  for (const [areaIdx, config] of Object.entries(obj)) {
    if (!/^\d+$/.test(areaIdx)) return false;
    if (typeof config !== 'string') return false;
  }

  return true;
}

// ============================================================================
// URL State Functions
// ============================================================================

/**
 * Get the URL state parameter from the current URL
 */
export function getURLStateParam(): string | null {
  const params = new URLSearchParams(window.location.search);
  return params.get(URL_STATE_PARAM);
}

/**
 * The labelled map to show without any controls, or null for the normal app (no `embed`
 * parameter, or not a map we have).
 */
export function getURLEmbedView(): LabelledView | null {
  const value = new URLSearchParams(window.location.search).get(URL_EMBED_PARAM);
  return ALTITUDE_VIEWS.find((view): view is LabelledView => view !== 'all' && view === value) ?? null;
}

/**
 * Encode AppDisplayState to a URL-safe base64 string.
 * Uses delta compression - only encodes values that differ from defaults.
 * `mapDisplay` is only for embed links.
 */
export function encodeStateToURL(
  state: AppDisplayState,
  centerDefaults: CenterAreaDefinition[],
  traconDefaults: TraconPolyDefinition[],
  configs: {
    bayConfig: TraconAirspaceConfig;
    sfoConfig: TraconAirportConfig;
    oakConfig: TraconAirportConfig;
    sjcConfig: TraconAirportConfig;
  },
  combinations: SectorCombinations = { center: [], tracon: [] },
  mapDisplay?: MapDisplay,
): string {
  const compact: CompactSectorState = {};

  // Process center sectors
  state.centerDisplayStates.forEach((area, areaIdx) => {
    const defaultArea = centerDefaults[areaIdx];
    if (!defaultArea) return;

    area.sectors.forEach((sector, sectorIdx) => {
      const defaultSector = defaultArea.sectors[sectorIdx];
      if (!defaultSector) return;

      // Include if displayed OR color changed from default
      if (sector.isDisplayed || sector.color !== defaultSector.defaultColor) {
        if (!compact.c) compact.c = {};
        if (!compact.c[areaIdx]) compact.c[areaIdx] = {};

        if (sector.color === defaultSector.defaultColor) {
          compact.c[areaIdx][sectorIdx] = [sector.isDisplayed ? 1 : 0];
        } else {
          compact.c[areaIdx][sectorIdx] = [sector.isDisplayed ? 1 : 0, sector.color];
        }
      }
    });
  });

  // Process TRACON sectors and selectedConfigs
  state.areaDisplayStates.forEach((area, areaIdx) => {
    const defaultDef = traconDefaults[areaIdx];
    if (!defaultDef) return;

    // Track selectedConfig if different from default (delta compression)
    if (area.selectedConfig !== defaultDef.polys.defaultConfig) {
      if (!compact.tc) compact.tc = {};
      compact.tc[areaIdx] = area.selectedConfig;
    }

    area.sectors.forEach((sector, sectorIdx) => {
      const defaultSector = defaultDef.polys.sectorConfigs[sectorIdx];
      if (!defaultSector) return;

      // Include if displayed OR color changed from default
      if (sector.isDisplayed || sector.color !== defaultSector.defaultColor) {
        if (!compact.t) compact.t = {};
        if (!compact.t[areaIdx]) compact.t[areaIdx] = {};

        if (sector.color === defaultSector.defaultColor) {
          compact.t[areaIdx][sectorIdx] = [sector.isDisplayed ? 1 : 0];
        } else {
          compact.t[areaIdx][sectorIdx] = [sector.isDisplayed ? 1 : 0, sector.color];
        }
      }
    });
  });

  // Include top-level configs only if different from defaults (delta compression)
  if (configs.bayConfig !== DEFAULT_CONFIGS.bayConfig) {
    compact.bc = configs.bayConfig;
  }
  if (configs.sfoConfig !== DEFAULT_CONFIGS.sfoConfig) {
    compact.sc = configs.sfoConfig;
  }
  if (configs.oakConfig !== DEFAULT_CONFIGS.oakConfig) {
    compact.oc = configs.oakConfig;
  }
  if (configs.sjcConfig !== DEFAULT_CONFIGS.sjcConfig) {
    compact.jc = configs.sjcConfig;
  }

  if (combinations.center.length > 0) compact.cb = toCombinationMap(combinations.center);
  if (combinations.tracon.length > 0) compact.tb = toCombinationMap(combinations.tracon);

  if (mapDisplay) {
    const { mapStyle, baseMaps, northReference } = mapDisplay;
    if (mapStyle.label !== DEFAULT_MAP_STYLE.label) compact.ms = mapStyle.label;
    if (BASE_MAPS.some((m) => baseMaps.includes(m.name) !== m.showDefault)) compact.bm = [...baseMaps];
    if (northReference === 'magnetic') compact.nr = northReference;
  }

  // If nothing differs from defaults, return empty string
  if (Object.keys(compact).length === 0) {
    return '';
  }

  // Base64 encode with URL-safe characters
  const json = JSON.stringify(compact);
  return btoa(json).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Decode a URL state string back to CompactSectorState.
 * Returns null if the parameter is missing, empty, or malformed.
 * Performs thorough validation of the JSON structure.
 */
export function decodeStateFromURL(urlParam: string | null): CompactSectorState | null {
  if (!urlParam) return null;

  try {
    // Restore base64 padding and standard characters
    let base64 = urlParam.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';

    const json = atob(base64);
    const parsed = JSON.parse(json);

    // Validate root object
    if (typeof parsed !== 'object' || parsed === null) return null;

    // Validate sector maps structure
    if (parsed.c !== undefined && !isValidSectorMap(parsed.c)) {
      console.warn('Invalid center sector map structure in URL state');
      return null;
    }
    if (parsed.t !== undefined && !isValidSectorMap(parsed.t)) {
      console.warn('Invalid TRACON sector map structure in URL state');
      return null;
    }

    // Validate tracon configs - support both old array format and new object format
    if (parsed.tc !== undefined) {
      if (Array.isArray(parsed.tc)) {
        // Legacy array format - convert to object format
        const tcObj: Record<number, string> = {};
        parsed.tc.forEach((config: string | null, idx: number) => {
          if (config) tcObj[idx] = config;
        });
        parsed.tc = tcObj;
      } else if (!isValidTraconConfigMap(parsed.tc)) {
        console.warn('Invalid TRACON configs in URL state');
        return null;
      }
    }

    // Validate config strings
    if (parsed.bc !== undefined && typeof parsed.bc !== 'string') return null;
    if (parsed.sc !== undefined && typeof parsed.sc !== 'string') return null;
    if (parsed.oc !== undefined && typeof parsed.oc !== 'string') return null;
    if (parsed.jc !== undefined && typeof parsed.jc !== 'string') return null;

    // A malformed combination map drops only those combinations, not the rest of the shared state.
    if (parsed.cb !== undefined && !isValidCombinationMap(parsed.cb)) {
      console.warn('Invalid combined center sectors in URL state');
      delete parsed.cb;
    }
    if (parsed.tb !== undefined && !isValidCombinationMap(parsed.tb)) {
      console.warn('Invalid combined TRACON sectors in URL state');
      delete parsed.tb;
    }

    return parsed as CompactSectorState;
  } catch (e) {
    console.warn('Failed to decode URL state:', e);
    return null;
  }
}

/**
 * Extract top-level config values from decoded URL state.
 * Validates config values and returns defaults for missing/invalid values.
 */
export function getURLConfigState(urlState: CompactSectorState | null): URLConfigState {
  if (!urlState) return {};

  // Only return configs that are present and valid in the URL state
  // Missing configs mean "use default" (delta compression)
  const result: URLConfigState = {};

  if (urlState.bc !== undefined && isValidTraconAirspaceConfig(urlState.bc)) {
    result.bayConfig = urlState.bc;
  }
  if (urlState.sc !== undefined && isValidTraconAirportConfig(urlState.sc)) {
    result.sfoConfig = urlState.sc;
  }
  if (urlState.oc !== undefined && isValidTraconAirportConfig(urlState.oc)) {
    result.oakConfig = urlState.oc;
  }
  if (urlState.jc !== undefined && isValidTraconAirportConfig(urlState.jc)) {
    result.sjcConfig = urlState.jc;
  }

  return result;
}

/** Map settings of an embed link; missing or unknown values are the defaults. */
export function getURLMapDisplay(urlState: CompactSectorState | null): MapDisplay {
  const baseMaps: unknown = urlState?.bm;
  return {
    mapStyle: MAP_STYLES.find((s) => s.label === urlState?.ms) ?? DEFAULT_MAP_STYLE,
    baseMaps: Array.isArray(baseMaps)
      ? BASE_MAPS.map((m) => m.name).filter((name) => baseMaps.includes(name))
      : DEFAULT_BASE_MAP_NAMES,
    northReference: urlState?.nr === 'magnetic' ? 'magnetic' : 'true',
  };
}

const toCombinationMap = (combinations: readonly SectorCombination[]): Record<string, string[]> =>
  Object.fromEntries(combinations.map((c) => [c.parent, [...c.children]]));

const fromCombinationMap = (map: Record<string, string[]> | undefined, sectorNames: ReadonlySet<string>) =>
  sanitizeCombinations(
    Object.entries(map ?? {}).map(([parent, children]) => ({ parent, children })),
    sectorNames,
  );

/**
 * Combined center and TRACON sectors from decoded URL state. A link without any for a facility
 * shares none for it.
 */
export function getURLCombinations(urlState: CompactSectorState): {
  center: SectorCombination[];
  tracon: SectorCombination[];
} {
  return {
    center: fromCombinationMap(urlState.cb, CENTER_SECTOR_NAMES),
    tracon: fromCombinationMap(urlState.tb, TRACON_SECTOR_NAMES),
  };
}

/**
 * Apply URL state to create a full AppDisplayState.
 * Starts with defaults and applies overrides from the URL state.
 * Validates colors before applying them.
 */
export function applyURLStateToDefaults(
  urlState: CompactSectorState,
  centerDefaults: CenterAreaDefinition[],
  traconDefaults: TraconPolyDefinition[],
  createCenterDefaultState: (area: CenterAreaDefinition) => CenterAirspaceDisplayState,
  createTraconDefaultState: (polys: TraconPolyDefinition['polys']) => TraconAirspaceDisplayState,
): AppDisplayState {
  // Start with default state
  const state: AppDisplayState = {
    centerDisplayStates: centerDefaults.map(createCenterDefaultState),
    areaDisplayStates: traconDefaults.map((p) => createTraconDefaultState(p.polys)),
  };

  // Apply center overrides with bounds checking
  if (urlState.c) {
    for (const [areaIdxStr, sectors] of Object.entries(urlState.c)) {
      const areaIdx = parseInt(areaIdxStr, 10);
      if (isNaN(areaIdx) || areaIdx < 0 || areaIdx >= state.centerDisplayStates.length) continue;

      const area = state.centerDisplayStates[areaIdx];
      for (const [sectorIdxStr, value] of Object.entries(sectors)) {
        const sectorIdx = parseInt(sectorIdxStr, 10);
        if (isNaN(sectorIdx) || sectorIdx < 0 || sectorIdx >= area.sectors.length) continue;
        if (!Array.isArray(value)) continue;

        area.sectors[sectorIdx].isDisplayed = value[0] === 1;
        // Only apply color if it's a valid color format
        if (value[1] !== undefined) {
          if (isValidColor(value[1])) {
            area.sectors[sectorIdx].color = value[1];
          } else {
            console.warn(`Invalid color "${value[1]}" in URL state, using default`);
          }
        }
      }
    }
  }

  // Apply TRACON area selectedConfigs with validation (now object format)
  if (urlState.tc) {
    for (const [areaIdxStr, config] of Object.entries(urlState.tc)) {
      const areaIdx = parseInt(areaIdxStr, 10);
      if (isNaN(areaIdx) || areaIdx < 0 || areaIdx >= state.areaDisplayStates.length) continue;
      if (isValidTraconAirspaceConfig(config)) {
        state.areaDisplayStates[areaIdx].selectedConfig = config;
      }
    }
  }

  // Apply TRACON sector overrides with bounds checking
  if (urlState.t) {
    for (const [areaIdxStr, sectors] of Object.entries(urlState.t)) {
      const areaIdx = parseInt(areaIdxStr, 10);
      if (isNaN(areaIdx) || areaIdx < 0 || areaIdx >= state.areaDisplayStates.length) continue;

      const area = state.areaDisplayStates[areaIdx];
      for (const [sectorIdxStr, value] of Object.entries(sectors)) {
        const sectorIdx = parseInt(sectorIdxStr, 10);
        if (isNaN(sectorIdx) || sectorIdx < 0 || sectorIdx >= area.sectors.length) continue;
        if (!Array.isArray(value)) continue;

        area.sectors[sectorIdx].isDisplayed = value[0] === 1;
        // Only apply color if it's a valid color format
        if (value[1] !== undefined) {
          if (isValidColor(value[1])) {
            area.sectors[sectorIdx].color = value[1];
          } else {
            console.warn(`Invalid color "${value[1]}" in URL state, using default`);
          }
        }
      }
    }
  }

  return state;
}
