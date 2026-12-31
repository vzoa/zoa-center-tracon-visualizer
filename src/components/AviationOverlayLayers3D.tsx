import { Component, createMemo, For, onCleanup, Show, untrack } from 'solid-js';
import { Layer, Source, useMapContext } from 'solid-map-gl';
import { SourceData } from '~/components/SourceData';
import { ZOrderAnchor } from '~/components/ZOrderAnchor';
import { OverlayAltitudes } from '~/lib/altitudeProfile';
import {
  elevatedArrows,
  ElevatedFix,
  elevatedLabels,
  elevatedLines,
  elevatedMarkers,
  fixPosts,
  uniqueElevatedFixes,
} from '~/lib/elevatedFeatures';
import { FixFeature, lineSegmentsToFeatures } from '~/lib/mapGeometry';
import { CASING_WIDTH, DASH_PATTERN, KIND_LINE_COLOR, LINE_WIDTH, Overlay } from '~/lib/overlay';

interface AviationOverlayLayers3DProps {
  overlays: Overlay[];
  altitudes: Map<Overlay, OverlayAltitudes>;
  standaloneFixFeatures: FixFeature[];
}

const ANCHOR_LAYER_ID = 'aviation-3d-zorder-anchor';
const ROUTE_ANCHOR_LAYER_ID = 'route-3d-zorder-anchor';
const SHADOW_ANCHOR_LAYER_ID = 'shadow-3d-zorder-anchor';

/** For the shadows and posts: visible on light and dark maps. */
const GROUND_REFERENCE_COLOR = '#888888';

/**
 * Mount this below the sectors. The 3D lines and fix markers insert below these anchors: sectors are
 * see-through only for what is drawn before them, and hide a line inside them that is drawn later.
 */
export const AviationZOrderAnchors3D: Component = () => (
  <>
    <ZOrderAnchor id={SHADOW_ANCHOR_LAYER_ID} />
    <ZOrderAnchor id={ROUTE_ANCHOR_LAYER_ID} />
    <ZOrderAnchor id={ANCHOR_LAYER_ID} />
  </>
);

/** `line-z-offset` can only read feature properties when the reference is `sea`. */
const elevatedLayout = (height: unknown[]) => ({ 'line-elevation-reference': 'sea', 'line-z-offset': height });
const LINE_LAYOUT = elevatedLayout(['at-interpolated', ['line-progress'], ['get', 'elevation']]);
const ARROW_LAYOUT = elevatedLayout(['get', 'height']);
const FLAT = { 'line-cap': 'round', 'line-join': 'round' };
/** Stands on its edge. Mapbox has no round caps and joins for these. */
const UPRIGHT = { 'line-cross-slope': 1 };

/**
 * Mapbox lines are flat ribbons, so they nearly disappear when seen from the side. An upright one at the
 * same place makes them look like a tube. It has no casing: that would be in the same plane as its color.
 */
const tubeStrokes = (color: string) => [
  { name: 'casing-3d', layout: FLAT, paint: { 'line-color': '#ffffff', 'line-width': CASING_WIDTH } },
  { name: '3d', layout: FLAT, paint: { 'line-color': color, 'line-width': LINE_WIDTH } },
  // Mapbox draws upright lines pale without a blur of at least 0.01. This much isn't visible.
  { name: 'upright-3d', layout: UPRIGHT, paint: { 'line-color': color, 'line-width': LINE_WIDTH, 'line-blur': 0.02 } },
];

/** The 3D version of `AviationOverlayLayers`: the same overlays at their altitudes. Needs `AviationZOrderAnchors3D`. */
export const AviationOverlayLayers3D: Component<AviationOverlayLayers3DProps> = (props) => {
  const fixes = createMemo<ElevatedFix[]>(() => {
    // Procedures first: their labels include the published altitudes.
    const overlays = [...props.overlays].sort((a, b) => Number(a.kind === 'route') - Number(b.kind === 'route'));
    return uniqueElevatedFixes([
      ...overlays.flatMap((overlay) => {
        const altitudes = props.altitudes.get(overlay);
        return altitudes ? overlay.fixFeatures.map((feature, i) => ({ feature, feet: altitudes.fixes[i] })) : [];
      }),
      ...props.standaloneFixFeatures.map((feature) => ({ feature, feet: 0 })),
    ]);
  });

  return (
    <>
      <FlatMapProjection />
      <Shadows3D overlays={props.overlays} />
      <For each={props.overlays}>
        {(overlay) => (
          <Show when={props.altitudes.get(overlay)}>
            {(altitudes) => <OverlayLines3D overlay={overlay} altitudes={altitudes()} />}
          </Show>
        )}
      </For>
      <Show when={fixes().length > 0}>
        <FixMarkers3D fixes={fixes()} />
      </Show>
    </>
  );
};

/**
 * Mapbox doesn't draw raised lines on the globe, which the World and Satellite styles show below zoom 6.
 * Without a projection of its own, the map goes back to that of the style.
 */
