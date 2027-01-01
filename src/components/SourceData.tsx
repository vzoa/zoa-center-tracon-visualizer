import { Component, createEffect, createMemo, on, onCleanup } from 'solid-js';
import { useMapContext, useSourceId } from 'solid-map-gl';
import type { GeoJSONSource } from 'mapbox-gl';
import type { FeatureCollection } from 'geojson';

/**
 * Keeps the data of the GeoJSON <Source> around it current. Give that Source only the initial data
 * (`untrack`), because solid-map-gl's own updates get lost: it calls setData only while the source
 * reports loaded, so a quick second update is dropped.
 *
 * Mapbox can lose them too: when data arrives while tiles of earlier data load, the source sometimes
 * stays empty (seen with 3.37.1, mostly after a style switch). So this waits for those tiles, and then
 * sends only the newest data. It checks after a render, because that is when Mapbox requests tiles.
 */
export const SourceData: Component<{ data: FeatureCollection }> = (props) => {
  const [ctx] = useMapContext();
  const sourceId = useSourceId();
  // An object literal in the JSX would be a new one on every read, and so be sent on every render.
  const data = createMemo(() => props.data);
  const update = () => {
    const source = ctx.map.getSource(sourceId) as GeoJSONSource | undefined;
    if (!source || source.serialize().data === data()) return;
    if (ctx.map.isSourceLoaded(sourceId)) source.setData(data());
  };
  ctx.map.on('render', update);
  onCleanup(() => ctx.map.off('render', update));
  createEffect(on(data, () => ctx.map.triggerRepaint()));
  return null;
};
