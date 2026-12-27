import {
  CenterAreaDefinition,
  BaseMap,
  MapStyle,
  ProcedureKind,
  TraconAirspaceConfigDependentGroup,
  TraconAreaPolys,
  TraconPolyDefinition,
  TraconSectorName,
} from '~/lib/types';
import { DEFAULT_MAP_STYLE } from '~/lib/defaults';
import { Viewport } from 'solid-map-gl';

///////////////////////////////////////////////////
// Center Areas
///////////////////////////////////////////////////
// Area East
import sector30 from '~/polys/center/east/30.geojson';
import sector33 from '~/polys/center/east/33.geojson';
import sector34 from '~/polys/center/east/34.geojson';
import sector44 from '~/polys/center/east/44.geojson';
import sector45 from '~/polys/center/east/45.geojson';
import sector46 from '~/polys/center/east/46.geojson';

// Area North
import sector29 from '~/polys/center/north/29.geojson';
import sector32 from '~/polys/center/north/32.geojson';
import sector40 from '~/polys/center/north/40.geojson';
import sector41 from '~/polys/center/north/41.geojson';
import sector42 from '~/polys/center/north/42.geojson';
import sector43 from '~/polys/center/north/43.geojson';

// Pac North
import sector31 from '~/polys/center/pacnorth/31.geojson';
import sector36 from '~/polys/center/pacnorth/36.geojson';

// Pac South
import sector14 from '~/polys/center/pacsouth/14.geojson';
import sector35 from '~/polys/center/pacsouth/35.geojson';

// Area South
import sector10 from '~/polys/center/south/10.geojson';
import sector11 from '~/polys/center/south/11.geojson';
import sector13 from '~/polys/center/south/13.geojson';
import sector15 from '~/polys/center/south/15.geojson';
import sector16 from '~/polys/center/south/16.geojson';
import sector22 from '~/polys/center/south/22.geojson';

///////////////////////////////////////////////////
// Tracon Areas
///////////////////////////////////////////////////
// E-NV
import nugget from '~/polys/tracon/e-nv/nugget.geojson';
import silver from '~/polys/tracon/e-nv/silver.geojson';

// E-CA
import smfnElkhorn from '~/polys/tracon/e-ca/smfn-elkhorn.geojson';
import smfnParadise from '~/polys/tracon/e-ca/smfn-paradise.geojson';
import smfsElkhorn from '~/polys/tracon/e-ca/smfs-elkhorn.geojson';
import smfsParadise from '~/polys/tracon/e-ca/smfs-paradise.geojson';
import smfnButtes from '~/polys/tracon/e-ca/smfn-buttes.geojson';
import smfsButtes from '~/polys/tracon/e-ca/smfs-buttes.geojson';
import smfnDelta from '~/polys/tracon/e-ca/smfn-delta.geojson';
import smfsDelta from '~/polys/tracon/e-ca/smfs-delta.geojson';
import smfnExpo from '~/polys/tracon/e-ca/smfn-expo.geojson';
import smfsExpo from '~/polys/tracon/e-ca/smfs-expo.geojson';

// A
import morgan from '~/polys/tracon/a/morgan.geojson';
import seca from '~/polys/tracon/a/seca.geojson';
import sfowLicke from '~/polys/tracon/a/sfow-licke.geojson';
import sfowToga from '~/polys/tracon/a/sfow-toga.geojson';
import sfoeLicke from '~/polys/tracon/a/sfoe-licke.geojson';
import sfoeToga from '~/polys/tracon/a/sfoe-toga.geojson';
import sjceLicke from '~/polys/tracon/a/sjce-licke.geojson';
import sjceToga from '~/polys/tracon/a/sjce-toga.geojson';
import fremont from '~/polys/tracon/a/fremont.geojson';
import sfowHooks from '~/polys/tracon/a/sfow-hooks.geojson';
import sfoeHooks from '~/polys/tracon/a/sfoe-hooks.geojson';
import sjceHooks from '~/polys/tracon/a/sjce-hooks.geojson';
import turlock from '~/polys/tracon/a/turlock.geojson';