const FlatMapProjection: Component = () => {
  const [ctx] = useMapContext();
  ctx.map.setProjection('mercator');
  onCleanup(() => ctx.map.setProjection(null));
  return null;
};

/** The lines on the ground, to show how high the raised ones are. */
const Shadows3D: Component<{ overlays: Overlay[] }> = (props) => {
  const shadows = createMemo(() => ({
    type: 'FeatureCollection' as const,
    features: lineSegmentsToFeatures(props.overlays.flatMap((o) => o.lineSegments)),
  }));
  return (
    <Source id="shadow-3d-source" source={{ type: 'geojson', data: untrack(shadows) }}>
      <Layer
        id="shadow-3d"
        beforeId={SHADOW_ANCHOR_LAYER_ID}
        style={{
          type: 'line',
          layout: FLAT,
          paint: { 'line-color': GROUND_REFERENCE_COLOR, 'line-width': LINE_WIDTH - 1 },
        }}
      />
      <SourceData data={shadows()} />
    </Source>
  );
};

const OverlayLines3D: Component<{ overlay: Overlay; altitudes: OverlayAltitudes }> = (props) => {
  // An overlay never changes, only its altitudes do.
  const overlay = untrack(() => props.overlay);
  const { id, kind } = overlay;
  const beforeId = kind === 'route' ? ROUTE_ANCHOR_LAYER_ID : ANCHOR_LAYER_ID;
  const lines = createMemo(() => elevatedLines(overlay, props.altitudes));
  const arrows = createMemo(() => elevatedArrows(overlay, props.altitudes));
  const strokes = tubeStrokes(overlay.color ?? KIND_LINE_COLOR[kind]);
  const dashes = [false, true].filter((dashed) => overlay.lineSegments.some((s) => s.dashed === dashed));

  return (
    <>
      <Show when={overlay.lineSegments.length > 0}>
        <Source
          id={`${kind}-line-3d-source-${id}`}
          source={{ type: 'geojson', data: untrack(lines), lineMetrics: true }}
        >
          <For each={strokes}>
            {({ name, layout, paint }) => (
              <For each={dashes}>
                {(dashed) => (
                  <Layer
                    id={`${kind}-line-${name}${dashed ? '-dash' : ''}-${id}`}
                    beforeId={beforeId}
                    style={{
                      type: 'line',
                      filter: ['==', ['get', 'dashed'], dashed],
                      layout: { ...LINE_LAYOUT, ...layout },
                      paint: dashed ? { ...paint, 'line-dasharray': DASH_PATTERN } : paint,
                    }}
                  />
                )}
              </For>
            )}
          </For>
          <SourceData data={lines()} />
        </Source>
      </Show>
      <Show when={overlay.arrowFeatures.length > 0}>
        <Source id={`${kind}-arrow-3d-source-${id}`} source={{ type: 'geojson', data: untrack(arrows) }}>
          <For each={strokes}>
            {({ name, layout, paint }) => (
              <Layer
                id={`${kind}-arrow-${name}-${id}`}
                beforeId={beforeId}
                style={{ type: 'line', layout: { ...ARROW_LAYOUT, ...layout }, paint }}
              />
            )}
          </For>
          <SourceData data={arrows()} />
        </Source>
      </Show>
    </>
  );
};

const FixMarkers3D: Component<{ fixes: ElevatedFix[] }> = (props) => {
  const markers = createMemo(() => elevatedMarkers(props.fixes));
  const labels = createMemo(() => elevatedLabels(props.fixes));
  const posts = createMemo(() => fixPosts(props.fixes));

  return (
    <>
      {/* Without a tolerance of 0, Mapbox drops lines this short. */}
      <Source
        id="fix-posts-3d-source"
        source={{ type: 'geojson', data: untrack(posts), lineMetrics: true, tolerance: 0 }}
      >
        <Layer
          id="fix-posts-3d"
          beforeId={SHADOW_ANCHOR_LAYER_ID}
          style={{
            type: 'line',
            layout: LINE_LAYOUT,
            paint: { 'line-color': GROUND_REFERENCE_COLOR, 'line-width': 1.5 },
          }}
        />
        <SourceData data={posts()} />
      </Source>
      <Source id="fix-markers-3d-source" source={{ type: 'geojson', data: untrack(markers) }}>
        <Layer
          id="fix-markers-3d"
          beforeId={ANCHOR_LAYER_ID}
          style={{
            type: 'fill-extrusion',
            paint: {
              'fill-extrusion-color': '#000000',
              'fill-extrusion-base': ['get', 'base'],
              'fill-extrusion-height': ['get', 'top'],
              'fill-extrusion-opacity': 0.9,
            },
          }}
        />
        <SourceData data={markers()} />
      </Source>
      <Source id="fix-labels-3d-source" source={{ type: 'geojson', data: untrack(labels) }}>
        <Layer
          id="fix-3d-text-layer"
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
            paint: { 'text-color': '#000000', 'symbol-z-offset': ['get', 'height'] },
          }}
        />
        <SourceData data={labels()} />
      </Source>
    </>
  );
};
