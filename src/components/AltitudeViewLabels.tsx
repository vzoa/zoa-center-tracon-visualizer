import { Accessor, Component, createMemo, Show, untrack } from 'solid-js';
import { Layer, Source } from 'solid-map-gl';
import type { FeatureCollection, Point } from 'geojson';
import { AppDisplayState, TraconSectorDisplayState } from '~/lib/types';
import {
  AltitudeLabelProperties,
  altitudeLabelFeatures,
  AltitudeView,
  buildAltitudeLabels,
  CenterMap,
  isCenterView,
  SectorPolygon,
  TRACON_LABEL_OPTIONS,
} from '~/lib/altitudeView';
import { loadTraconPolygons } from '~/lib/sectorPolygons';
import { createShapes, samePolygons } from '~/lib/sectorShapes';
import { FitToPolygons } from '~/components/FitToPolygons';
import { SourceData } from '~/components/SourceData';

interface AltitudeViewLabelsProps {
  view: Accessor<AltitudeView>;
  store: AppDisplayState;
  /** The Low or High map (see `createCenterMap`). */
  centerMap: Accessor<CenterMap | undefined>;
  // Combined TRACON sectors (parents included) mapped to their parent.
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

/**
 * Labels of the labelled views (center Low/High, TRACON): owner, top and bottom of each
 * polygon of the displayed sectors on that map, in the owner's color. Must be rendered inside
 * <MapGL>, after the polygon layers.
 */
export const AltitudeViewLabels: Component<AltitudeViewLabelsProps> = (props) => {
  const isTracon = () => props.view() === 'tracon';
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
      if (isCenterView(view)) return props.centerMap()?.shown ?? [];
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
      : (props.centerMap()?.labels ?? []),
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
      {/* Initial data only: SourceData keeps it current (see there). */}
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
        <SourceData data={data()} />
      </Source>
      <Show when={props.fitWithBearing !== undefined}>
        <FitToPolygons polygons={visiblePolygons()} bearing={props.fitWithBearing!} />
      </Show>
    </Show>
  );
};
