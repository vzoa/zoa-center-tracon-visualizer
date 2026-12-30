import { AppDisplayState, TraconPolyDefinition } from '~/lib/types';
import { Accessor, Component, createMemo, For, Show } from 'solid-js';
import { useMapContext } from 'solid-map-gl';
import { ToggledLayer } from '~/components/ToggledLayer';
import { GeojsonLayer, useLayerManagement } from '~/lib/useLayerManagement';
import { getFillExtrusionPaint, getFillPaint, getLinePaint } from '~/lib/utils';
import {
  AltitudeView,
  bandInViewFilter,
  CenterMap,
  hiddenPolygonFilter,
  isCenterView,
  SectorPolygon,
} from '~/lib/altitudeView';

/** Mounted after both polygon families (see `App.tsx`); polygon layers that mount later insert below it. */
export const POLYGON_ZORDER_ANCHOR = 'polygon-zorder-anchor';

type BaseProps = {
  displayStateStore: AppDisplayState;
  is3D: Accessor<boolean>;
  altitudeView: Accessor<AltitudeView>;
  // Combined sectors of this facility (parents included) mapped to their parent.
  owners: Accessor<ReadonlyMap<string, string>>;
};

const bySector = (polygons: readonly SectorPolygon[]) => {
  const sectors = new Map<string, SectorPolygon[]>();
  for (const p of polygons) sectors.set(p.sector, [...(sectors.get(p.sector) ?? []), p]);
  return sectors;
};

export const GeojsonPolyLayers: Component<
  | (BaseProps & { type: 'center'; centerMap: Accessor<CenterMap | undefined> })
  | (BaseProps & { type: 'tracon'; allPolys: TraconPolyDefinition[] })
> = (props) => {
  const [ctx] = useMapContext();
  const { layers, getLayerId, shouldRender, isVisible } = useLayerManagement(
    props.type,
    props.displayStateStore,
    props.type === 'tracon' ? props.allPolys : undefined,
    props.owners,
  );

  // Polygon layers also mount after startup: a TRACON config picked for the first time, or the
  // 2D ↔ 3D switch. Mapbox would put them on top, over procedures and the altitude labels.
  const beforeId = () => (ctx.map.getLayer(POLYGON_ZORDER_ANCHOR) ? POLYGON_ZORDER_ANCHOR : undefined);

  const centerMap = createMemo(() => {
    const map = props.type === 'center' ? props.centerMap() : undefined;
    return map && { shown: bySector(map.shown), hidden: bySector(map.hidden) };
  });

  // Low/High show only the checked center sectors with a polygon on that map, TRACON only the
  // checked TRACON sectors; every other layer is hidden.
  const shownInView = (layer: GeojsonLayer) => {
    const view = props.altitudeView();
    if (view === 'all') return true;
    if (!layer.isDisplayedColor) return false;
    if (view === 'tracon') return layer.type === 'tracon';
    return layer.type === 'center' && (centerMap()?.shown.has(layer.name) ?? true);
  };

  // A sector is one layer, but Low/High can leave out some of its polygons.
  const filterInView = (layer: GeojsonLayer) => {
    const view = props.altitudeView();
    if (layer.type !== 'center' || !isCenterView(view)) return {};
    const map = centerMap();
    if (!map) return { filter: bandInViewFilter(view) };
    const hidden = map.hidden.get(layer.name);
    return hidden && map.shown.has(layer.name) ? { filter: hiddenPolygonFilter(hidden) } : {};
  };

  return (
    <For each={layers}>
      {(layer) => {
        const layerId = getLayerId(layer);

        return (
          <Show when={shouldRender(layer)}>
            <Show when={!props.is3D()}>
              <ToggledLayer
                id={`${layerId}_line`}
                beforeId={beforeId()}
                style={{
                  source: layerId,
                  type: 'line',
                  ...filterInView(layer),
                  paint: getLinePaint(layer.color, layer.isDisplayedColor),
                }}
                visible={isVisible(layer) && shownInView(layer)}
              />
              <ToggledLayer
                id={`${layerId}_fill`}
                beforeId={beforeId()}
                style={{
                  source: layerId,
                  type: 'fill',
                  ...filterInView(layer),
                  paint: getFillPaint(layer.color, layer.isDisplayedColor),
                }}
                visible={isVisible(layer) && shownInView(layer)}
              />
            </Show>
            <Show when={props.is3D()}>
              <ToggledLayer
                id={`${layerId}_fill-extrusion`}
                beforeId={beforeId()}
                style={{
                  source: layerId,
                  type: 'fill-extrusion',
                  paint: getFillExtrusionPaint(layer.color, layer.isDisplayedColor),
                }}
                visible={isVisible(layer)}
              />
            </Show>
          </Show>
        );
      }}
    </For>
  );
};
