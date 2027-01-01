import { FillLayerSpecification } from 'mapbox-gl';

///////////////////////////////////////////////////
// Common interfaces
///////////////////////////////////////////////////
export interface MapStyle {
  value: string;
  label: string;
  disabled: boolean;
}

export interface BaseMap {
  name: string;
  url: string;
  sourceLayer: string;
  showDefault: boolean;
}

export interface BaseMapState {
  id: string;
  baseMap: BaseMap;
  checked: boolean;
}

/** Which north is up on the map: true (Mapbox default) or magnetic (as on STARS scopes). */
export type NorthReference = 'true' | 'magnetic';

export interface Settings {
  popup: {
    showUncheckedSectors: boolean;
    uncheckedSectorsInVisibleSectorsOnly: boolean;
    followMouse: boolean;
    /** List the member sectors (with their own altitudes) under each combined sector. */
    expandCombinedSectors: boolean;
  };
  route: {
    /** Feet. Each route can have its own instead. Only used in 3D and the side view. */
    cruiseAltitude: number;
  };
}

export interface PopupState {
  hoveredPolys: mapboxgl.GeoJSONFeature[];
  /** Top of the TRACON airspace under the pointer (checked or not), 0 when there is none. */
  traconCeiling: number;
  vis: boolean;
}

export type RgbaDecimal = {
  r: number;
  g: number;
  b: number;
  a: number;
};

export type FillPaint = FillLayerSpecification['paint'];

export interface AppDisplayState {
  centerDisplayStates: CenterAirspaceDisplayState[];
  areaDisplayStates: TraconAirspaceDisplayState[];
}

///////////////////////////////////////////////////
// Center interfaces
///////////////////////////////////////////////////
/**
 * Which Low/High map a center sector belongs to, as designated by the facility. Not used at the
 * moment: the maps go by altitude (`isBandInView` in `lib/altitudeView.ts`). Kept in case that changes.
 */
export type CenterStratum = 'low' | 'high' | 'both';

export interface CenterSectorDefinition {
  sectorName: string;
  defaultColor: string;
  polyUrl: string;
  stratum: CenterStratum;
}

export interface CenterAreaDefinition {
  name: string;
  sectors: CenterSectorDefinition[];
}

export interface CenterDisplayState {
  name: string;
  isDisplayed: boolean;
  color: string;
}

export interface CenterAirspaceDisplayState {
  name: string;
  sectors: CenterDisplayState[];
}

/**
 * Sectors of one facility (Center or TRACON) combined onto one controller: `parent` works its
 * own airspace plus every sector in `children`, and they render in the parent's color and
 * visibility. One level only, and a sector belongs to at most one combination.
 */
export interface SectorCombination {
  parent: string;
  children: string[];
}

///////////////////////////////////////////////////
// Tracon interfaces
///////////////////////////////////////////////////
export type TraconAirspaceConfigDependentGroup =
  | 'RAPCON'
  | 'FAT'
  | 'Area E NV'
  | 'Area E CA'
  | 'Area A'
  | 'Area B'
  | 'Area C'
  | 'Area D';

/**
 * Valid TraconAirspaceConfig values - single source of truth. Links store the position in this
 * list; see PACKED_VERSION in urlState.ts before reordering it.
 */
export const TRACON_AIRSPACE_CONFIGS = [
  'FATN',
  'FATS',
  'RNON',
  'RNOS',
  'SMFN',
  'SMFS',
  'SFOW',
  'SFOE',
  'SFO10',
  'OAKE',
  'SJCE',
  '',
] as const;

export type TraconAirspaceConfig = (typeof TRACON_AIRSPACE_CONFIGS)[number];

/**
 * Valid TraconAirportConfig values - single source of truth. Links store the position in this
 * list; see PACKED_VERSION in urlState.ts before reordering it.
 */
export const TRACON_AIRPORT_CONFIGS = ['SFOW', 'SFO19', 'SFO10', 'OAKW', 'OAKE', 'SJCW', 'SJCE'] as const;

export type TraconAirportConfig = (typeof TRACON_AIRPORT_CONFIGS)[number];

export type TraconSectorName =
  | 'Nugget'
  | 'Silver'
  | 'Elkhorn'
  | 'Paradise'
  | 'Seca'
  | 'Morgan'
  | 'Licke'
  | 'Toga'
  | 'Richmond'
  | 'Sutro'
  | 'Grove'
  | 'Valley'
  | 'Sunol'
  | 'Boulder'
  | 'Cedar'
  | 'Foster'
  | 'Laguna'
  | 'Niles'
  | 'Woodside'
  | 'Fremont'
  | 'Hooks'
  | 'Turlock'
  | 'Castle'
  | 'Mulford'
  | 'Tracy'
  | 'Diablo'
  | 'Fairfield'
  | 'Quake'
  | 'Buttes'
  | 'Delta'
  | 'Expo'
  | 'Friant'
  | 'Chandler'
  | 'South'
  | 'Lemoore'
  | 'Fallon'
  | 'Travis';

export interface TraconAirspaceConfigWithPolys {
  sectorName: TraconSectorName;
  defaultColor: string;
  configPolyUrls: {
    configs: TraconAirspaceConfig[];
    url: string;
  }[];
}

