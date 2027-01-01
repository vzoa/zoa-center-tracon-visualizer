import { Component, createEffect, createResource, JSX, onCleanup, Show } from 'solid-js';
import { useMapContext } from 'solid-map-gl';
import { Coord } from '~/lib/routeTypes';
import { clamp } from '~/lib/utils';

interface MapMarkerProps {
  position: Coord;
  /** Lies on the map, turned to this direction (degrees true). Without it, the marker stays upright. */
  heading?: number;
  /** Makes the marker draggable. It goes back to `position` unless this changes it. */
  onDrag?: (to: Coord) => void;
  children: JSX.Element;
}

/** An HTML element at a place on the map. Must be rendered inside <MapGL>. */
export const MapMarker: Component<MapMarkerProps> = (props) => {
  const [ctx] = useMapContext();
  // Loaded already, by solid-map-gl. A static import would add it to the first bundle.
  const [mapbox] = createResource(() => import('mapbox-gl'));

  const Mounted: Component<{ lib: typeof import('mapbox-gl') }> = ({ lib }) => {
    const element = (<div>{props.children}</div>) as HTMLDivElement;
    const isFlat = props.heading !== undefined;
    const alignment = isFlat ? 'map' : 'viewport';
    const marker = new lib.Marker({
      element,
      draggable: props.onDrag !== undefined,
      rotationAlignment: alignment,
      pitchAlignment: alignment,
    });
    // Mapbox only notices a release over the map. With the capture, the map gets the events of the whole
    // drag, and the click after it goes to the marker.
    if (props.onDrag) element.addEventListener('pointerdown', (evt) => element.setPointerCapture(evt.pointerId));
    marker.on('drag', () => {
      // The mouse can leave the map, the marker can't.
      const { clientWidth, clientHeight } = ctx.map.getContainer();
      const { x, y } = ctx.map.project(marker.getLngLat());
      const { lng, lat } = ctx.map.unproject([clamp(x, 0, clientWidth), clamp(y, 0, clientHeight)]);
      props.onDrag?.({ lat, lon: lng });
      marker.setLngLat([props.position.lon, props.position.lat]);
    });
    marker.setLngLat([props.position.lon, props.position.lat]).addTo(ctx.map);
    createEffect(() => marker.setLngLat([props.position.lon, props.position.lat]));
    createEffect(() => marker.setRotation(props.heading ?? 0));
    onCleanup(() => marker.remove());
    return null;
  };

  return <Show when={mapbox()}>{(lib) => <Mounted lib={lib()} />}</Show>;
};
