import { Component, createMemo, Show } from 'solid-js';
import { Viewport } from 'solid-map-gl';

interface MapResetProps {
  viewport: Viewport;
  /** The view to reset to. Its bearing and pitch follow the north reference and 2D/3D. */
  defaultViewport: Viewport;
  onReset: () => void;
}

const isClose = (a = 0, b = 0): boolean => Math.abs(a - b) < 0.001;

export const sameAngles = (v1: Viewport, v2: Viewport): boolean =>
  isClose(v1.bearing, v2.bearing) && isClose(v1.pitch, v2.pitch);

const viewportsMatch = (v1: Viewport, v2: Viewport): boolean =>
  isClose(v1.center[0], v2.center[0]) &&
  isClose(v1.center[1], v2.center[1]) &&
  isClose(v1.zoom, v2.zoom) &&
  sameAngles(v1, v2);

export const MapReset: Component<MapResetProps> = (props) => {
  const displayed = createMemo(() => !viewportsMatch(props.viewport, props.defaultViewport));

  return (
    <Show when={displayed()}>
      <div
        class="text-gray-700 font-bold text-sm hover:cursor-pointer border border-gray-400 rounded p-1 bg-white/50 hover:bg-gray-300/50 transition"
        onClick={props.onReset}
      >
        Reset map view
      </div>
    </Show>
  );
};