export interface TraconAreaPolys {
  name: TraconAirspaceConfigDependentGroup;
  defaultConfig: TraconAirspaceConfig;
  possibleConfigs: TraconAirspaceConfig[];
  sectorConfigs: TraconAirspaceConfigWithPolys[];
}

export interface TraconAirspaceDisplayState {
  name: TraconAirspaceConfigDependentGroup;
  selectedConfig: TraconAirspaceConfig;
  sectors: TraconSectorDisplayState[];
}

export interface TraconAppDisplayState {
  areaDisplayStates: TraconAirspaceDisplayState[];
}

export interface TraconPolyDefinition {
  name: TraconAirspaceConfigDependentGroup;
  polys: TraconAreaPolys;
}

export interface TraconSectorDisplayState {
  name: TraconSectorName;
  parentAreaName: TraconAirspaceConfigDependentGroup;
  isDisplayed: boolean;
  color: string;
}

///////////////////////////////////////////////////
// Airport & Procedure interfaces
///////////////////////////////////////////////////
export type ProcedureKind = 'sid' | 'star' | 'app';

export type LegType =
  | 'Initial'
  | 'TrackToFix'
  | 'CourseToFix'
  | 'DirectToFix'
  | 'HeadingToAltitude'
  | 'CourseToAltitude'
  | 'HeadingToManual'
  | 'CourseToManual'
  | 'FromFixToManual'
  | 'ManualTermination'
  | 'HeadingToIntercept'
  | 'HeadingToDme'
  | 'ConstantRadiusArc'
  | 'ArcToFix'
  | 'SingleCircuitTermination'
  | 'Turn';

export type FixDescription =
  | 'Essential'
  | 'ContinuousSegmentEnd'
  | 'FlyOver'
  | 'RunwayHelipad'
  | 'InitialApproach'
  | 'IntermediateApproach'
  | 'FinalApproachCourse'
  | 'FinalApproach'
  | 'TurnFinalApproach'
  | 'NamedStepdown'
  | 'Omnidirectional'
  | 'MissedApproach'
  | 'MissedApproachFirstLeg';

export interface AirportInfo {
  identifier: string;
  variation: number | null;
  courseType: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Feet. */
  elevation: number | null;
}

export interface Procedure {
  kind: ProcedureKind;
  airport: string;
  identifier: string;
  sequences: Sequence[];
  // Degrees to add to a magnetic bearing to get a true bearing.
  // Undefined when airport metadata is unavailable or courseType != "Magnetic".
  magneticCorrection?: number;
  /** Elevation of the airport in feet. Undefined when airport metadata is unavailable. */
  elevation?: number;
  /** Undefined when airport metadata is unavailable. */
  airportPosition?: { latitude: number; longitude: number };
}

export interface Sequence {
  transition?: string;
  transitionType: string;
  points: Point[];
  // Client-side annotation: coords of the runway this SID sequence departs from,
  // resolved by looking up matching RunwayHelipad points in the airport's approaches.
  runwayOrigin?: { latitude: number; longitude: number };
}

export interface Point {
  identifier: string | null;
  latitude: number | null;
  longitude: number | null;
  minAltitude?: string | null;
  maxAltitude?: string | null;
  legType: LegType;
  course: number;
  descriptions: FixDescription[];
}

export interface ProcedureDisplayState {
  id: string;
  isDisplayed: boolean;
  procedure: Procedure;
}

export interface ProcedureSubsection {
  isExpanded: boolean;
  /** The request failed, so `items` is empty although the airport may have procedures. */
  loadFailed: boolean;
  items: ProcedureDisplayState[];
  /** Identifiers of checked procedures that aren't in `items`, because those aren't loaded (yet). */
  unloadedChecks: string[];
}

export interface AirportSection {
  id: string;
  isExpanded: boolean;
  isLoading: boolean;
  /** False until the procedures have loaded, at least partly. */
  isLoaded: boolean;
  /** Why nothing could be loaded. */
  error: string | null;
  /** Checked procedures that the nav data has replaced or withdrawn since the last visit. */
  notices: string[];
  /** Magnetic courses are then drawn as if they were true. In 3D, SIDs start at 0 ft, and STARs without altitudes stay at cruise. */
  infoFailed: boolean;
  /** SIDs are then drawn without the legs from the runway: its position comes from the approaches. */
  runwaysFailed: boolean;
  subsections: {
    sids: ProcedureSubsection;
    stars: ProcedureSubsection;
    apps: ProcedureSubsection;
  };
}

///////////////////////////////////////////////////
// Airway & Point lookup interfaces (route feature)
///////////////////////////////////////////////////
export interface AirwayPoint {
  identifier: string;
  latitude: number;
  longitude: number;
  type?: string | null;
  level?: string | null;
  restriction?: string | null;
  outboundCourse?: number | null;
  inboundCourse?: number | null;
  distanceFrom?: number | null;
  minimum?: string | null;
  minimum2?: string | null;
  maximum?: string | null;
  descriptions?: string[] | null;
}

export interface Airway {
  airwayIdentifier: string;
  points: AirwayPoint[];
}

export interface PointLookupResult {
  identifier: string;
  name: string | null;
  latitude: number;
  longitude: number;
  type: string | null;
  subtype: string | null;
  airportIdentifier: string | null;
}
