import {
  Accessor,
  Component,
  createEffect,
  createMemo,
  createResource,
  createSignal,
  on,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { Layer, Source, useMapContext } from 'solid-map-gl';
import type { GeoJSONSource } from 'mapbox-gl';
import type { FeatureCollection, Point } from 'geojson';
import { AppDisplayState, TraconSectorDisplayState } from '~/lib/types';
import {
  AltitudeLabelProperties,
  altitudeLabelFeatures,
  AltitudeView,
  buildAltitudeLabels,
  CENTER_LABEL_OPTIONS,
  isCenterView,
  isSectorInView,
  SectorPolygon,
  TRACON_LABEL_OPTIONS,
} from '~/lib/altitudeView';
import { loadCenterPolygons, loadTraconPolygons } from '~/lib/sectorPolygons';
import { FitToPolygons } from '~/components/FitToPolygons';

interface AltitudeViewLabelsProps {
  view: Accessor<AltitudeView>;
  store: AppDisplayState;
  // Combined sectors of each facility (parents included) mapped to their parent.
  centerOwners: Accessor<ReadonlyMap<string, string>>;
  traconOwners: Accessor<ReadonlyMap<string, string>>;
  /** Dark base map: labels get a black outline instead of a white one. */
  isDark: boolean;
  /** Keep the labelled sectors in frame (see `FitToPolygons`), with this bearing. For embedded maps. */
  fitWithBearing?: number;
}

const SOURCE_ID = 'altitude-view-label-source';
// Must not end in `-text-layer`: BaseMapColorSync would repaint the text black/white.
const LAYER_ID = 'altitude-view-labels';

// TRACON shelves are about ten times smaller than center sectors (a few zoom levels), and
// often stack several owners, so their labels start smaller and grow later.
const CENTER_TEXT_SIZE = ['interpolate', ['linear'], ['zoom'], 5, 12, 7, 15, 9, 18];
const TRACON_TEXT_SIZE = ['interpolate', ['linear'], ['zoom'], 8, 10, 10, 13, 12, 16];

const samePolygons = (a: SectorPolygon[], b: SectorPolygon[]) => a.length === b.length && a.every((p, i) => p === b[i]);

/** Wait after the n-th failed fetch of the shapes: 2 s, 4 s, 8 s, … up to a minute. */
const retryDelayMs = (attempt: number) => Math.min(1000 * 2 ** attempt, 60_000);

/**
 * A facility's sector shapes, fetched the first time `wanted` turns true. A failed fetch is tried
 * again after a while as long as they are wanted (an embedded map never switches views), and the
 * next time `wanted` turns true. Undefined until loaded.
 */
function createShapes<T>(wanted: Accessor<boolean>, load: () => Promise<T[]>): Accessor<T[] | undefined> {
  const [attempt, setAttempt] = createSignal(0);
  const [shapes] = createResource(
    () => attempt() || false,
    () =>
      load().catch((err) => {
        console.error('[altitude view] could not load sector shapes', err);
        throw err;
      }),
  );
  createEffect(
    on(wanted, (isWanted) => {
      if (isWanted && (shapes.state === 'unresolved' || shapes.state === 'errored')) setAttempt((n) => n + 1);
    }),
  );
  createEffect(() => {
    if (!wanted() || shapes.state !== 'errored') return;
    const timer = setTimeout(() => setAttempt((n) => n + 1), retryDelayMs(untrack(attempt)));
    onCleanup(() => clearTimeout(timer));
  });
  return () => (shapes.state === 'ready' ? shapes() : undefined);
}

/**
 * Labels of the labelled views (center Low/High, TRACON): owner, top and bottom of each
 * polygon of the displayed sectors on that map, in the owner's color. Must be rendered inside
 * <MapGL>, after the polygon layers.
 */
export const AltitudeViewLabels: Component<AltitudeViewLabelsProps> = (props) => {
  const isTracon = () => props.view() === 'tracon';
  const centerShapes = createShapes(() => isCenterView(props.view()), loadCenterPolygons);
  const traconShapes = createShapes(isTracon, loadTraconPolygons);

  const centerSectors = createMemo(
    () => new Map(props.store.centerDisplayStates.flatMap((a) => a.sectors).map((s) => [s.name, s])),
  );
  const traconSectors = createMemo(
    () =>
      new Map<string, TraconSectorDisplayState>(
        props.store.areaDisplayStates.flatMap((a) => a.sectors).map((s) => [s.name, s]),
      ),
  );
  const traconConfigs = createMemo(() => new Map(props.store.areaDisplayStates.map((a) => [a.name, a.selectedConfig])));

  // A combined sector shows when its parent is checked, like its polygons. A TRACON polygon
  // shows in its own area's selected config, whichever area its parent is in.
  const visiblePolygons = createMemo<SectorPolygon[]>(
    () => {
      const view = props.view();
      if (isCenterView(view)) {
        const owners = props.centerOwners();
        return (centerShapes() ?? []).filter(
          (p) => centerSectors().get(owners.get(p.sector) ?? p.sector)?.isDisplayed && isSectorInView(view, p.sector),
        );
      }
      if (view === 'tracon') {
        const owners = props.traconOwners();
        const configs = traconConfigs();
        return (traconShapes() ?? []).filter((p) => {
          const config = configs.get(p.area);
          return (
            config !== undefined &&
            p.configs.includes(config) &&
            traconSectors().get(owners.get(p.sector) ?? p.sector)?.isDisplayed
          );
        });
      }
      return [];
    },
    [],
    { equals: samePolygons },
  );

  const labels = createMemo(() =>
    isTracon()
      ? buildAltitudeLabels(visiblePolygons(), props.traconOwners(), TRACON_LABEL_OPTIONS)
      : buildAltitudeLabels(visiblePolygons(), props.centerOwners(), CENTER_LABEL_OPTIONS),
  );

  const data = createMemo<FeatureCollection<Point, AltitudeLabelProperties>>(() => {
    const sectors = isTracon() ? traconSectors() : centerSectors();
    return {
      type: 'FeatureCollection',
      features: altitudeLabelFeatures(labels(), (owner) => sectors.get(owner)?.color ?? '#808080', props.isDark),
    };
  });

  return (
    <Show when={props.view() !== 'all'}>
      {/* Initial data only: SyncData keeps it current (see there). */}
      <Source id={SOURCE_ID} source={{ type: 'geojson', data: untrack(data) }}>
        <Layer
          id={LAYER_ID}
          style={{
            type: 'symbol',
            layout: {
              'text-field': ['get', 'text'],
              'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
              'text-size': isTracon() ? TRACON_TEXT_SIZE : CENTER_TEXT_SIZE,
              'text-line-height': 1.15,
              'text-offset': ['get', 'offset'],
              'text-anchor': 'center',
              'text-justify': 'center',
              // Positions are worked out up front so stacked labels don't collide; always draw them all.
              'text-allow-overlap': true,
              'text-ignore-placement': true,
              'text-rotation-alignment': 'viewport',
              'text-pitch-alignment': 'viewport',
            },
            paint: {
              'text-color': ['get', 'color'],
              'text-halo-color': ['get', 'halo'],
              'text-halo-width': 1.5,
            },
          }}
        />
        <SyncData data={data()} />
      </Source>
      <Show when={props.fitWithBearing !== undefined}>
        <FitToPolygons polygons={visiblePolygons()} bearing={props.fitWithBearing!} />
      </Show>
    </Show>
  );
};

/**
 * Keeps the label source's data current. solid-map-gl's Source isn't used for updates: it only
 * calls setData while the source reports loaded, so a quick second update (checkbox, combination
 * edit, Low ↔ High) can be dropped, and it throws when the data changes during a base map switch,
 * while the source is briefly gone. A switch then restores the source with the data it had when
 * the switch began, so after a new style loads the current data is set again once the map is idle.
 */
const SyncData: Component<{ data: FeatureCollection }> = (props) => {
  const [ctx] = useMapContext();
  let applied: FeatureCollection | undefined;

  const sync = (data: FeatureCollection) => {
    const source = ctx.map.getSource(SOURCE_ID) as GeoJSONSource | undefined;
    if (!source || applied === data) return;
    source.setData(data);
    applied = data;
  };

  createEffect(() => sync(props.data));

  const onStyleLoad = () => (applied = undefined);
  const onIdle = () => sync(props.data);
  ctx.map.on('style.load', onStyleLoad);
  ctx.map.on('idle', onIdle);
  onCleanup(() => {
    ctx.map.off('style.load', onStyleLoad);
    ctx.map.off('idle', onIdle);
  });
  return null;
};