// B
import sfowBoulder from '~/polys/tracon/b/sfow-boulder.geojson';
import sfowCedar from '~/polys/tracon/b/sfow-cedar.geojson';
import sfowFoster from '~/polys/tracon/b/sfow-foster.geojson';
import sfowLaguna from '~/polys/tracon/b/sfow-laguna.geojson';
import sfowNiles from '~/polys/tracon/b/sfow-niles.geojson';
import sfowWoodside from '~/polys/tracon/b/sfow-woodside.geojson';
import sfoeBoulder from '~/polys/tracon/b/sfoe-boulder.geojson';
import sfoeCedar from '~/polys/tracon/b/sfoe-cedar.geojson';
import sfoeFoster from '~/polys/tracon/b/sfoe-foster.geojson';
import sfoeLaguna from '~/polys/tracon/b/sfoe-laguna.geojson';
import sfoeNiles from '~/polys/tracon/b/sfoe-niles.geojson';
import sfoeWoodside from '~/polys/tracon/b/sfoe-woodside.geojson';
import sfo10Woodside from '~/polys/tracon/b/sfo10-woodside.geojson';
import sfo10Niles from '~/polys/tracon/b/sfo10-niles.geojson';
import sfo10Foster from '~/polys/tracon/b/sfo10-foster.geojson';
import sfo10Boulder from '~/polys/tracon/b/sfo10-boulder.geojson';
import oakeFoster from '~/polys/tracon/b/oake-foster.geojson';
import oakeBoulder from '~/polys/tracon/b/oake-boulder.geojson';

// C
import valley from '~/polys/tracon/c/valley.geojson';
import sfowGrove from '~/polys/tracon/c/sfow-grove.geojson';
import sfowSunol from '~/polys/tracon/c/sfow-sunol.geojson';
import sfoeGrove from '~/polys/tracon/c/sfoe-grove.geojson';
import sfoeSunol from '~/polys/tracon/c/sfoe-sunol.geojson';
import sfo10Grove from '~/polys/tracon/c/sfo10-grove.geojson';
import oakeGrove from '~/polys/tracon/c/oake-grove.geojson';
import castle from '~/polys/tracon/c/castle.geojson';
import sfowMulford from '~/polys/tracon/c/sfow-mulford.geojson';
import oakeMulford from '~/polys/tracon/c/oake-mulford.geojson';
import sfowTracy from '~/polys/tracon/c/sfow-tracy.geojson';
import sfoeTracy from '~/polys/tracon/c/sfoe-tracy.geojson';

// D
import sfowRichmond from '~/polys/tracon/d/sfow-richmond.geojson';
import sfowSutro from '~/polys/tracon/d/sfow-sutro.geojson';
import sfoeRichmond from '~/polys/tracon/d/sfoe-richmond.geojson';
import sfoeSutro from '~/polys/tracon/d/sfoe-sutro.geojson';
import oakeRichmond from '~/polys/tracon/d/oake-richmond.geojson';
import oakeSutro from '~/polys/tracon/d/oake-sutro.geojson';
import sfowDiablo from '~/polys/tracon/d/sfow-diablo.geojson';
import sfoeDiablo from '~/polys/tracon/d/sfoe-diablo.geojson';
import sfowFairfield from '~/polys/tracon/d/sfow-fairfield.geojson';
import sfoeFairfield from '~/polys/tracon/d/sfoe-fairfield.geojson';
import quake from '~/polys/tracon/d/quake.geojson';

// FAT
import fatnChandler from '~/polys/tracon/fat/fatn-chandler.geojson';
import fatnFriant from '~/polys/tracon/fat/fatn-friant.geojson';
import fatsChandler from '~/polys/tracon/fat/fats-chandler.geojson';
import fatsFriant from '~/polys/tracon/fat/fats-friant.geojson';
import fatnSouth from '~/polys/tracon/fat/fatn-south.geojson';

// MIL
import lemoore from '~/polys/tracon/mil/lemoore.geojson';
import fallon from '~/polys/tracon/mil/fallon.geojson';
import sfowTravis from '~/polys/tracon/mil/sfow-travis.geojson';
import sfoeTravis from '~/polys/tracon/mil/sfoe-travis.geojson';

///////////////////////////////////////////////////
// Facility
///////////////////////////////////////////////////
export const MAGNETIC_VARIATION_DEG = 14;

/** Initial map view and the view "Reset map view" returns to (its bearing follows the north reference). */
export const DEFAULT_VIEWPORT: Viewport = {
  center: [-122.4, 37.8],
  zoom: 6.5,
  pitch: 0,
  bearing: 0,
};

