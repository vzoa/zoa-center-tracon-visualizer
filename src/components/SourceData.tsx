import { Component, createEffect, onCleanup } from 'solid-js';
import { useMapContext, useSourceId } from 'solid-map-gl';
import type { GeoJSONSource } from 'mapbox-gl';
import type { FeatureCollection } from 'geojson';

/**
 * Keeps the data of the GeoJSON <Source> around it current. Give that Source only the initial data
 * (`untrack`), because solid-map-gl's own updates get lost: it calls setData only while the source
 * reports loaded, so a quick second update is dropped, and it keeps using the source object from
 * when it mounted, which a map style switch replaces. A switch also restores the source with the
 * data it had when the switch began, so after a new style loads the current data is set again once
 * the map is idle.
 */
export const SourceData: Component<{ data: FeatureCollection }> = (props) => {
  const [ctx] = useMapContext();
  const sourceId = useSourceId();
  let applied: FeatureCollection | undefined;

  const sync = (data: FeatureCollection) => {
    const source = ctx.map.getSource(sourceId) as GeoJSONSource | undefined;
    if (!source || applied === data) return;
    source.setData(data);
    applied = data;
  };

  createEffect(() => sync(props.data));

  const onStyleLoad = () => (applied = undefined);
  const onIdle = () => sync(props.data);
  ctx.map.on('style.load', onStyleLoad);
  ctx.map.on('idle', onIdle);
  onCleanup(() => {
    ctx.map.off('style.load', onStyleLoad);
    ctx.map.off('idle', onIdle);
  });
  return null;
};
