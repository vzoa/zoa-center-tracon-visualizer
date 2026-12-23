import { Component } from 'solid-js';
import { Layer, Source } from 'solid-map-gl';

const EMPTY_FC = { type: 'FeatureCollection' as const, features: [] };

/**
 * An invisible layer marking a place in the layer stack. Mapbox adds a layer on top unless it
 * gets a `beforeId`, so layers that mount later pass the anchor's id to stay below whatever
 * was added after it. Its source is empty, so it draws nothing. (No `visibility: 'none'`:
 * solid-map-gl prefixes layout keys with the layer type, and Mapbox rejects `symbol-visibility`.)
 */
export const ZOrderAnchor: Component<{ id: string }> = (props) => (
  <Source id={`${props.id}-source`} source={{ type: 'geojson', data: EMPTY_FC }}>
    <Layer id={props.id} style={{ type: 'symbol' }} />
  </Source>
);