///////////////////////////////////////////////////
// Base Maps
///////////////////////////////////////////////////
export const NAVDATA_API_URL = 'https://navdata.oakartcc.org';
export const NAVDATA_API_VERSION = 'v1';

/** Line colors of the filed routes, in the order they are used. Not close to the SID, STAR and APP colors. */
export const ROUTE_COLORS = ['#3b82f6', '#ef4444', '#22d3ee', '#f472b6', '#92400e', '#a3e635'];

const NAVDATA_PATH_BY_KIND: Record<ProcedureKind, string> = {
  sid: 'departures',
  star: 'arrivals',
  app: 'approaches',
};

export const navdataUrl = (kind: ProcedureKind, airport: string) =>
  `${NAVDATA_API_URL}/${NAVDATA_API_VERSION}/${NAVDATA_PATH_BY_KIND[kind]}/${encodeURIComponent(airport)}`;

export const navdataAirportUrl = (airport: string) =>
  `${NAVDATA_API_URL}/${NAVDATA_API_VERSION}/airports/${encodeURIComponent(airport)}`;

export const navdataAirwayUrl = (identifier: string) =>
  `${NAVDATA_API_URL}/${NAVDATA_API_VERSION}/airways/${encodeURIComponent(identifier)}`;

export const navdataPointUrl = (identifier: string) =>
  `${NAVDATA_API_URL}/${NAVDATA_API_VERSION}/points/${encodeURIComponent(identifier)}`;

// Permissive enough for ICAO airports, navaid fixes (3-5 chars), airway codes
// (e.g. J88, B453), and 5-character RNAV waypoints. Rejects anything with
// non-alphanumeric chars or path separators so bogus tokens never reach the
// network and don't pollute the per-id caches.
const NAVDATA_ID_RE = /^[A-Z0-9]{2,10}$/;
export const isValidNavdataIdentifier = (s: string): boolean => NAVDATA_ID_RE.test(s);

/** Links store the position in this list; see PACKED_VERSION in urlState.ts before reordering it. */
export const MAP_STYLES: MapStyle[] = [
  DEFAULT_MAP_STYLE,
  {
    value: 'mapbox://styles/mapbox/light-v11',
    label: 'World Light',
    disabled: false,
  },
  {
    value: 'mapbox://styles/mapbox/dark-v11',
    label: 'World Dark',
    disabled: false,
  },
  {
    value: 'mapbox://styles/kengreim/clw6l16rw002o01q1cq9h43ft',
    label: 'Satellite Low Opacity',
    disabled: false,
  },
];

/** Links store the position in this list; see PACKED_VERSION in urlState.ts before reordering it. */
export const BASE_MAPS: BaseMap[] = [
  {
    name: 'LO W-S',
    url: 'mapbox://kengreim.4525vady',
    sourceLayer: '01GE9SE1H343T0ZZQ6DP787MKV-2yipi9',
    showDefault: true,
  },
  {
    name: 'HI W-S',
    url: 'mapbox://kengreim.06318cwy',
    sourceLayer: '3_HI-W-536qzx',
    showDefault: false,
  },
  {
    name: 'LO E-N',
    url: 'mapbox://kengreim.24hjuu7e',
    sourceLayer: '2_LO-E-68fxnv',
    showDefault: false,
  },
  {
    name: 'HI E-N',
    url: 'mapbox://kengreim.1pttoy8k',
    sourceLayer: '4_HI-E-ddd7d9',
    showDefault: false,
  },
];

///////////////////////////////////////////////////
// Center Maps
///////////////////////////////////////////////////
const CENTER_AREA_NORTH_POLYS: CenterAreaDefinition = {
  name: 'Area North',
  sectors: [
    {
      sectorName: '29',
      defaultColor: '#e60049',
      polyUrl: sector29,
      stratum: 'high',
    },
    {
      sectorName: '32',
      defaultColor: '#0bb4ff',
      polyUrl: sector32,
      stratum: 'high',
    },
    {
      sectorName: '40',
      defaultColor: '#e6d800',
      polyUrl: sector40,
      stratum: 'low',
    },
    {
      sectorName: '41',
      defaultColor: '#fd9a5c',
      polyUrl: sector41,
      stratum: 'low',
    },
    {
      sectorName: '42',
      defaultColor: '#5100e6',
      polyUrl: sector42,
      stratum: 'low',
    },
    {
      sectorName: '43',
      defaultColor: '#621065',
      polyUrl: sector43,
      stratum: 'high',
    },
  ],
};

