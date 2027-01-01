import { makePersisted } from '@solid-primitives/storage';
import {
  Accessor,
  batch,
  Component,
  createEffect,
  createMemo,
  createSignal,
  DEV,
  For,
  onCleanup,
  Setter,
  Show,
  untrack,
} from 'solid-js';
import { BEARING_3D_OFFSET, DEFAULT_CRUISE_ALTITUDE, DEFAULT_SETTINGS, PITCH_3D } from '~/lib/defaults';
import { Section, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui-core';
import { MapStyleSelector } from '~/components/MapStyleSelector';
import { createStore, produce } from 'solid-js/store';
import {
  BASE_MAPS,
  CENTER_POLY_DEFINITIONS,
  DEFAULT_VIEWPORT,
  MAGNETIC_VARIATION_DEG,
  TRACON_POLY_DEFINITIONS,
} from '~/lib/config';
import {
  CenterAirspaceDisplayState,
  AppDisplayState,
  CenterAreaDefinition,
  FillPaint,
  NorthReference,
  BaseMapState,
  PopupState,
  SectorCombination,
  Settings,
  TraconAirspaceConfig,
  TraconAirportConfig,
  TraconAreaPolys,
  TraconAirspaceDisplayState,
} from '~/lib/types';
import { Checkbox } from '~/components/ui-core/Checkbox';
import { Footer } from '~/components/Footer';
import { MapReset, sameAngles } from '~/components/MapReset';
import { SegmentedToggleButton } from '~/components/SegmentedToggleButton';
import { SideViewLine } from '~/components/SideViewLine';
import { SideViewPanel } from '~/components/SideViewPanel';
import { SideViewRouteMarkers } from '~/components/SideViewRouteMarkers';
import { useSideView } from '~/lib/useSideView';

// Mapbox
import MapGL, { Viewport } from 'solid-map-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

import { BaseMaps } from '~/components/BaseMaps';
import { BaseMapColorSync } from '~/components/BaseMapColorSync';
import { MapStyleSwitch } from '~/components/MapStyleSwitch';
import { GeojsonPolySources } from '~/components/GeojsonPolySources';
import { GeojsonPolyLayers, POLYGON_ZORDER_ANCHOR } from '~/components/GeojsonPolyLayers';
import { ZOrderAnchor } from '~/components/ZOrderAnchor';
import { SectorDisplayWithControls } from '~/components/SectorDisplayWithControls';
import { SettingsDialog } from '~/components/SettingsDialog';
import type { GeoJSONFeature, Map as MapboxMap, MapMouseEvent } from 'mapbox-gl';
import { getUniqueLayers, isTransparentFill, getGeojsonSources } from '~/lib/geojson';
import { logIfDev } from '~/lib/dev';
import { InfoPopup } from '~/components/InfoPopup';
import { traconCeilingOf } from '~/lib/popupRows';
import { TopMenuBar, OpenMenu } from '~/components/TopMenuBar';
import { AviationOverlayLayers } from '~/components/AviationOverlayLayers';
import { AviationOverlayLayers3D, AviationZOrderAnchors3D } from '~/components/AviationOverlayLayers3D';
import { ShareButton } from '~/components/ShareButton';
import { SectorCombinePanel } from '~/components/SectorCombinePanel';
import { AltitudeViewLabels } from '~/components/AltitudeViewLabels';
import { AltitudeView, LabelledView } from '~/lib/altitudeView';
import { createCenterMap, createDisplayedPolygons } from '~/lib/sectorShapes';
import {
  buildOwnerMap,
  CENTER_SECTOR_NAMES,
  sanitizeCombinations,
  TRACON_SECTOR_NAMES,
} from '~/lib/sectorCombinations';
import { Combine } from 'lucide-solid';
import { cn } from '~/lib/utils';
import { Coord, DisplayedRoute, Route, RouteAddResult, RouteInput } from '~/lib/routeTypes';
import { buildRoute } from '~/lib/routeBuilder';
import { buildOverlayAltitudes, OverlayAltitudes } from '~/lib/altitudeProfile';
import { failedRoute, isDrawable, isSameRoute, nextRouteColor, restoreRoutes } from '~/lib/displayedRoutes';
import { procedureKey } from '~/lib/procedureGeojson';
import { buildProcedureOverlays, buildRouteOverlay, Overlay, routeProcedures, uniqueOverlays } from '~/lib/overlay';
import { DisplayedFix } from '~/lib/fixesTypes';
import { lookUpFix } from '~/lib/fixLookup';
import { fixFeatureKey, fixKey, FixFeature } from '~/lib/mapGeometry';
import { FRD_RE } from '~/lib/routeParser';
import { runIfDev } from '~/lib/dev';
import { parseSavedFixes, parseSavedRoutes, SavedFix, SavedRoute } from '~/lib/savedItems';
import { baseMapStorage, mapStyleStorage } from '~/lib/savedMapSettings';
import { useAirportSections } from '~/lib/useAirportSections';
import {
  getURLStateParam,
  decodeStateFromURL,
  applyURLStateToDefaults,
  getURLConfigState,
  getURLCombinations,
  getURLEmbedView,
  getURLMapDisplay,
  DEFAULT_CONFIGS,
  URL_STATE_PARAM,
} from '~/lib/urlState';

const EMPTY_FIX_FEATURES: FixFeature[] = [];

type SidebarTab = 'tracon' | 'center';

/** Storage of an embedded map: remembers nothing. */
const NO_STORAGE = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {},
};

/** Map corner tag of each labelled view, naming the map in screenshots. */
const ALTITUDE_VIEW_TAGS: Record<LabelledView, string> = {
  low: 'LOW',
  high: 'HIGH',
  tracon: 'TRACON',
};

const createCenterDefaultState = (area: CenterAreaDefinition): CenterAirspaceDisplayState => ({
  name: area.name,
  sectors: area.sectors.map((s) => ({
    name: s.sectorName,
    isDisplayed: false,
    color: s.defaultColor,
  })),
});

const createTraconDefaultState = (config: TraconAreaPolys): TraconAirspaceDisplayState => ({
  name: config.name,
  selectedConfig: config.defaultConfig,
  sectors: config.sectorConfigs.map((c) => ({
    name: c.sectorName,
    parentAreaName: config.name,
    isDisplayed: false,
    color: c.defaultColor,
  })),
});

