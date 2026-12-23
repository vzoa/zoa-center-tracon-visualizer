import { AppDisplayState, TraconPolyDefinition } from '~/lib/types';
import { Accessor, Component, For, Show } from 'solid-js';
import { useMapContext } from 'solid-map-gl';
import { PolygonLayer } from '~/components/PolygonLayer';
import { GeojsonLayer, useLayerManagement } from '~/lib/useLayerManagement';
import { getFillExtrusionPaint, getFillPaint, getLinePaint } from '~/lib/utils';
import { AltitudeView, isSectorInView } from '~/lib/altitudeView';

/** Mounted after both polygon families (see `App.tsx`); polygon layers that mount later insert below it. */
export const POLYGON_ZORDER_ANCHOR = 'polygon-zorder-anchor';

type BaseProps = {
  displayStateStore: AppDisplayState;
  is3D: Accessor<boolean>;
  altitudeView: Accessor<AltitudeView>;
  // Combined sectors of this facility (parents included) mapped to their parent.
  owners: Accessor<ReadonlyMap<string, string>>;
};

export const GeojsonPolyLayers: Component<
  (BaseProps & { type: 'center' }) | (BaseProps & { type: 'tracon'; allPolys: TraconPolyDefinition[] })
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

  // Low/High show only the checked center sectors on that map, TRACON only the checked TRACON
  // sectors; every other layer is hidden.
  const shownInView = (layer: GeojsonLayer) => {
    const view = props.altitudeView();
    if (view === 'all') return true;
    if (!layer.isDisplayedColor) return false;
    return view === 'tracon' ? layer.type === 'tracon' : layer.type === 'center' && isSectorInView(view, layer.name);
  };

  return (
    <For each={layers}>
      {(layer) => {
        const layerId = getLayerId(layer);

        return (
          <Show when={shouldRender(layer)}>
            <Show when={!props.is3D()}>
              <PolygonLayer
                id={`${layerId}_line`}
                beforeId={beforeId()}
                style={{
                  source: layerId,
                  type: 'line',
                  paint: getLinePaint(layer.color, layer.isDisplayedColor),
                }}
                visible={isVisible(layer) && shownInView(layer)}
              />
              <PolygonLayer
                id={`${layerId}_fill`}
                beforeId={beforeId()}
                style={{
                  source: layerId,
                  type: 'fill',
                  paint: getFillPaint(layer.color, layer.isDisplayedColor),
                }}
                visible={isVisible(layer) && shownInView(layer)}
              />
            </Show>
            <Show when={props.is3D()}>
              <PolygonLayer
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