const CENTER_AREA_EAST_POLYS: CenterAreaDefinition = {
  name: 'Area East',
  sectors: [
    {
      sectorName: '30',
      defaultColor: '#31754f',
      polyUrl: sector30,
      stratum: 'high',
    },
    {
      sectorName: '33',
      defaultColor: '#674040',
      polyUrl: sector33,
      stratum: 'high',
    },
    {
      sectorName: '34',
      defaultColor: '#1abdaa',
      polyUrl: sector34,
      stratum: 'high',
    },
    {
      sectorName: '44',
      defaultColor: '#bca843',
      polyUrl: sector44,
      stratum: 'low',
    },
    {
      sectorName: '45',
      defaultColor: '#a30707',
      polyUrl: sector45,
      stratum: 'low',
    },
    {
      sectorName: '46',
      defaultColor: '#141955',
      polyUrl: sector46,
      stratum: 'low',
    },
  ],
};

const CENTER_PAC_NORTH_POLYS: CenterAreaDefinition = {
  name: 'Pac North',
  sectors: [
    {
      sectorName: '31',
      defaultColor: '#7D7F7D',
      polyUrl: sector31,
      stratum: 'high',
    },
    {
      sectorName: '36',
      defaultColor: '#FAD201',
      polyUrl: sector36,
      stratum: 'high',
    },
  ],
};

const CENTER_PAC_SOUTH_POLYS: CenterAreaDefinition = {
  name: 'Pac South',
  sectors: [
    {
      sectorName: '14',
      defaultColor: '#721422',
      polyUrl: sector14,
      stratum: 'high',
    },
    {
      sectorName: '35',
      defaultColor: '#2271B3',
      polyUrl: sector35,
      stratum: 'low',
    },
  ],
};

const CENTER_AREA_SOUTH_POLYS: CenterAreaDefinition = {
  name: 'Area South',
  sectors: [
    {
      sectorName: '10',
      defaultColor: '#317F43',
      polyUrl: sector10,
      stratum: 'low',
    },
    {
      sectorName: '11',
      defaultColor: '#1D1E33',
      polyUrl: sector11,
      stratum: 'high', // not in the facility list; assumed high
    },
    {
      sectorName: '13',
      defaultColor: '#e47070',
      polyUrl: sector13,
      stratum: 'high', // not in the facility list; assumed high
    },
    {
      sectorName: '15',
      defaultColor: '#a35b01',
      polyUrl: sector15,
      stratum: 'high', // not in the facility list; assumed high
    },
    {
      sectorName: '16',
      defaultColor: 'rgba(46,44,44,0.99)',
      polyUrl: sector16,
      stratum: 'low',
    },
    {
      sectorName: '22',
      defaultColor: '#8ce142',
      polyUrl: sector22,
      stratum: 'low',
    },
  ],
};

/**
 * Links store sectors by their position in these areas; see PACKED_VERSION in urlState.ts before
 * adding, removing or reordering sectors.
 */
export const CENTER_POLY_DEFINITIONS = [
  CENTER_AREA_NORTH_POLYS,
  CENTER_AREA_EAST_POLYS,
  CENTER_AREA_SOUTH_POLYS,
  CENTER_PAC_NORTH_POLYS,
  CENTER_PAC_SOUTH_POLYS,
];

///////////////////////////////////////////////////
// Tracon Maps
///////////////////////////////////////////////////
const E_NV_POLYS: TraconAreaPolys = {
  name: 'Area E NV',
  defaultConfig: 'RNOS',
  possibleConfigs: ['RNOS', 'RNON'],
  sectorConfigs: [
    {
      sectorName: 'Nugget',
      defaultColor: '#e60049',
      configPolyUrls: [
        {
          configs: ['RNOS', 'RNON'],
          url: nugget,
        },
      ],
    },
    {
      sectorName: 'Silver',
      defaultColor: '#0bb4ff',
      configPolyUrls: [
        {
          configs: ['RNOS', 'RNON'],
          url: silver,
        },
      ],
    },
  ],
};