const App: Component = () => {
  const urlStateParam = getURLStateParam();
  const decodedURLState = decodeStateFromURL(urlStateParam, CENTER_POLY_DEFINITIONS, TRACON_POLY_DEFINITIONS);
  const urlConfigState = getURLConfigState(decodedURLState);

  // `embed=low|high|tracon` shows only that labelled map, without any controls, for use on
  // another site. It shows what the link says and nothing else: the visitor's own saved state is
  // neither read nor changed. (Browsers may also block localStorage in a third-party iframe.)
  const embedView = getURLEmbedView();
  const storage = embedView ? NO_STORAGE : localStorage;
  // Only embed links carry map settings; otherwise these are the defaults.
  const initialMap = getURLMapDisplay(embedView ? decodedURLState : null);
  const bearingOf = (north: NorthReference) => (north === 'magnetic' ? MAGNETIC_VARIATION_DEG : 0);

  const [viewport, setViewport] = makePersisted(
    createSignal<Viewport>({ ...DEFAULT_VIEWPORT, bearing: bearingOf(initialMap.northReference) }),
    { name: 'viewport', storage },
  );

  const [mapStyle, setMapStyle] = makePersisted(createSignal(initialMap.mapStyle), {
    name: 'mapStyle',
    storage,
    ...mapStyleStorage,
  });
  // The map starts with this style. MapStyleSwitch applies later ones.
  const initialStyleUrl = mapStyle().value;

  const [baseMaps, setBaseMaps] = makePersisted(
    createStore<BaseMapState[]>(
      BASE_MAPS.map((m) => ({
        id: m.name,
        baseMap: m,
        checked: initialMap.baseMaps.includes(m.name),
      })),
    ),
    { name: 'baseMaps', storage, ...baseMapStorage },
  );

  const [cursor, setCursor] = createSignal('grab');

  const [settings, setSettings] = makePersisted(createStore<Settings>(DEFAULT_SETTINGS), {
    name: 'settings',
    storage,
  });
  // Settings saved before the cruise altitude existed.
  if (!settings.route) setSettings('route', { cruiseAltitude: DEFAULT_CRUISE_ALTITUDE });

  const centerSources = CENTER_POLY_DEFINITIONS.flatMap((a) =>
    a.sectors.map((s: { sectorName: string; polyUrl: string }) => ({
      id: s.sectorName,
      url: s.polyUrl,
    })),
  );

  const traconSources = TRACON_POLY_DEFINITIONS.flatMap((p) => getGeojsonSources(p.polys));

  const allSources = [...centerSources, ...traconSources];

  const [activeTab, setActiveTab] = createSignal<SidebarTab>('tracon');

  // Create default state
  const defaultDisplayState: AppDisplayState = {
    centerDisplayStates: CENTER_POLY_DEFINITIONS.map(createCenterDefaultState),
    areaDisplayStates: TRACON_POLY_DEFINITIONS.map((p) => createTraconDefaultState(p.polys)),
  };

  // Invalidate persisted state if area or sector names don't match current config
  // (handles added and renamed sectors without requiring users to clear localStorage)
  const storedDisplay = storage.getItem('currentDisplay');
  if (storedDisplay) {
    try {
      const parsed = JSON.parse(storedDisplay) as AppDisplayState;
      const namesOf = (areas: { name: string; sectors: { name: string }[] }[]) =>
        JSON.stringify(areas.map((a) => [a.name, a.sectors.map((s) => s.name)]));

      if (
        namesOf(parsed.centerDisplayStates) !== namesOf(defaultDisplayState.centerDisplayStates) ||
        namesOf(parsed.areaDisplayStates) !== namesOf(defaultDisplayState.areaDisplayStates)
      ) {
        storage.removeItem('currentDisplay');
      }
    } catch {
      storage.removeItem('currentDisplay');
    }
  }

  // Create persisted store (will load from localStorage if available)
  const [allStore, setAllStore] = makePersisted(createStore<AppDisplayState>(defaultDisplayState), {
    name: 'currentDisplay',
    storage,
  });

  // If URL state exists, override whatever makePersisted loaded from localStorage
  if (decodedURLState) {
    const urlDisplayState = applyURLStateToDefaults(
      decodedURLState,
      CENTER_POLY_DEFINITIONS,
      TRACON_POLY_DEFINITIONS,
      createCenterDefaultState,
      createTraconDefaultState,
    );
    setAllStore(urlDisplayState);
  }

  // Combined sectors are kept apart from the per-sector display state, so un-combining restores
  // each sector's own color and visibility. (The preset buttons of the combine panel do change the
  // visibility, see `applyTraconCombinations`.) A share link replaces the stored ones (a link
  // without combinations for a facility clears them, like it resets sectors to defaults).
  const urlCombinations = decodedURLState ? getURLCombinations(decodedURLState) : null;
  const [centerCombinations, setCenterCombinations] = makePersisted(createSignal<SectorCombination[]>([]), {
    name: 'centerCombinations',
    storage,
  });
  setCenterCombinations(urlCombinations?.center ?? sanitizeCombinations(centerCombinations(), CENTER_SECTOR_NAMES));
  const [traconCombinations, setTraconCombinations] = makePersisted(createSignal<SectorCombination[]>([]), {
    name: 'traconCombinations',
    storage,
  });
  setTraconCombinations(urlCombinations?.tracon ?? sanitizeCombinations(traconCombinations(), TRACON_SECTOR_NAMES));
  const centerOwners = createMemo(() => buildOwnerMap(centerCombinations()));
  const traconOwners = createMemo(() => buildOwnerMap(traconCombinations()));
  // Center sectors are numbered and TRACON sectors named, so one map holds both for the popup.
  const sectorOwners = createMemo(() => new Map([...centerOwners(), ...traconOwners()]));
  // Combines the active tab's facility; closed when the tab changes.
  const [combinePanelOpen, setCombinePanelOpen] = createSignal(false);
  const activeCombinations = () => (activeTab() === 'center' ? centerCombinations() : traconCombinations());

  const [popup, setPopup] = createStore<PopupState>({
    hoveredPolys: [],
    traconCeiling: 0,
    vis: false,
  });

  const [openMenu, setOpenMenu] = createSignal<OpenMenu>(null);

  // Saved airports, routes and fixes are in their lists from the start, and get their nav data later.
  // So what can't be loaded stays in the list, and stays saved.
  const airports = useAirportSections(storage);
  const { displayedProcedures } = airports;

  const [savedFixes, setSavedFixes] = makePersisted(createSignal<SavedFix[]>([]), {
    name: 'fixes',
    storage,
    deserialize: parseSavedFixes,
  });
  const [displayedFixes, setDisplayedFixes] = createSignal<DisplayedFix[]>(
    savedFixes().map(({ input }) => ({ input, candidates: [], isLoading: false, problem: null })),
  );
  createEffect(() => setSavedFixes(displayedFixes().map(({ input }) => ({ input }))));

  const [savedRoutes, setSavedRoutes] = makePersisted(createSignal<SavedRoute[]>([]), {
    name: 'routes',
    storage,
    deserialize: parseSavedRoutes,
  });
  const [displayedRoutes, setDisplayedRoutes] = createSignal<DisplayedRoute[]>(restoreRoutes(savedRoutes()));
  /** Cruise altitudes (feet) of the routes that don't use the default, by route id. For 3D and the side view. */
  const [routeCruise, setRouteCruise] = createStore<Record<string, number | undefined>>(
    Object.fromEntries(displayedRoutes().map((entry, i) => [entry.id, savedRoutes()[i].cruise])),
  );
  createEffect(() =>
    setSavedRoutes(
      displayedRoutes().map(({ id, color, route: { departure, destination, raw } }) => ({
        departure,
        destination,
        raw,
        color,
        cruise: routeCruise[id],
      })),
    ),
  );
  /** By route id. Apart from the routes, because a new object there would mount the row and its layers again. */
  const [loadingRoutes, setLoadingRoutes] = createStore<Record<string, boolean | undefined>>({});
  const cruiseOf = (routeId: string) => routeCruise[routeId] ?? settings.route.cruiseAltitude;
  const [is3D, setIs3D] = createSignal(false);
  // Low/High show the checked center sectors on that map, labelled; TRACON the checked TRACON
  // sectors. Session-only, like 3D.
  const [altitudeView, setAltitudeView] = createSignal<AltitudeView>(embedView ?? 'all');

  const centerMap = createCenterMap(altitudeView, allStore, centerOwners);

  const selectTab = (tab: SidebarTab) => {
    if (tab === activeTab()) return;
    setActiveTab(tab);
    // Each tab has its own labelled views and combine panel; the other tab's controls are gone.
    setAltitudeView('all');
    setCombinePanelOpen(false);
  };

  // Which north points up. Persisted because the viewport (bearing included) is persisted.
  // Only the camera rotates; overlay geometry is always in true coordinates.
  const [northReference, setNorthReference] = makePersisted(createSignal(initialMap.northReference), {
    name: 'northReference',
    storage,
  });
  const northBearing = () => bearingOf(northReference());
  const cameraAngles = () => ({
    pitch: is3D() ? PITCH_3D : 0,
    bearing: northBearing() + (is3D() ? BEARING_3D_OFFSET : 0),
  });
  const defaultViewport = createMemo(() => ({ ...DEFAULT_VIEWPORT, ...cameraAngles() }));

  // 3D isn't saved, so a view saved in 3D starts flat. A flat map keeps its rotation.
  if (viewport().pitch) setViewport((v) => ({ ...v, ...cameraAngles() }));

  let map: MapboxMap | undefined;
  /** Where the camera move that the app started ends, while it runs or waits for the map to load. */
  let cameraTarget: Viewport | null = null;
  /** The angles of a move that the user interrupted. Without them, 3D or Mag N would be only half applied. */
  let unfinishedAngles: Pick<Viewport, 'pitch' | 'bearing'> | null = null;

  /**
   * Moves the camera, also while it is moving: a change made during an earlier move is added to
   * where that one was going. Call it from event handlers, not from effects. It doesn't go through
   * MapGL's `viewport`, because solid-map-gl ignores that while the map moves, and never stops
   * applying it when the system asks for reduced motion.
   */
  const moveCamera = (change: Partial<Viewport>) => {
    const target = { ...(cameraTarget ?? { ...viewport(), ...unfinishedAngles }), ...change };
    cameraTarget = null;
    unfinishedAngles = null;
    map?.flyTo(target);
    cameraTarget = !map || map.isMoving() ? target : null;
  };

  const handleMapLoad = (evt: { target: MapboxMap }) => {
    map = evt.target;
    if (cameraTarget) moveCamera({});
  };

  // Waits until the drag or zoom that interrupted the move is over: starting a move would cancel it.
  // `:active` is a mouse button held on the map, which isn't a movement yet.
  let finishTimer: ReturnType<typeof setTimeout> | undefined;
  const finishAnglesWhenStill = () => {
    clearTimeout(finishTimer);
    finishTimer = setTimeout(() => {
      if (!unfinishedAngles || !map) return;
      if (map.isMoving() || map.getCanvasContainer().matches(':active')) finishAnglesWhenStill();
      else moveCamera({});
    }, 250);
  };

  const handleViewportChange = (v: Viewport) => {
    setViewport(v);
    if (v.inTransit) return;
    if (cameraTarget && !sameAngles(v, cameraTarget)) {
      unfinishedAngles = { pitch: cameraTarget.pitch, bearing: cameraTarget.bearing };
    }
    cameraTarget = null;
    if (unfinishedAngles) finishAnglesWhenStill();
  };

  const setViewMode = (mode: '2d' | '3d') => {
    const newIs3D = mode === '3d';
    // The labelled views are flat; 3D shows every altitude again.
    if (newIs3D) {
      setAltitudeView('all');
      setPopup('vis', false);
    }
    setIs3D(newIs3D);
    moveCamera(cameraAngles());
  };

  const changeAltitudeView = (view: AltitudeView) => {
    if (view !== 'all') {
      if (is3D()) setViewMode('2d');
      // `altitudeHover` only runs over the map, so the last popup would stay on the labelled map.
      setPopup('vis', false);
    }
    setAltitudeView(view);
  };

  const changeNorthReference = (north: NorthReference) => {
    setNorthReference(north);
    moveCamera({ bearing: cameraAngles().bearing });
  };

  const sideView = useSideView({
    store: allStore,
    centerOwners,
    traconOwners,
    owners: sectorOwners,
    routes: displayedRoutes,
    altitudesOf: (entry) => buildOverlayAltitudes([entry], [], cruiseOf, settings.route.cruiseAltitude),
    map: () => map,
    centerMapOn: ({ lat, lon }) => moveCamera({ center: [lon, lat] }),
  });

  const sectorColors = createMemo(
    () =>
      new Map<string, string>(
        [...allStore.centerDisplayStates, ...allStore.areaDisplayStates]
          .flatMap((a) => a.sectors)
          .map((s) => [s.name, s.color]),
      ),
  );

  /** Whether the last press closed a menu. The click that it starts isn't meant for the map. */
  let hasClosedMenu = false;
  const handlePress = () => {
    hasClosedMenu = openMenu() !== null || document.querySelector('[role=listbox]') !== null;
  };
  // In the capture phase, to come before the menus close.
  window.addEventListener('pointerdown', handlePress, true);
  onCleanup(() => window.removeEventListener('pointerdown', handlePress, true));

  const handleMapClick = (evt: MapMouseEvent) => {
    // The markers of the side view are on the map too.
    const isOnMarker = (evt.originalEvent.target as Element).closest('.mapboxgl-marker') !== null;
    if (!sideView.isOpen() || isOnMarker || hasClosedMenu) return;
    sideView.placeAt({ lat: evt.lngLat.lat, lon: evt.lngLat.lng });
  };

  const altitudeHover = (evt: MapMouseEvent) => {
    // 3D stacks extrusions; the labelled views already label every polygon.
    if (is3D() || altitudeView() !== 'all') {
      setPopup('vis', false);
      return;
    }
    if (!evt.target.isStyleLoaded()) return;
    const features: GeoJSONFeature[] = evt.target.queryRenderedFeatures(evt.point, {
      filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['has', 'minAlt'], ['has', 'maxAlt']],
    });
    const fillLayers = getUniqueLayers(features.filter((f) => f.layer?.type == 'fill'));
    if (fillLayers.length > 0) {
      logIfDev(fillLayers);
      let transparentLayers: GeoJSONFeature[] = [];
      let visibleLayers: GeoJSONFeature[] = [];
      fillLayers.forEach((l) =>
        isTransparentFill(l.layer?.paint as FillPaint) ? transparentLayers.push(l) : visibleLayers.push(l),
      );
      // From every polygon: an unchecked TRACON still keeps center out of its airspace.
      const traconCeiling = traconCeilingOf(fillLayers);
      if (settings.popup.showUncheckedSectors) {
        setPopup(
          produce((state) => {
            state.traconCeiling = traconCeiling;
            state.vis = settings.popup.uncheckedSectorsInVisibleSectorsOnly ? visibleLayers.length > 0 : true;
            state.hoveredPolys = fillLayers;
          }),
        );
      } else {
        setPopup(
          produce((state) => {
            state.traconCeiling = traconCeiling;
            state.vis = visibleLayers.length > 0;
            state.hoveredPolys = visibleLayers;
          }),
        );
      }
    } else {
      setPopup('vis', false);
    }
  };

  createEffect(() => {
    if (popup.vis || (sideView.isOpen() && !sideView.route() && !sideView.cut())) setCursor('crosshair');
    else setCursor('grab');
  });

  const routesByBuild = createMemo(() =>
    displayedRoutes()
      .filter((entry) => isDrawable(entry.route))
      .sort((a, b) => a.buildNumber - b.buildNumber),
  );

  // Stack order (Mapbox adds in mount order; later paints on top):
  //   1. Route line overlays (bottom), the last built on top. In list order, a
  //      retried route would move down when a style switch mounts them again.
  //   2. SID/STAR overlays of the routes, sequence-filtered to the transition.
  //      Skipped when the user has the same procedure toggled in the sidebar
  //      (full version wins; avoids duplicate Mapbox source ids). Routes can
  //      share a SID or STAR, so each sequence is kept once.
  //   3. User-toggled procedures, full (top).
  const overlays = createMemo<Overlay[]>(() => {
    const userProcs = displayedProcedures();
    const userKeys = new Set(userProcs.map(procedureKey));
    const userOverlays = userProcs.flatMap(buildProcedureOverlays);
    const routes = routesByBuild();
    const routeProcOverlays = uniqueOverlays(
      routes
        .flatMap((entry) => routeProcedures(entry.route))
        .filter((p) => !userKeys.has(procedureKey(p)))
        .flatMap(buildProcedureOverlays),
    );
    return [...routes.map(buildRouteOverlay), ...routeProcOverlays, ...userOverlays];
  });

  // Read only in 3D.
  const overlayAltitudes = createMemo<Map<Overlay, OverlayAltitudes>>(() =>
    is3D()
      ? buildOverlayAltitudes(routesByBuild(), displayedProcedures(), cruiseOf, settings.route.cruiseAltitude)
      : new Map(),
  );
  const sectorsIn3D = createDisplayedPolygons(() => is3D() && overlays().length > 0, allStore, centerOwners, traconOwners);

  let routeBuildCounter = displayedRoutes().length;

  /** Adds a route to the list, or puts it in the place of `replaced`, with its color, cruise altitude and side view. */
  const putRoute = (route: Route, buildNumber: number, replaced?: DisplayedRoute) => {
    const added: DisplayedRoute = {
      id: `route-${buildNumber}`,
      buildNumber,
      color: replaced?.color ?? nextRouteColor(displayedRoutes()),
      route,
    };
    batch(() => {
      if (replaced) {
        setRouteCruise(added.id, routeCruise[replaced.id]);
        if (isDrawable(route)) sideView.replaceRoute(replaced.id, added.id);
        else if (sideView.route()?.entry.id === replaced.id) sideView.close();
      }
      setDisplayedRoutes((prev) =>
        replaced ? prev.map((entry) => (entry === replaced ? added : entry)) : [...prev, added],
      );
    });
  };

  const handleRouteAdd = async (input: RouteInput): Promise<RouteAddResult> => {
    // A route with problems can be added again, because loading the nav data may have failed.
    const retried = displayedRoutes().find((entry) => isSameRoute(entry.route, input));
    if (retried && (retried.route.errors.length === 0 || loadingRoutes[retried.id])) {
      return {
        added: false,
        errors: [{ token: `${input.departure} to ${input.destination}`, reason: 'Already added' }],
      };
    }
    runIfDev(() => console.log('[route] add', input));
    const buildNumber = ++routeBuildCounter;
    const route = await buildRoute(input);
    runIfDev(() => console.log('[route] resolved', route));
    // The user removed it in the meantime.
    if (retried && !displayedRoutes().includes(retried)) return { added: false, errors: [] };
    if (!isDrawable(route)) return { added: false, errors: route.errors };
    putRoute(route, buildNumber, retried);
    return { added: true, errors: route.errors };
  };

  /** Builds a route of the list again, or for the first time when it was saved. */
  const loadRoute = async (entry: DisplayedRoute) => {
    setLoadingRoutes(entry.id, true);
    const buildNumber = ++routeBuildCounter;
    const route = await buildRoute(entry.route).catch((err) => {
      console.error('[route] build failed', err);
      return failedRoute(entry.route);
    });
    batch(() => {
      setLoadingRoutes(entry.id, undefined);
      // Otherwise the user removed it in the meantime.
      if (displayedRoutes().includes(entry)) putRoute(route, buildNumber, entry);
    });
  };
  displayedRoutes().forEach(loadRoute);

  const handleRouteRetry = (id: string) => displayedRoutes().filter((entry) => entry.id === id).forEach(loadRoute);

  const handleRouteRemove = (id: string) => {
    if (sideView.route()?.entry.id === id) sideView.close();
    setRouteCruise(id, undefined);
    setDisplayedRoutes((prev) => prev.filter((entry) => entry.id !== id));
  };

  const mapCenter = (): Coord => {
    const c = viewport().center as unknown;
    if (Array.isArray(c)) return { lon: c[0] as number, lat: c[1] as number };
    const obj = c as { lng?: number; lon?: number; lat: number };
    return { lon: (obj.lng ?? obj.lon ?? 0) as number, lat: obj.lat };
  };

  const handleFixAdd = async (rawInput: string): Promise<string | null> => {
    const input = rawInput.trim().toUpperCase();
    if (!input) return 'Enter a fix, FRD, or lat/lon';
    if (displayedFixes().some((f) => f.input === input)) return 'Already added';

    const candidates = await lookUpFix(input, mapCenter());
    if (candidates.length === 0) return FRD_RE.test(input) ? 'Could not resolve FRD' : 'Fix not found';
    setDisplayedFixes((prev) => [...prev, { input, candidates, isLoading: false, problem: null }]);
    return null;
  };

  /** Looks up a fix of the list again, or for the first time when it was saved. */
  const loadFix = async ({ input }: DisplayedFix) => {
    // Does nothing when the user has removed it in the meantime.
    const update = (change: Partial<DisplayedFix>) =>
      setDisplayedFixes((prev) => prev.map((f) => (f.input === input ? { ...f, ...change } : f)));
    update({ isLoading: true, problem: null });
    try {
      const candidates = await lookUpFix(input, mapCenter());
      update({ candidates, isLoading: false, problem: candidates.length === 0 ? 'Not found' : null });
    } catch (err) {
      console.error('[fixes] lookup failed', err);
      update({ isLoading: false, problem: 'Failed' });
    }
  };
  displayedFixes().forEach(loadFix);

  const handleFixRetry = (input: string) => displayedFixes().filter((f) => f.input === input).forEach(loadFix);

  const handleFixRemove = (input: string) => {
    setDisplayedFixes((prev) => prev.filter((f) => f.input !== input));
  };

  // Fixes already drawn by procedure/route fix sources, used to suppress
  // standalone-fix candidates that would otherwise render an overlapping dot
  // and label at the same coord.
  const overlayFixKeys = createMemo(
    () => new Set(overlays().flatMap((overlay) => overlay.fixFeatures.map(fixFeatureKey))),
  );

  const standaloneFixFeatures = createMemo<FixFeature[]>(() => {
    const fixes = displayedFixes();
    if (fixes.length === 0) return EMPTY_FIX_FEATURES;
    const blocked = overlayFixKeys();
    const out = fixes.flatMap((entry) =>
      entry.candidates
        .filter((c) => !blocked.has(fixKey(c)))
        .map((c) => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: [c.lon, c.lat] as [number, number] },
          properties: { text: entry.input, identifier: c.identifier },
        })),
    );
    return out.length === 0 ? EMPTY_FIX_FEATURES : out;
  });

  // Helper to create a persisted config signal that uses URL state if available
  // makePersisted ignores initial value if localStorage has data, so we must
  // explicitly set the value after creation when URL state is present
  const createConfigSignal = <T,>(
    defaultValue: T,
    urlValue: T | undefined,
    storageName: string,
  ): [Accessor<T>, Setter<T>] => {
    const [get, set] = makePersisted(createSignal<T>(defaultValue), { name: storageName, storage });
    // If URL state exists, override whatever makePersisted loaded from localStorage
    if (urlValue !== undefined) {
      set(() => urlValue);
    }
    return [get, set];
  };

  const [bayConfig, setBayConfig] = createConfigSignal<TraconAirspaceConfig>(
    DEFAULT_CONFIGS.bayConfig,
    urlConfigState.bayConfig,
    'bayConfig',
  );
  const [sfoConfig, setSfoConfig] = createConfigSignal<TraconAirportConfig>(
    DEFAULT_CONFIGS.sfoConfig,
    urlConfigState.sfoConfig,
    'sfoConfig',
  );
  const [oakConfig, setOakConfig] = createConfigSignal<TraconAirportConfig>(
    DEFAULT_CONFIGS.oakConfig,
    urlConfigState.oakConfig,
    'oakConfig',
  );
  const [sjcConfig, setSjcConfig] = createConfigSignal<TraconAirportConfig>(
    DEFAULT_CONFIGS.sjcConfig,
    urlConfigState.sjcConfig,
    'sjcConfig',
  );

  // Everything a share link sets (sectors, configs, combinations) is now saved to localStorage.
  // Drop `?s=` from the address bar so a reload keeps later edits instead of re-applying the link.
  // An embedded map saves nothing, so it needs the link again on a reload.
  if (urlStateParam !== null && !embedView) {
    const url = new URL(window.location.href);
    url.searchParams.delete(URL_STATE_PARAM);
    history.replaceState(history.state, '', url);
  }

  const sfoOptions = createMemo(() => {
    if (bayConfig() === 'SFOW') {
      return ['SFOW'];
    } else if (bayConfig() === 'SFOE') {
      return ['SFO19', 'SFO10'];
    } else {
      return [];
    }
  });

  const oakOptions = createMemo(() => (bayConfig() === 'SFOW' ? ['OAKW', 'OAKE'] : ['OAKE']));
  const sjcOptions = createMemo(() => (bayConfig() === 'SFOW' ? ['SJCW', 'SJCE'] : ['SJCE']));

  const areaA: Accessor<TraconAirspaceConfig> = createMemo(() => {
    if (bayConfig() === 'SFOW') {
      return sjcConfig() === 'SJCE' ? 'SJCE' : 'SFOW';
    } else {
      return bayConfig() === 'SFOE' ? 'SFOE' : '';
    }
  });

  const areaBC: Accessor<TraconAirspaceConfig> = createMemo(() => {
    if (bayConfig() === 'SFOW') {
      return oakConfig() === 'OAKE' ? 'OAKE' : 'SFOW';
    } else {
      if (bayConfig() === 'SFOE') {
        return sfoConfig() === 'SFO19' ? 'SFOE' : 'SFO10';
      } else {
        return '';
      }
    }
  });

  const areaD: Accessor<TraconAirspaceConfig> = createMemo(() => {
    if (bayConfig() === 'SFOW') {
      return oakConfig() === 'OAKE' ? 'OAKE' : 'SFOW';
    } else {
      return bayConfig() === 'SFOE' ? 'SFOE' : '';
    }
  });

  const rapcon: Accessor<TraconAirspaceConfig> = createMemo(() => {
    return bayConfig();
  });

  createEffect((isInitialLoad) => {
    const currentBayConfig = bayConfig();

    if (currentBayConfig === 'SFOW') {
      setSfoConfig(DEFAULT_CONFIGS.sfoConfig);

      if (!isInitialLoad) {
        setOakConfig(DEFAULT_CONFIGS.oakConfig);
        setSjcConfig(DEFAULT_CONFIGS.sjcConfig);
      }
    } else if (currentBayConfig === 'SFOE') {
      const currentSfoConfig = untrack(sfoConfig);
      if (currentSfoConfig === DEFAULT_CONFIGS.sfoConfig || currentSfoConfig == null) {
        setSfoConfig('SFO19');
      }

      setOakConfig('OAKE');
      setSjcConfig('SJCE');
    }
    return false;
  }, true);

  // Console debugging effects only created in DEV
  if (import.meta.env.DEV) {
    createEffect(() => {
      console.log('Sectors display state', allStore.areaDisplayStates);
    });
    createEffect(() => {
      console.log('Popup visibility state changed', popup.vis);
    });
  }

  return (
    <div class="flex h-screen">
      <Show when={!embedView}>
        <div class="flex flex-col bg-slate-900 p-4 justify-between overflow-auto overscroll-contain z-50 pr-6">
          <div class="flex flex-col space-y-4">
            <h1 class="text-white text-2xl">ZOA Visualizer</h1>

            <Section header="Style">
              <MapStyleSelector style={mapStyle} setStyle={setMapStyle} />
            </Section>

            <Section header="Base Maps">
              <div class="flex flex-col space-y-1">
                <For each={baseMaps}>
                  {(m) => (
                    <Checkbox
                      label={m.baseMap.name}
                      checked={m.checked}
                      onChange={(val: boolean) => setBaseMaps((other) => other.id === m.id, 'checked', val)}
                    />
                  )}
                </For>
              </div>
            </Section>

            <Section header="" class="space-y-2">
              <div class="flex border-b border-slate-600 mb-2">
                <button
                  class={`px-4 py-2 font-medium ${activeTab() === 'tracon' ? 'text-blue-400 border-b-2 border-blue-400' : 'text-slate-400 hover:text-slate-200'}`}
                  onClick={() => selectTab('tracon')}
                >
                  TRACON
                </button>
                <button
                  class={`px-4 py-2 font-medium ${activeTab() === 'center' ? 'text-blue-400 border-b-2 border-blue-400' : 'text-slate-400 hover:text-slate-200'}`}
                  onClick={() => selectTab('center')}
                >
                  Center
                </button>
              </div>

              <Show when={activeTab() === 'tracon'}>
                {/*Temporary select for SFOW/SFOE*/}
                <div>
                  <span class="block text-md text-white mb-1">Bay Flow</span>
                  <Select
                    options={['SFOW', 'SFOE']}
                    value={bayConfig()}
                    onChange={(val) => {
                      if (val) {
                        setBayConfig(val);
                      }
                    }}
                    disallowEmptySelection={true}
                    itemComponent={(props) => <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>}
                  >
                    <SelectTrigger aria-label="Map Style" class="w-[180px] cursor-pointer">
                      <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                    </SelectTrigger>
                    <SelectContent />
                  </Select>
                </div>

                <div>
                  <span class="block text-md text-white mb-1">Airport Configs</span>
                  <div class="flex flex-col space-y-2">
                    <Select
                      options={sfoOptions()}
                      value={sfoConfig()}
                      onChange={(val) => {
                        if (val) {
                          setSfoConfig(val);
                        }
                      }}
                      disallowEmptySelection={true}
                      itemComponent={(props) => <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>}
                    >
                      <SelectTrigger aria-label="Map Style" class="w-[180px] cursor-pointer">
                        <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                      </SelectTrigger>
                      <SelectContent />
                    </Select>

                    <Select
                      options={oakOptions()}
                      value={oakConfig()}
                      onChange={(val) => {
                        if (val) {
                          setOakConfig(val);
                        }
                      }}
                      disallowEmptySelection={true}
                      itemComponent={(props) => <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>}
                    >
                      <SelectTrigger aria-label="Map Style" class="w-[180px] cursor-pointer">
                        <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                      </SelectTrigger>
                      <SelectContent />
                    </Select>

                    <Select
                      options={sjcOptions()}
                      value={sjcConfig()}
                      onChange={(val) => {
                        if (val) {
                          setSjcConfig(val);
                        }
                      }}
                      disallowEmptySelection={true}
                      itemComponent={(props) => <SelectItem item={props.item}>{props.item.rawValue}</SelectItem>}
                    >
                      <SelectTrigger aria-label="Map Style" class="w-[180px] cursor-pointer">
                        <SelectValue<string>>{(state) => state.selectedOption()}</SelectValue>
                      </SelectTrigger>
                      <SelectContent />
                    </Select>
                  </div>
                </div>

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'Area A'}
                  store={allStore}
                  setStore={setAllStore}
                  dependentOnConfig={areaA()}
                />

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'Area B'}
                  store={allStore}
                  setStore={setAllStore}
                  dependentOnConfig={areaBC()}
                />

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'Area C'}
                  store={allStore}
                  setStore={setAllStore}
                  dependentOnConfig={areaBC()}
                />

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'Area D'}
                  store={allStore}
                  setStore={setAllStore}
                  dependentOnConfig={areaD()}
                />

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'Area E CA'}
                  airspaceConfigOptions={['SMFS', 'SMFN']}
                  store={allStore}
                  setStore={setAllStore}
                />

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'Area E NV'}
                  airspaceConfigOptions={['RNOS', 'RNON']}
                  store={allStore}
                  setStore={setAllStore}
                />

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'FAT'}
                  airspaceConfigOptions={['FATS', 'FATN']}
                  store={allStore}
                  setStore={setAllStore}
                />

                <SectorDisplayWithControls
                  displayType="tracon"
                  owners={traconOwners}
                  airspaceGroup={'RAPCON'}
                  store={allStore}
                  setStore={setAllStore}
                  dependentOnConfig={rapcon()}
                />
              </Show>

              <Show when={activeTab() === 'center'}>
                <SectorDisplayWithControls
                  displayType="center"
                  owners={centerOwners}
                  airspaceGroup={'Area North'}
                  store={allStore}
                  setStore={setAllStore}
                />

                <SectorDisplayWithControls
                  displayType="center"
                  owners={centerOwners}
                  airspaceGroup={'Area East'}
                  store={allStore}
                  setStore={setAllStore}
                />

                <SectorDisplayWithControls
                  displayType="center"
                  owners={centerOwners}
                  airspaceGroup={'Area South'}
                  store={allStore}
                  setStore={setAllStore}
                />

                <SectorDisplayWithControls
                  displayType="center"
                  owners={centerOwners}
                  airspaceGroup={'Pac North'}
                  store={allStore}
                  setStore={setAllStore}
                />

                <SectorDisplayWithControls
                  displayType="center"
                  owners={centerOwners}
                  airspaceGroup={'Pac South'}
                  store={allStore}
                  setStore={setAllStore}
                />
              </Show>
            </Section>
          </div>
          <div>
            <div class="flex flex-col items-center gap-2 mt-4 mb-2">
              <button
                class={cn(
                  'flex items-center gap-1.5 h-8 px-3 text-sm font-medium rounded text-white transition-colors cursor-pointer',
                  combinePanelOpen() ? 'bg-slate-600 ring-1 ring-blue-400/60' : 'bg-slate-700 hover:bg-slate-600',
                )}
                title={`Combine ${activeTab() === 'center' ? 'center' : 'TRACON'} sectors onto one controller`}
                onClick={() => setCombinePanelOpen(!combinePanelOpen())}
              >
                <Combine class="w-4 h-4" />
                Combine sectors
                <Show when={activeCombinations().length > 0}>
                  <span class="text-xs text-slate-300">({activeCombinations().length})</span>
                </Show>
              </button>
              <Show
                when={activeTab() === 'center'}
                fallback={
                  <SegmentedToggleButton
                    variant="sidebar"
                    options={[
                      { value: 'all', label: 'All', description: 'all sectors' },
                      {
                        value: 'tracon',
                        label: 'Altitudes',
                        description: 'altitude map: checked TRACON sectors, labelled',
                      },
                    ]}
                    value={altitudeView()}
                    onChange={changeAltitudeView}
                  />
                }
              >
                <SegmentedToggleButton
                  variant="sidebar"
                  options={[
                    { value: 'all', label: 'All', description: 'all sectors' },
                    {
                      value: 'low',
                      label: 'Low',
                      description: 'low map: checked sectors starting below FL180, labelled',
                    },
                    {
                      value: 'high',
                      label: 'High',
                      description: 'high map: checked sectors to UNL or starting at FL180 or above, labelled',
                    },
                  ]}
                  value={altitudeView()}
                  onChange={changeAltitudeView}
                />
              </Show>
            </div>
            <Footer />
          </div>
        </div>
      </Show>
      <div class="flex flex-col grow min-w-0">
        <Show when={!embedView}>
          <TopMenuBar
            openMenu={openMenu()}
            setOpenMenu={setOpenMenu}
            airports={airports}
            routes={displayedRoutes()}
            onRouteAdd={handleRouteAdd}
            onRouteRetry={handleRouteRetry}
            onRouteRemove={handleRouteRemove}
            isRouteLoading={(id) => loadingRoutes[id] ?? false}
            cruiseOf={cruiseOf}
            onCruiseChange={(id, feet) => setRouteCruise(id, feet ?? undefined)}
            sideViewRouteId={sideView.route()?.entry.id ?? null}
            onSideViewToggle={(id) =>
              sideView.route()?.entry.id === id ? sideView.close() : sideView.openRoute(id)
            }
            fixes={displayedFixes()}
            onFixAdd={handleFixAdd}
            onFixRetry={handleFixRetry}
            onFixRemove={handleFixRemove}
          >
            <SettingsDialog settings={settings} setSettings={setSettings} />
            <ShareButton
              store={allStore}
              centerDefaults={CENTER_POLY_DEFINITIONS}
              traconDefaults={TRACON_POLY_DEFINITIONS}
              bayConfig={bayConfig}
              sfoConfig={sfoConfig}
              oakConfig={oakConfig}
              sjcConfig={sjcConfig}
              centerCombinations={centerCombinations}
              traconCombinations={traconCombinations}
              altitudeView={altitudeView}
              mapDisplay={() => ({
                mapStyle: mapStyle(),
                baseMaps: baseMaps.filter((m) => m.checked).map((m) => m.id),
                northReference: northReference(),
              })}
            />
          </TopMenuBar>
        </Show>
        <div class={cn('grow relative', { 'basis-0 min-h-40': sideView.isOpen() })}>
          <InfoPopup popupState={popup} settings={settings} owners={sectorOwners} clearLeftPanel={combinePanelOpen()} />

          <Show when={altitudeView() !== 'all'}>
            <div
              class={cn(
                'absolute top-5 z-40 px-2 py-1 rounded border border-gray-400 bg-white/70 text-gray-800 text-sm font-bold tracking-widest select-none pointer-events-none',
                combinePanelOpen() ? 'left-[372px]' : 'left-5',
              )}
            >
              {ALTITUDE_VIEW_TAGS[altitudeView() as LabelledView]}
            </div>
          </Show>

          <Show when={combinePanelOpen() && activeTab()} keyed>
            {(tab) => (
              <SectorCombinePanel
                displayType={tab}
                combinations={tab === 'center' ? centerCombinations : traconCombinations}
                setCombinations={(next) =>
                  tab === 'center' ? setCenterCombinations(next) : setTraconCombinations(next)
                }
                store={allStore}
                setStore={setAllStore}
                onClose={() => setCombinePanelOpen(false)}
              />
            )}
          </Show>

          <Show when={!embedView}>
            <div class="absolute top-5 right-5 z-50 flex space-x-2">
              <MapReset
                viewport={viewport()}
                defaultViewport={defaultViewport()}
                onReset={() => moveCamera(defaultViewport())}
              />
              <SegmentedToggleButton
                options={[
                  { value: 'true', label: 'True N', description: 'true north up' },
                  { value: 'magnetic', label: 'Mag N', description: `magnetic north up (${MAGNETIC_VARIATION_DEG}°E)` },
                ]}
                value={northReference()}
                onChange={changeNorthReference}
              />
              <SegmentedToggleButton
                options={[
                  { value: '2d', label: '2D', description: '2D view (flat, top-down)' },
                  { value: '3d', label: '3D', description: '3D view (sectors extruded by altitude)' },
                ]}
                value={is3D() ? '3d' : '2d'}
                onChange={setViewMode}
              />
              <button
                type="button"
                aria-pressed={sideView.isOpen()}
                title={
                  sideView.isOpen() ? 'Close the side view' : 'Side view: cut through the checked sectors at a point'
                }
                class={cn(
                  'border border-gray-400 rounded px-2 py-1 text-sm font-bold select-none transition cursor-pointer',
                  sideView.isOpen() ? 'bg-gray-700 text-white' : 'bg-white/50 text-gray-700 hover:bg-gray-300/50',
                )}
                onClick={() => (sideView.isOpen() ? sideView.close() : sideView.open())}
              >
                Side view
              </button>
            </div>
          </Show>

          <MapGL
            options={{
              accessToken: import.meta.env.VITE_MAPBOX_KEY,
              style: initialStyleUrl,
            }}
            viewport={viewport()}
            onViewportChange={handleViewportChange}
            onLoad={handleMapLoad}
            class="h-full w-full"
            debug={!!DEV}
            onMouseMove={altitudeHover}
            onClick={handleMapClick}
            cursorStyle={cursor()}
          >
            <MapStyleSwitch initialUrl={initialStyleUrl} styleUrl={mapStyle().value}>
              <BaseMaps baseMaps={baseMaps} />
              <BaseMapColorSync isDark={mapStyle().label === 'World Dark'} />
              <GeojsonPolySources sources={allSources} />
              <AviationZOrderAnchors3D />
              <GeojsonPolyLayers
                displayStateStore={allStore}
                type="tracon"
                allPolys={TRACON_POLY_DEFINITIONS}
                is3D={is3D}
                altitudeView={altitudeView}
                owners={traconOwners}
              />
              <GeojsonPolyLayers
                displayStateStore={allStore}
                type="center"
                is3D={is3D}
                altitudeView={altitudeView}
                centerMap={centerMap}
                owners={centerOwners}
              />
              {/* Polygon layers mounted later (new TRACON config, 2D ↔ 3D) insert below this. */}
              <ZOrderAnchor id={POLYGON_ZORDER_ANCHOR} />
              <Show
                when={is3D()}
                fallback={
                  <AviationOverlayLayers overlays={overlays()} standaloneFixFeatures={standaloneFixFeatures()} />
                }
              >
                <AviationOverlayLayers3D
                  overlays={overlays()}
                  altitudes={overlayAltitudes()}
                  sectors={sectorsIn3D()}
                  standaloneFixFeatures={standaloneFixFeatures()}
                />
              </Show>
              <AltitudeViewLabels
                view={altitudeView}
                store={allStore}
                centerMap={centerMap}
                traconOwners={traconOwners}
                isDark={mapStyle().label === 'World Dark'}
                fitWithBearing={embedView ? northBearing() : undefined}
              />
              <Show when={sideView.cut()}>
                {(cut) => (
                  <SideViewLine
                    cut={cut()}
                    widthNm={sideView.widthNm()}
                    hoverNm={sideView.hoverNm()}
                    onChange={sideView.setCut}
                  />
                )}
              </Show>
              <Show when={sideView.route()}>
                {(route) => (
                  <SideViewRouteMarkers
                    route={route()}
                    hoverNm={sideView.hoverNm()}
                    onDrag={sideView.dragAlongRoute}
                  />
                )}
              </Show>
            </MapStyleSwitch>
          </MapGL>
        </div>
        <Show when={sideView.isOpen()}>
          <SideViewPanel
            view={sideView}
            colorOf={(sector) => sectorColors().get(sector) ?? '#808080'}
            north={
              northReference() === 'magnetic'
                ? { variation: MAGNETIC_VARIATION_DEG, label: 'Mag N' }
                : { variation: 0, label: 'True N' }
            }
            isDark={mapStyle().label === 'World Dark'}
            // `altitudeHover` only runs over the map, so the last popup would cover the side view.
            onPointerEnter={() => setPopup('vis', false)}
          />
        </Show>
      </div>
    </div>
  );
};

export default App;
