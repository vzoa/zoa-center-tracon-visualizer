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
import { AppDisplayState } from '~/lib/types';
import {
  AltitudeLabelProperties,
  altitudeLabelFeatures,
  AltitudeView,
  buildAltitudeLabels,
  CenterPolygon,
  isSectorInView,
} from '~/lib/altitudeView';
import { loadCenterPolygons } from '~/lib/centerPolygons';

interface AltitudeViewLabelsProps {
  view: Accessor<AltitudeView>;
  store: AppDisplayState;
  // Combined sectors (parents included) mapped to their parent.
  centerOwners: Accessor<ReadonlyMap<string, string>>;
  /** Dark base map: labels get a black outline instead of a white one. */
  isDark: boolean;
}

const SOURCE_ID = 'altitude-view-label-source';
// Must not end in `-text-layer`: BaseMapColorSync would repaint the text black/white.
const LAYER_ID = 'altitude-view-labels';

const samePolygons = (a: CenterPolygon[], b: CenterPolygon[]) => a.length === b.length && a.every((p, i) => p === b[i]);

/**
 * Low/High view labels: owner, top and bottom of each polygon of the displayed sectors on that
 * map, in the owner's color. Must be rendered inside <MapGL>, after the polygon layers.
 */
export const AltitudeViewLabels: Component<AltitudeViewLabelsProps> = (props) => {
  const [attempt, setAttempt] = createSignal(0);
  const [polygons] = createResource(
    () => attempt() || false,
    () =>
      loadCenterPolygons().catch((err) => {
        console.error('[altitude view] could not load center sector shapes', err);
        throw err;
      }),
  );
  createEffect(
    on(props.view, (view) => {
      if (view !== 'all' && (polygons.state === 'unresolved' || polygons.state === 'errored')) {
        setAttempt((n) => n + 1);
      }
    }),
  );

  const sectors = createMemo(
    () => new Map(props.store.centerDisplayStates.flatMap((a) => a.sectors).map((s) => [s.name, s])),
  );
  const ownerOf = (sector: string) => props.centerOwners().get(sector) ?? sector;

  // A combined sector shows when its parent is checked, like its polygons.
  const visiblePolygons = createMemo(
    () => {
      const view = props.view();
      if (view === 'all' || polygons.state !== 'ready') return [];
      return polygons().filter((p) => sectors().get(ownerOf(p.sector))?.isDisplayed && isSectorInView(view, p.sector));
    },
    [],
    { equals: samePolygons },
  );

  const labels = createMemo(() => buildAltitudeLabels(visiblePolygons(), props.centerOwners()));

  const data = createMemo<FeatureCollection<Point, AltitudeLabelProperties>>(() => ({
    type: 'FeatureCollection',
    features: altitudeLabelFeatures(labels(), (owner) => sectors().get(owner)?.color ?? '#808080', props.isDark),
  }));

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
              'text-size': ['interpolate', ['linear'], ['zoom'], 5, 12, 7, 15, 9, 18],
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