const E_CA_POLYS: TraconAreaPolys = {
  name: 'Area E CA',
  defaultConfig: 'SMFS',
  possibleConfigs: ['SMFS', 'SMFN'],
  sectorConfigs: [
    {
      sectorName: 'Paradise',
      defaultColor: '#e6d800',
      configPolyUrls: [
        {
          configs: ['SMFS'],
          url: smfsParadise,
        },
        {
          configs: ['SMFN'],
          url: smfnParadise,
        },
      ],
    },
    {
      sectorName: 'Elkhorn',
      defaultColor: '#50e991',
      configPolyUrls: [
        {
          configs: ['SMFS'],
          url: smfsElkhorn,
        },
        {
          configs: ['SMFN'],
          url: smfnElkhorn,
        },
      ],
    },
    {
      sectorName: 'Buttes',
      defaultColor: '#5100e6',
      configPolyUrls: [
        {
          configs: ['SMFS'],
          url: smfsButtes,
        },
        {
          configs: ['SMFN'],
          url: smfnButtes,
        },
      ],
    },
    {
      sectorName: 'Delta',
      defaultColor: '#fd9a5c',
      configPolyUrls: [
        {
          configs: ['SMFS'],
          url: smfsDelta,
        },
        {
          configs: ['SMFN'],
          url: smfnDelta,
        },
      ],
    },
    {
      sectorName: 'Expo',
      defaultColor: '#2271B3',
      configPolyUrls: [
        {
          configs: ['SMFS'],
          url: smfsExpo,
        },
        {
          configs: ['SMFN'],
          url: smfnExpo,
        },
      ],
    },
  ],
};

const D_POLYS: TraconAreaPolys = {
  name: 'Area D',
  defaultConfig: 'SFOW',
  possibleConfigs: ['SFOW', 'SFOE', 'OAKE'],
  sectorConfigs: [
    {
      sectorName: 'Richmond',
      defaultColor: '#fd9a5c',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowRichmond,
        },
        {
          configs: ['SFOE'],
          url: sfoeRichmond,
        },
        {
          configs: ['OAKE'],
          url: oakeRichmond,
        },
      ],
    },
    {
      sectorName: 'Sutro',
      defaultColor: '#5100e6',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowSutro,
        },
        {
          configs: ['SFOE'],
          url: sfoeSutro,
        },
        {
          configs: ['OAKE'],
          url: oakeSutro,
        },
      ],
    },
    {
      // Airspace belongs to Grove and Mulford in OAKE
      sectorName: 'Diablo',
      defaultColor: '#1abdaa',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowDiablo,
        },
        {
          configs: ['SFOE'],
          url: sfoeDiablo,
        },
      ],
    },
    {
      sectorName: 'Fairfield',
      defaultColor: '#e60049',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: sfowFairfield,
        },
        {
          configs: ['SFOE'],
          url: sfoeFairfield,
        },
      ],
    },
    {
      // Part of Richmond and Sutro in SFOE
      sectorName: 'Quake',
      defaultColor: '#d946ef',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: quake,
        },
      ],
    },
  ],
};

const A_POLYS: TraconAreaPolys = {
  name: 'Area A',
  defaultConfig: 'SFOW',
  possibleConfigs: ['SFOW', 'SFOE', 'SJCE'],
  sectorConfigs: [
    {
      sectorName: 'Morgan',
      defaultColor: '#621065',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE', 'SJCE'],
          url: morgan,
        },
      ],
    },
    {
      sectorName: 'Seca',
      defaultColor: '#31754f',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE', 'SJCE'],
          url: seca,
        },
      ],
    },
    {
      sectorName: 'Toga',
      defaultColor: '#674040',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowToga,
        },
        {
          configs: ['SFOE'],
          url: sfoeToga,
        },
        {
          configs: ['SJCE'],
          url: sjceToga,
        },
      ],
    },
    {
      sectorName: 'Licke',
      defaultColor: '#1abdaa',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowLicke,
        },
        {
          configs: ['SFOE'],
          url: sfoeLicke,
        },
        {
          configs: ['SJCE'],
          url: sjceLicke,
        },
      ],
    },
    {
      sectorName: 'Fremont',
      defaultColor: '#e60049',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE', 'SJCE'],
          url: fremont,
        },
      ],
    },
    {
      sectorName: 'Hooks',
      defaultColor: '#0bb4ff',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowHooks,
        },
        {
          configs: ['SFOE'],
          url: sfoeHooks,
        },
        {
          configs: ['SJCE'],
          url: sjceHooks,
        },
      ],
    },
    {
      sectorName: 'Turlock',
      defaultColor: '#fd9a5c',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE', 'SJCE'],
          url: turlock,
        },
      ],
    },
  ],
};

