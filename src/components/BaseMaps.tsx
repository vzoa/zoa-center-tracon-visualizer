import { Source } from 'solid-map-gl';
import { Component, For } from 'solid-js';
import { ToggledLayer } from '~/components/ToggledLayer';
import { ZOrderAnchor } from '~/components/ZOrderAnchor';
import { BaseMapState } from '~/lib/types';

const ANCHOR_LAYER_ID = 'base-map-zorder-anchor';

/** Must be rendered before the app's other layers, which are drawn over the base maps. */
export const BaseMaps: Component<{ baseMaps: BaseMapState[] }> = (props) => {
  return (
    <>
      <ZOrderAnchor id={ANCHOR_LAYER_ID} />
      <For each={props.baseMaps}>
        {(map) => (
          <Source
            id={map.baseMap.name}
            source={{
              type: 'vector',
              url: map.baseMap.url,
            }}
          >
            {/* Mapbox loads no tiles for a hidden layer. */}
            <ToggledLayer
              id={map.baseMap.name}
              beforeId={ANCHOR_LAYER_ID}
              style={{
                'source-layer': map.baseMap.sourceLayer,
                type: 'line',
              }}
              visible={map.checked}
            />
          </Source>
        )}
      </For>
    </>
  );
};
