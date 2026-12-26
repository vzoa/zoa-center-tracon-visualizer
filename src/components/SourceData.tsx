import { Component, createEffect } from 'solid-js';
import { useMapContext, useSourceId } from 'solid-map-gl';
import type { GeoJSONSource } from 'mapbox-gl';
import type { FeatureCollection } from 'geojson';

/**
 * Keeps the data of the GeoJSON <Source> around it current. Give that Source only the initial data
 * (`untrack`), because solid-map-gl's own updates get lost: it calls setData only while the source
 * reports loaded, so a quick second update is dropped.
 */
export const SourceData: Component<{ data: FeatureCollection }> = (props) => {
  const [ctx] = useMapContext();
  const sourceId = useSourceId();
  createEffect(() => (ctx.map.getSource(sourceId) as GeoJSONSource | undefined)?.setData(props.data));
  return null;
};