const C_POLYS: TraconAreaPolys = {
  name: 'Area C',
  defaultConfig: 'SFOW',
  possibleConfigs: ['SFOW', 'SFOE', 'SFO10', 'OAKE'],
  sectorConfigs: [
    {
      sectorName: 'Valley',
      defaultColor: '#bca843',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE', 'SFO10', 'OAKE'],
          url: valley,
        },
      ],
    },
    {
      sectorName: 'Grove',
      defaultColor: '#a30707',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowGrove,
        },
        {
          configs: ['SFOE'],
          url: sfoeGrove,
        },
        {
          configs: ['SFO10'],
          url: sfo10Grove,
        },
        {
          configs: ['OAKE'],
          url: oakeGrove,
        },
      ],
    },
    {
      sectorName: 'Sunol',
      defaultColor: '#141955',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: sfowSunol,
        },
        {
          configs: ['SFOE', 'SFO10'],
          url: sfoeSunol,
        },
      ],
    },
    {
      sectorName: 'Castle',
      defaultColor: '#0bb4ff',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE', 'SFO10', 'OAKE'],
          url: castle,
        },
      ],
    },
    {
      // Part of Grove in SFOE and SFO10
      sectorName: 'Mulford',
      defaultColor: '#50e991',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowMulford,
        },
        {
          configs: ['OAKE'],
          url: oakeMulford,
        },
      ],
    },
    {
      sectorName: 'Tracy',
      defaultColor: '#e47070',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: sfowTracy,
        },
        {
          configs: ['SFOE', 'SFO10'],
          url: sfoeTracy,
        },
      ],
    },
  ],
};

const B_POLYS: TraconAreaPolys = {
  name: 'Area B',
  defaultConfig: 'SFOW',
  possibleConfigs: ['SFOW', 'SFOE', 'SFO10', 'OAKE'],
  sectorConfigs: [
    {
      sectorName: 'Boulder',
      defaultColor: '#7D7F7D',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowBoulder,
        },
        {
          configs: ['SFOE'],
          url: sfoeBoulder,
        },
        {
          configs: ['SFO10'],
          url: sfo10Boulder,
        },
        {
          configs: ['OAKE'],
          url: oakeBoulder,
        },
      ],
    },
    {
      sectorName: 'Cedar',
      defaultColor: '#FAD201',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: sfowCedar,
        },
        {
          configs: ['SFOE', 'SFO10'],
          url: sfoeCedar,
        },
      ],
    },
    {
      sectorName: 'Foster',
      defaultColor: '#721422',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowFoster,
        },
        {
          configs: ['SFOE'],
          url: sfoeFoster,
        },
        {
          configs: ['SFO10'],
          url: sfo10Foster,
        },
        {
          configs: ['OAKE'],
          url: oakeFoster,
        },
      ],
    },
    {
      sectorName: 'Laguna',
      defaultColor: '#2271B3',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: sfowLaguna,
        },
        {
          configs: ['SFOE', 'SFO10'],
          url: sfoeLaguna,
        },
      ],
    },
    {
      sectorName: 'Niles',
      defaultColor: '#317F43',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: sfowNiles,
        },
        {
          configs: ['SFOE'],
          url: sfoeNiles,
        },
        {
          configs: ['SFO10'],
          url: sfo10Niles,
        },
      ],
    },
    {
      sectorName: 'Woodside',
      defaultColor: '#1D1E33',
      configPolyUrls: [
        {
          configs: ['SFOW', 'OAKE'],
          url: sfowWoodside,
        },
        {
          configs: ['SFOE'],
          url: sfoeWoodside,
        },
        {
          configs: ['SFO10'],
          url: sfo10Woodside,
        },
      ],
    },
  ],
};

const FAT_POLYS: TraconAreaPolys = {
  name: 'FAT',
  defaultConfig: 'FATN',
  possibleConfigs: ['FATN', 'FATS'],
  sectorConfigs: [
    {
      sectorName: 'Friant',
      defaultColor: '#E60049',
      configPolyUrls: [
        {
          configs: ['FATN'],
          url: fatnFriant,
        },
        {
          configs: ['FATS'],
          url: fatsFriant,
        },
      ],
    },
    {
      sectorName: 'Chandler',
      defaultColor: '#0BB4FF',
      configPolyUrls: [
        {
          configs: ['FATN'],
          url: fatnChandler,
        },
        {
          configs: ['FATS'],
          url: fatsChandler,
        },
      ],
    },
    {
      sectorName: 'South',
      defaultColor: '#E6D800',
      configPolyUrls: [
        {
          configs: ['FATN', 'FATS'],
          url: fatnSouth,
        },
      ],
    },
  ],
};

