import { Component, createMemo, For, Show, untrack } from 'solid-js';
import { Layer, Source } from 'solid-map-gl';
import type { FeatureCollection } from 'geojson';
import { fixFeatureKey, FixFeature, lineSegmentsToFeatures } from '~/lib/mapGeometry';
import { aggregateOverlayFixFeatures, Overlay, OverlayKind } from '~/lib/overlay';
import { SourceData } from '~/components/SourceData';
import { ZOrderAnchor } from '~/components/ZOrderAnchor';

interface AviationOverlayLayersProps {
  overlays: Overlay[];
  standaloneFixFeatures?: FixFeature[];
}

const KIND_LINE_COLOR: Record<OverlayKind, string> = {
  sid: '#10b981',
  star: '#f59e0b',
  app: '#a855f7',
  route: '#3b82f6',
};

const LINE_WIDTH = 3;
const CASING_WIDTH = LINE_WIDTH + 2;
const DASH_PATTERN: [number, number] = [4, 3];
const ANCHOR_LAYER_ID = 'aviation-zorder-anchor';
const ROUTE_ANCHOR_LAYER_ID = 'route-zorder-anchor';

export const AviationOverlayLayers: Component<AviationOverlayLayersProps> = (props) => {
  // Two fix sources (procedure vs route) instead of one: with a single source, the
  // first labels stayed invisible until the data was set again. (Mapbox symbol layers
  // added right after addSource sometimes need that. SourceData does it on mount.)
  const procedureFixFeatures = createMemo(() =>
    aggregateOverlayFixFeatures(props.overlays.filter((o) => o.kind !== 'route')),
  );
  // Without the fixes that a procedure labels: a route can pass a fix of another route's SID or STAR.
  const routeFixFeatures = createMemo(() => {
    const labelled = new Set(procedureFixFeatures().map(fixFeatureKey));
    return aggregateOverlayFixFeatures(props.overlays.filter((o) => o.kind === 'route')).filter(
      (f) => !labelled.has(fixFeatureKey(f)),
    );
  });

  return (
    <>
      {/* Route lines insert below this, so that a route added later stays under the procedures. */}
      <ZOrderAnchor id={ROUTE_ANCHOR_LAYER_ID} />
      {/* Procedure line/arrow layers insert below this so they sit under the fix
          text/points (which mount conditionally). */}
      <ZOrderAnchor id={ANCHOR_LAYER_ID} />

      <For each={props.overlays}>
        {(overlay) => {
          const lineFeatures = createMemo(() => lineSegmentsToFeatures(overlay.lineSegments));
          const hasSegments = () => overlay.lineSegments.some((s) => s.coords.length >= 2);
          const hasDashes = () => overlay.lineSegments.some((s) => s.dashed && s.coords.length >= 2);
          const hasArrows = () => overlay.arrowFeatures.length > 0;
          const kind = overlay.kind;
          const id = overlay.id;
          const color = overlay.color ?? KIND_LINE_COLOR[kind];
          const beforeId = kind === 'route' ? ROUTE_ANCHOR_LAYER_ID : ANCHOR_LAYER_ID;

          return (
            <>
              <Show when={hasSegments()}>
                <Source
                  id={`${kind}-line-source-${id}`}
                  source={{
                    type: 'geojson',
                    data: { type: 'FeatureCollection', features: lineFeatures() },
                  }}
                >
                  <Layer
                    id={`${kind}-line-casing-${id}`}
                    beforeId={beforeId}
                    style={{
                      type: 'line',
                      filter: ['==', ['get', 'dashed'], false],
                      paint: { 'line-color': '#ffffff', 'line-width': CASING_WIDTH },
                    }}
                  />
                  <Show when={hasDashes()}>
                    <Layer
                      id={`${kind}-line-casing-dash-${id}`}
                      beforeId={beforeId}
                      style={{
                        type: 'line',
                        filter: ['==', ['get', 'dashed'], true],
                        paint: {
                          'line-color': '#ffffff',
                          'line-width': CASING_WIDTH,
                          'line-dasharray': DASH_PATTERN,
                        },
                      }}
                    />
                  </Show>
                  <Layer
                    id={`${kind}-line-${id}`}
                    beforeId={beforeId}
                    style={{
                      type: 'line',
                      filter: ['==', ['get', 'dashed'], false],
                      paint: { 'line-color': color, 'line-width': LINE_WIDTH },
                    }}
                  />
                  <Show when={hasDashes()}>
                    <Layer
                      id={`${kind}-line-dash-${id}`}
                      beforeId={beforeId}
                      style={{
                        type: 'line',
                        filter: ['==', ['get', 'dashed'], true],
                        paint: {
                          'line-color': color,
                          'line-width': LINE_WIDTH,
                          'line-dasharray': DASH_PATTERN,
                        },
                      }}
                    />
                  </Show>
                </Source>
              </Show>

              <Show when={hasArrows()}>
                <Source
                  id={`${kind}-arrow-source-${id}`}
                  source={{
                    type: 'geojson',
                    data: { type: 'FeatureCollection', features: overlay.arrowFeatures },
                  }}
                >
                  <Layer
                    id={`${kind}-arrow-casing-${id}`}
                    beforeId={beforeId}
                    style={{
                      type: 'line',
                      layout: { 'line-cap': 'round', 'line-join': 'round' },
                      paint: { 'line-color': '#ffffff', 'line-width': CASING_WIDTH },
                    }}
                  />
                  <Layer
                    id={`${kind}-arrow-${id}`}
                    beforeId={beforeId}
                    style={{
                      type: 'line',
                      layout: { 'line-cap': 'round', 'line-join': 'round' },
                      paint: { 'line-color': color, 'line-width': LINE_WIDTH },
                    }}
                  />
                </Source>
              </Show>
            </>
          );
        }}
      </For>

      <FixSource idPrefix="procedure" features={procedureFixFeatures()} />
      <FixSource idPrefix="route" features={routeFixFeatures()} />
      <FixSource idPrefix="fixes" features={props.standaloneFixFeatures ?? []} />
    </>
  );
};

const FixSource: Component<{ idPrefix: string; features: FixFeature[] }> = (props) => {
  const data = createMemo<FeatureCollection>(() => ({ type: 'FeatureCollection', features: props.features }));

  return (
    <Show when={props.features.length > 0}>
      {/* Initial data only: SourceData keeps it current (see there). */}
      <Source id={`${props.idPrefix}-fix-source`} source={{ type: 'geojson', data: untrack(data) }}>
        <Layer
          id={`${props.idPrefix}-fix-text-layer`}
          style={{
            type: 'symbol',
            layout: {
              'text-field': ['get', 'text'],
              'text-rotation-alignment': 'auto',
              'text-allow-overlap': true,
              'text-anchor': 'top',
              'text-size': 12,
              'text-offset': [0, 0.5],
            },
            paint: { 'text-color': '#000000' },
          }}
        />
        <Layer
          id={`${props.idPrefix}-fix-points`}
          style={{
            type: 'circle',
            paint: {
              'circle-radius': 4,
              'circle-color': '#000000',
              'circle-stroke-width': 1,
              'circle-stroke-color': '#ffffff',
            },
          }}
        />
        <SourceData data={data()} />
      </Source>
    </Show>
  );
};
