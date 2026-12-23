import colorString from 'color-string';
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
import { BitReader, bitWidth, BitWriter, createBitReader, createBitWriter } from '~/lib/bitPacking';
import { BASE_MAPS, MAP_STYLES } from '~/lib/config';
import { DEFAULT_MAP_STYLE } from '~/lib/defaults';
import {
  buildOwnerMap,
  CENTER_SECTOR_NAMES,
  sanitizeCombinations,
  TRACON_SECTOR_NAMES,
} from '~/lib/sectorCombinations';

/**
 * The state in a link, as decodeStateFromURL returns it. Values that are missing are the defaults.
 * New links are bit-packed (see encodeStateToURL). Links made before that are this structure as
 * JSON, and keep working.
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

/**
 * First byte of a packed link. A JSON link starts with `{` there, so this can't become 0x7b.
 *
 * Packed links store everything by position: the sectors in CENTER_POLY_DEFINITIONS and
 * TRACON_POLY_DEFINITIONS, and the entries of TRACON_AIRSPACE_CONFIGS, TRACON_AIRPORT_CONFIGS,
 * MAP_STYLES and BASE_MAPS. Adding, removing or reordering sectors, or reordering any of the
 * other lists, changes what the bits of existing links mean. Raise this number when doing that, so
 * those links are ignored instead of showing the wrong sectors. Adding to the end of the other
 * lists is fine while the index still fits in the widths below.
 */
const PACKED_VERSION = 1;
const JSON_FIRST_BYTE = '{'.charCodeAt(0);

const VERSION_BITS = 8;
const COLOR_BITS = 24;
const CONFIG_BITS = 4;
const MAP_STYLE_BITS = 4;
const BASE_MAPS_BITS = 8;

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

/** `color` as a 24-bit number, or null if it isn't a color. Drops alpha, which the color picker can't set. */
function toRgbNumber(color: string): number | null {
  const rgb = colorString.get.rgb(color);
  return rgb && (rgb[0] << 16) | (rgb[1] << 8) | rgb[2];
}

/** Writes the position of `value` in `values`, or of `fallback` if it isn't one of them. */
function writeChoice<T>(out: BitWriter, values: readonly T[], value: T, fallback: T, width: number) {
  const index = values.indexOf(value);
  out.write(index === -1 ? values.indexOf(fallback) : index, width);
}

function readChoice<T>(bits: BitReader, values: readonly T[], width: number): T {
  const index = bits.read(width);
  if (index >= values.length) throw new RangeError(`Unknown choice ${index}`);
  return values[index];
}

/**
 * One facility's combinations: whether there are any and, if so, the owner of each sector as its
 * position in `sectorNames` plus one, or 0 for none. A parent owns itself, which keeps a parent
 * without members.
 */
function writeCombinations(out: BitWriter, combinations: readonly SectorCombination[], sectorNames: string[]) {
  out.writeFlag(combinations.length > 0);
  if (combinations.length === 0) return;

  const owners = buildOwnerMap(combinations);
  for (const name of sectorNames) {
    const owner = owners.get(name);
    out.write(owner === undefined ? 0 : sectorNames.indexOf(owner) + 1, bitWidth(sectorNames.length));
  }
}

function readCombinations(bits: BitReader, sectorNames: string[]): Record<string, string[]> | undefined {
  if (!bits.readFlag()) return undefined;

  const map: Record<string, string[]> = {};
  for (const name of sectorNames) {
    const owner = readChoice(bits, [null, ...sectorNames], bitWidth(sectorNames.length));
    if (owner === null) continue;
    map[owner] ??= [];
    if (owner !== name) map[owner].push(name);
  }
  return map;
}

const centerSectorNames = (areas: CenterAreaDefinition[]) => areas.flatMap((a) => a.sectors.map((s) => s.sectorName));

const traconSectorNames = (areas: TraconPolyDefinition[]): string[] =>
  areas.flatMap((a) => a.polys.sectorConfigs.map((s) => s.sectorName));