const MIL_POLYS: TraconAreaPolys = {
  name: 'RAPCON',
  defaultConfig: 'SFOW',
  possibleConfigs: ['SFOW', 'SFOE'],
  sectorConfigs: [
    {
      sectorName: 'Lemoore',
      defaultColor: '#FD9A5C',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE'],
          url: lemoore,
        },
      ],
    },
    {
      sectorName: 'Fallon',
      defaultColor: '#317F43',
      configPolyUrls: [
        {
          configs: ['SFOW', 'SFOE'],
          url: fallon,
        },
      ],
    },
    {
      sectorName: 'Travis',
      defaultColor: '#0BB4FF',
      configPolyUrls: [
        {
          configs: ['SFOW'],
          url: sfowTravis,
        },
        {
          configs: ['SFOE'],
          url: sfoeTravis,
        },
      ],
    },
  ],
};

/**
 * Links store areas and sectors by their position in this list; see PACKED_VERSION in urlState.ts
 * before adding, removing or reordering any.
 */
export const TRACON_POLY_DEFINITIONS: TraconPolyDefinition[] = [
  { name: 'FAT', polys: FAT_POLYS },
  { name: 'Area E NV', polys: E_NV_POLYS },
  { name: 'Area E CA', polys: E_CA_POLYS },
  { name: 'Area A', polys: A_POLYS },
  { name: 'Area B', polys: B_POLYS },
  { name: 'Area C', polys: C_POLYS },
  { name: 'Area D', polys: D_POLYS },
  { name: 'RAPCON', polys: MIL_POLYS },
];

/**
 * TRACON areas in the order the sidebar lists them. TRACON_POLY_DEFINITIONS keeps its own
 * order because share links refer to areas by their position in it.
 */
export const TRACON_AREA_ORDER: TraconAirspaceConfigDependentGroup[] = [
  'Area A',
  'Area B',
  'Area C',
  'Area D',
  'Area E CA',
  'Area E NV',
  'FAT',
  'RAPCON',
];

/**
 * Sectors that are usually worked together: the "Combine common sectors" button puts `children`
 * onto the sector that works `parent`.
 */
export const COMMON_TRACON_COMBINATIONS: { parent: TraconSectorName; children: TraconSectorName[] }[] = [
  { parent: 'Morgan', children: ['Turlock'] },
  { parent: 'Seca', children: ['Fremont'] },
  { parent: 'Licke', children: ['Hooks'] },
  { parent: 'Valley', children: ['Castle', 'Tracy'] },
  { parent: 'Grove', children: ['Mulford'] },
  { parent: 'Richmond', children: ['Diablo', 'Fairfield'] },
  { parent: 'Sutro', children: ['Quake'] },
  { parent: 'Paradise', children: ['Delta', 'Expo'] },
  { parent: 'Elkhorn', children: ['Buttes'] },
];

/** The sector that works a whole TRACON area when its sectors are combined. RAPCON has none. */
export const TRACON_AREA_PARENTS: Partial<Record<TraconAirspaceConfigDependentGroup, TraconSectorName>> = {
  'Area A': 'Morgan',
  'Area B': 'Boulder',
  'Area C': 'Valley',
  'Area D': 'Sutro',
  'Area E CA': 'Paradise',
  'Area E NV': 'Silver',
  FAT: 'Friant',
};

/** The areas that "Combine all NCT" puts onto one sector. */
export const NCT_AREAS: TraconAirspaceConfigDependentGroup[] = [
  'Area A',
  'Area B',
  'Area C',
  'Area D',
  'Area E CA',
  'Area E NV',
];
export const NCT_PARENT: TraconSectorName = 'Boulder';

export const SECTOR_AREA_MAP = new Map<string, string>([
  ...CENTER_POLY_DEFINITIONS.flatMap((area) => area.sectors.map((s) => [s.sectorName, area.name] as const)),
  ...TRACON_POLY_DEFINITIONS.flatMap((def) => def.polys.sectorConfigs.map((s) => [s.sectorName, def.name] as const)),
]);
