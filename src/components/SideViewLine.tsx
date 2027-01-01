import { Component, createMemo, JSX, Show, untrack } from 'solid-js';
import { Layer, Source } from 'solid-map-gl';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import { MapMarker } from '~/components/MapMarker';
import { SourceData } from '~/components/SourceData';
import { Cut, normalizeHeading, pointOnCut, rhumbBearing } from '~/lib/sideView';

interface SideViewLineProps {
  cut: Cut;
  widthNm: number;
  /** Where the mouse is in the side view, in NM from the point. */
  hoverNm: number | null;
  onChange: (cut: Cut) => void;
}

const LINE_COLOR = '#111827';
const CASING_COLOR = '#ffffff';
const LINE = { 'line-cap': 'round' };

const EndLabel: Component<{ children: JSX.Element; title: string }> = (props) => (
  <div
    title={props.title}
    class="flex items-center justify-center w-6 h-6 rounded-full border-2 border-white bg-gray-900 text-white text-xs font-bold select-none cursor-grab active:cursor-grabbing shadow"
  >
    {props.children}
  </div>
);

/** Where the side view cuts through the map: the line with its ends, the point and the looking direction. */
export const SideViewLine: Component<SideViewLineProps> = (props) => {
  const left = createMemo(() => pointOnCut(props.cut, -props.widthNm / 2));
  const right = createMemo(() => pointOnCut(props.cut, props.widthNm / 2));
  const data = createMemo<FeatureCollection>(() => {
    const line: Feature<LineString> = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [left(), right()].map(({ lat, lon }) => [lon, lat]) },
    };
    return { type: 'FeatureCollection', features: [line] };
  });

  return (
    <>
      {/* Initial data only: SourceData keeps it current (see there). */}
      <Source id="side-view-source" source={{ type: 'geojson', data: untrack(data) }}>
        <Layer
          id="side-view-casing"
          style={{ type: 'line', layout: LINE, paint: { 'line-color': CASING_COLOR, 'line-width': 6 } }}
        />
        <Layer
          id="side-view-line"
          style={{ type: 'line', layout: LINE, paint: { 'line-color': LINE_COLOR, 'line-width': 3 } }}
        />
        <SourceData data={data()} />
      </Source>

      <MapMarker
        position={props.cut.point}
        heading={props.cut.heading}
        onDrag={(point) => props.onChange({ ...props.cut, point })}
      >
        <svg width="64" height="64" viewBox="-32 -32 64 64" class="cursor-grab active:cursor-grabbing">
          <title>Drag to move. The arrow is the looking direction.</title>
          <path
            d="M0,-30 L8,-17 L3,-17 L3,0 L-3,0 L-3,-17 L-8,-17 Z"
            fill={LINE_COLOR}
            stroke={CASING_COLOR}
            stroke-width="1.5"
          />
          <circle r="7" fill={CASING_COLOR} stroke={LINE_COLOR} stroke-width="3" />
        </svg>
      </MapMarker>
      <MapMarker
        position={left()}
        onDrag={(to) =>
          props.onChange({ ...props.cut, heading: normalizeHeading(rhumbBearing(props.cut.point, to) + 90) })
        }
      >
        <EndLabel title="Left edge of the side view. Drag to rotate.">L</EndLabel>
      </MapMarker>
      <MapMarker
        position={right()}
        onDrag={(to) =>
          props.onChange({ ...props.cut, heading: normalizeHeading(rhumbBearing(props.cut.point, to) - 90) })
        }
      >
        <EndLabel title="Right edge of the side view. Drag to rotate.">R</EndLabel>
      </MapMarker>
      <Show when={props.hoverNm !== null}>
        <MapMarker position={pointOnCut(props.cut, props.hoverNm!)}>
          <div class="w-3 h-3 rounded-full border-2 border-white bg-blue-600 pointer-events-none" />
        </MapMarker>
      </Show>
    </>
  );
};
