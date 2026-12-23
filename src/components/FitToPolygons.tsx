import { Component, createEffect, on, onCleanup } from 'solid-js';
import { useMapContext } from 'solid-map-gl';
import { bboxOf, SectorPolygon } from '~/lib/altitudeView';

const PADDING_PX = 24;

interface FitToPolygonsProps {
  polygons: readonly SectorPolygon[];
  bearing: number;
}

/**
 * Frames the polygons, and frames them again when the map is resized, until the user moves the
 * map. Must be rendered inside <MapGL>.
 */
export const FitToPolygons: Component<FitToPolygonsProps> = (props) => {
  const [ctx] = useMapContext();
  let disposed = false;

  const camera = () => {
    const { lng, lat } = ctx.map.getCenter();
    return [lng, lat, ctx.map.getZoom(), ctx.map.getBearing(), ctx.map.getPitch()];
  };
  /** The camera right after the last fit, or at the start: the shapes may load after the user moved the map. */
  let untouched = camera();
  // A resize keeps the camera, so any difference is the user's. (Mapbox's move events don't tell:
  // wheel zooms come without the input event that caused them, like some resizes.)
  const userMoved = () => camera().some((v, i) => Math.abs(v - untouched[i]) > 1e-6);

  const fit = () => {
    if (disposed || props.polygons.length === 0 || userMoved()) return;
    const [west, south, east, north] = bboxOf(props.polygons.flatMap((p) => p.rings));
    ctx.map.fitBounds(
      [
        [west, south],
        [east, north],
      ],
      { padding: PADDING_PX, bearing: props.bearing, pitch: 0, linear: true, animate: false },
    );
    untouched = camera();
  };

  // Never fit right away. solid-map-gl marks the viewport updates of a camera move as its own with
  // a signal it sets on `move` and clears on `moveend`. That fails inside a Solid effect (signals
  // settle later) and inside a `resize` event (sent within a move, whose own `moveend` is still to
  // come). It then flies to the viewport it was just told about, which can go on without end.
  const refit = () => queueMicrotask(fit);
  createEffect(on(() => [props.polygons, props.bearing], refit));

  // An iframe can start hidden or change size with the page around it.
  ctx.map.on('resize', refit);
  onCleanup(() => {
    disposed = true;
    ctx.map.off('resize', refit);
  });
  return null;
};