/**
 * Encode the state for a link, as URL-safe base64 of these bits (unpackState reads them back):
 * - version (8)
 * - per sector, center sectors first: checked (1)
 * - any changed colors (1); if so, per sector: changed (1) and, if so, RGB (24)
 * - bay (4), SFO (4), OAK (4) and SJC (4) configs
 * - any TRACON area not on its default config (1); if so, per area: config (4)
 * - center combinations, then TRACON combinations (see writeCombinations)
 * - map settings (1), only in embed links (`mapDisplay`); if so: map style (4), checked base maps
 *   (8, first one in the lowest bit), magnetic north (1)
 *
 * The top-level configs are always there, so a link also sets the recipient's configs when they are
 * the defaults.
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
  const out = createBitWriter();
  out.write(PACKED_VERSION, VERSION_BITS);

  // Go by the sector definitions, not by the state: a state saved before a sector was added has
  // fewer sectors, which would shift everything after it.
  const sectorStates = new Map(
    [...state.centerDisplayStates, ...state.areaDisplayStates].flatMap((area) =>
      area.sectors.map((s) => [s.name as string, s] as const),
    ),
  );
  const sectors = [
    ...centerDefaults.flatMap((a) => a.sectors),
    ...traconDefaults.flatMap((a) => a.polys.sectorConfigs),
  ].map(({ sectorName, defaultColor }) => {
    const sector = sectorStates.get(sectorName);
    const color = toRgbNumber(sector?.color ?? defaultColor);
    return {
      isDisplayed: sector?.isDisplayed ?? false,
      changedColor: color === toRgbNumber(defaultColor) ? null : color,
    };
  });

  for (const { isDisplayed } of sectors) out.writeFlag(isDisplayed);

  const hasChangedColors = sectors.some((s) => s.changedColor !== null);
  out.writeFlag(hasChangedColors);
  if (hasChangedColors) {
    for (const { changedColor } of sectors) {
      out.writeFlag(changedColor !== null);
      if (changedColor !== null) out.write(changedColor, COLOR_BITS);
    }
  }

  writeChoice(out, TRACON_AIRSPACE_CONFIGS, configs.bayConfig, DEFAULT_CONFIGS.bayConfig, CONFIG_BITS);
  writeChoice(out, TRACON_AIRPORT_CONFIGS, configs.sfoConfig, DEFAULT_CONFIGS.sfoConfig, CONFIG_BITS);
  writeChoice(out, TRACON_AIRPORT_CONFIGS, configs.oakConfig, DEFAULT_CONFIGS.oakConfig, CONFIG_BITS);
  writeChoice(out, TRACON_AIRPORT_CONFIGS, configs.sjcConfig, DEFAULT_CONFIGS.sjcConfig, CONFIG_BITS);

  const areaConfigs = traconDefaults.map(({ polys }, areaIdx) => ({
    selected: state.areaDisplayStates[areaIdx]?.selectedConfig ?? polys.defaultConfig,
    default: polys.defaultConfig,
  }));
  const hasChangedAreaConfigs = areaConfigs.some((c) => c.selected !== c.default);
  out.writeFlag(hasChangedAreaConfigs);
  if (hasChangedAreaConfigs) {
    for (const c of areaConfigs) writeChoice(out, TRACON_AIRSPACE_CONFIGS, c.selected, c.default, CONFIG_BITS);
  }

  writeCombinations(out, combinations.center, centerSectorNames(centerDefaults));
  writeCombinations(out, combinations.tracon, traconSectorNames(traconDefaults));

  out.writeFlag(mapDisplay !== undefined);
  if (mapDisplay) {
    const { mapStyle, baseMaps, northReference } = mapDisplay;
    const styleLabels = MAP_STYLES.map((s) => s.label);
    writeChoice(out, styleLabels, mapStyle.label, DEFAULT_MAP_STYLE.label, MAP_STYLE_BITS);
    out.write(
      BASE_MAPS.reduce((mask, m, i) => (baseMaps.includes(m.name) ? mask | (1 << i) : mask), 0),
      BASE_MAPS_BITS,
    );
    out.writeFlag(northReference === 'magnetic');
  }

  return out.toBase64Url();
}

/** Reads what encodeStateToURL wrote. Throws on anything else, such as a link that was cut off. */
function unpackState(
  bytes: string,
  centerDefaults: CenterAreaDefinition[],
  traconDefaults: TraconPolyDefinition[],
): CompactSectorState {
  const bits = createBitReader(bytes);
  const version = bits.read(VERSION_BITS);
  if (version !== PACKED_VERSION) throw new Error(`Unknown link version ${version}`);

  const centerCounts = centerDefaults.map((a) => a.sectors.length);
  const traconCounts = traconDefaults.map((a) => a.polys.sectorConfigs.length);
  const sectorCount = [...centerCounts, ...traconCounts].reduce((sum, n) => sum + n, 0);

  const displayed = Array.from({ length: sectorCount }, () => bits.read(1));
  const hasChangedColors = bits.readFlag();
  const sectors = displayed.map((d): [number, string?] =>
    hasChangedColors && bits.readFlag() ? [d, `#${bits.read(COLOR_BITS).toString(16).padStart(6, '0')}`] : [d],
  );

  // Splits the flat sector list back into { areaIdx: { sectorIdx: sector } }.
  let next = 0;
  const toSectorMap = (counts: number[]) =>
    Object.fromEntries(
      counts.map((count, areaIdx) => [
        areaIdx,
        Object.fromEntries(Array.from({ length: count }, (_, sectorIdx) => [sectorIdx, sectors[next++]])),
      ]),
    );

  const state: CompactSectorState = {
    c: toSectorMap(centerCounts),
    t: toSectorMap(traconCounts),
    bc: readChoice(bits, TRACON_AIRSPACE_CONFIGS, CONFIG_BITS),
    sc: readChoice(bits, TRACON_AIRPORT_CONFIGS, CONFIG_BITS),
    oc: readChoice(bits, TRACON_AIRPORT_CONFIGS, CONFIG_BITS),
    jc: readChoice(bits, TRACON_AIRPORT_CONFIGS, CONFIG_BITS),
  };

  if (bits.readFlag()) {
    state.tc = Object.fromEntries(
      traconDefaults.map((_, areaIdx) => [areaIdx, readChoice(bits, TRACON_AIRSPACE_CONFIGS, CONFIG_BITS)]),
    );
  }

  state.cb = readCombinations(bits, centerSectorNames(centerDefaults));
  state.tb = readCombinations(bits, traconSectorNames(traconDefaults));

  if (bits.readFlag()) {
    state.ms = readChoice(bits, MAP_STYLES, MAP_STYLE_BITS).label;
    const checkedBaseMaps = bits.read(BASE_MAPS_BITS);
    state.bm = BASE_MAPS.filter((_, i) => checkedBaseMaps & (1 << i)).map((m) => m.name);
    state.nr = bits.readFlag() ? 'magnetic' : 'true';
  }

  bits.expectEnd();
  return state;
}

/**
 * Decode a URL state string (packed, or JSON from an older link) back to CompactSectorState.
 * Returns null if the parameter is missing, empty, or malformed.
 */
export function decodeStateFromURL(
  urlParam: string | null,
  centerDefaults: CenterAreaDefinition[],
  traconDefaults: TraconPolyDefinition[],
): CompactSectorState | null {
  if (!urlParam) return null;

  try {
    // Restore base64 padding and standard characters
    let base64 = urlParam.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) base64 += '=';

    const bytes = atob(base64);
    if (bytes.charCodeAt(0) !== JSON_FIRST_BYTE) return unpackState(bytes, centerDefaults, traconDefaults);

    const parsed = JSON.parse(bytes);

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
