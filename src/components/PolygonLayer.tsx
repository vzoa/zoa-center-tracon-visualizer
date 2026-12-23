import { Component, ComponentProps, onMount } from 'solid-js';
import { Layer, useMapContext } from 'solid-map-gl';

type PolygonLayerProps = ComponentProps<typeof Layer> & { id: string; visible: boolean };

/**
 * A `Layer` that can mount hidden. solid-map-gl adds every layer shown and applies only later
 * changes of `visible`, so polygons of an unselected config would come back on the 2D ↔ 3D
 * switch: transparent, but still found by the hover popup. (`layout.visibility` in the style
 * doesn't work: solid-map-gl prefixes layout keys with the layer type.)
 */
export const PolygonLayer: Component<PolygonLayerProps> = (props) => {
  const [ctx] = useMapContext();
  // `Layer` adds its layer while rendering, so the layer exists by now.
  onMount(() => {
    if (!props.visible) ctx.map.setLayoutProperty(props.id, 'visibility', 'none');
  });
  return <Layer {...props} />;
};
