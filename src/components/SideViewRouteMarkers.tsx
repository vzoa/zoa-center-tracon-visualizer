import { Component, Show } from 'solid-js';
import { MapMarker } from '~/components/MapMarker';
import { pointOnPath } from '~/lib/routePath';
import { Coord } from '~/lib/routeTypes';
import { RouteSideView } from '~/lib/useSideView';

interface SideViewRouteMarkersProps {
  route: RouteSideView;
  /** Where the mouse is in the side view, in NM from the start of the route. */
  hoverNm: number | null;
  onDrag: (to: Coord) => void;
}

/** Where the side view is on its route. */
export const SideViewRouteMarkers: Component<SideViewRouteMarkersProps> = (props) => {
  const path = () => props.route.path;
  const hovered = () => {
    const nm = props.hoverNm;
    return nm !== null && nm >= 0 && nm <= path().length ? pointOnPath(path(), nm) : null;
  };

  return (
    <>
      <Show when={pointOnPath(path(), props.route.at)}>
        {(position) => (
          <MapMarker position={position()} onDrag={props.onDrag}>
            <svg width="32" height="32" viewBox="-16 -16 32 32" class="cursor-grab active:cursor-grabbing">
              <title>Drag along the route to move the side view</title>
              <circle r="11" fill="#111827" stroke="#ffffff" stroke-width="2" />
              <circle r="6" fill={props.route.entry.color} stroke="#ffffff" stroke-width="2" />
            </svg>
          </MapMarker>
        )}
      </Show>
      <Show when={hovered()}>
        {(position) => (
          <MapMarker position={position()}>
            <div class="w-3 h-3 rounded-full border-2 border-white bg-blue-600 pointer-events-none" />
          </MapMarker>
        )}
      </Show>
    </>
  );
};
