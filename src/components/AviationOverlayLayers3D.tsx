import { Component, createMemo, For, onCleanup, Show, untrack } from 'solid-js';
import { Layer, Source, useMapContext } from 'solid-map-gl';
import { SourceData } from '~/components/SourceData';
import { ZOrderAnchor } from '~/components/ZOrderAnchor';
import { OverlayAltitudes } from '~/lib/altitudeProfile';
import { SectorPolygon } from '~/lib/altitudeView';
import {
  elevatedArrows,
  ElevatedFix,
  elevatedLines,
  elevatedPoints,
  fixPosts,
  uniqueElevatedFixes,
} from '~/lib/elevatedFeatures';
import { FixFeature, lineSegmentsToFeatures } from '~/lib/mapGeometry';
import { CASING_WIDTH, DASH_PATTERN, KIND_LINE_COLOR, LINE_WIDTH, Overlay } from '~/lib/overlay';
import { SectorVolume, sectorVolumes } from '~/lib/sectorVolumes';

interface AviationOverlayLayers3DProps {
  overlays: Overlay[];
  altitudes: Map<Overlay, OverlayAltitudes>;
  standaloneFixFeatures: FixFeature[];
  /** The sectors on the map. */
  sectors: SectorPolygon[];
}

/**
 * The raised lines are drawn twice. Sectors color everything that is drawn before them, also a line
 * above them. After them, Mapbox draws only the parts of a line with no sector in front. So a line has
 * the color of the sectors that it is in or behind, and its own color everywhere else.
 *
 * Mapbox moves raised lines a few pixels toward the camera, which is up to 2,500 ft at the default zoom.
 * So just below the top of a sector they would come out in front. The second time, the parts inside the
 * sectors are therefore left out (`OUTSIDE`).
 */
interface DrawPass {
  /** For the layer ids. */
  suffix: string;
  /** The ids of the anchors that the layers insert below, from bottom to top. */
  ground: string;
  route: string;
  procedure: string;
}
const BELOW_SECTORS: DrawPass = {
  suffix: '',
  ground: 'shadow-3d-zorder-anchor',
  route: 'route-3d-zorder-anchor',
  procedure: 'aviation-3d-zorder-anchor',
};
const ABOVE_SECTORS: DrawPass = {
  suffix: '-front',
  ground: 'post-3d-front-zorder-anchor',
  route: 'route-3d-front-zorder-anchor',
  procedure: 'aviation-3d-front-zorder-anchor',
};
const DRAW_PASSES = [BELOW_SECTORS, ABOVE_SECTORS];
const OUTSIDE = ['!', ['get', 'inside']];

/** For the shadows and posts: visible on light and dark maps. */
const GROUND_REFERENCE_COLOR = '#888888';

const DrawPassAnchors: Component<{ pass: DrawPass }> = (props) => (
  <>
    <ZOrderAnchor id={props.pass.ground} />
    <ZOrderAnchor id={props.pass.route} />
    <ZOrderAnchor id={props.pass.procedure} />
  </>
);

/** Mount this below the sectors, and `AviationOverlayLayers3D` above them. */
export const AviationZOrderAnchors3D: Component = () => <DrawPassAnchors pass={BELOW_SECTORS} />;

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

  const sectors = createMemo(() => sectorVolumes(props.sectors));

  return (
    <>
      <FlatMapProjection />
      <DrawPassAnchors pass={ABOVE_SECTORS} />
      <Shadows3D overlays={props.overlays} />
      <For each={props.overlays}>
        {(overlay) => (
          <Show when={props.altitudes.get(overlay)}>
            {(altitudes) => <OverlayLines3D overlay={overlay} altitudes={altitudes()} sectors={sectors()} />}
          </Show>
        )}
      </For>
      <Show when={fixes().length > 0}>
        <Fixes3D fixes={fixes()} />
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
        beforeId={BELOW_SECTORS.ground}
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

const OverlayLines3D: Component<{ overlay: Overlay; altitudes: OverlayAltitudes; sectors: SectorVolume[] }> = (
  props,
) => {
  // An overlay never changes, only its altitudes do.
  const overlay = untrack(() => props.overlay);
  const { id, kind } = overlay;
  const beforeId = (pass: DrawPass) => (kind === 'route' ? pass.route : pass.procedure);
  const lines = createMemo(() => elevatedLines(overlay, props.altitudes, props.sectors));
  const arrows = createMemo(() => elevatedArrows(overlay, props.altitudes, props.sectors));
  const strokes = tubeStrokes(overlay.color ?? KIND_LINE_COLOR[kind]);
  const dashes = [false, true].filter((dashed) => overlay.lineSegments.some((s) => s.dashed === dashed));

  // Without a tolerance of 0, Mapbox drops short lines when zoomed out: the pieces of curved legs, and the posts.
  return (
    <>
      <Show when={overlay.lineSegments.length > 0}>
        <Source
          id={`${kind}-line-3d-source-${id}`}
          source={{ type: 'geojson', data: untrack(lines), lineMetrics: true, tolerance: 0 }}
        >
          <For each={DRAW_PASSES}>
            {(pass) => (
              <For each={strokes}>
                {({ name, layout, paint }) => (
                  <For each={dashes}>
                    {(dashed) => (
                      <Layer
                        id={`${kind}-line-${name}${dashed ? '-dash' : ''}${pass.suffix}-${id}`}
                        beforeId={beforeId(pass)}
                        style={{
                          type: 'line',
                          filter: ['all', ['==', ['get', 'dashed'], dashed], pass === ABOVE_SECTORS ? OUTSIDE : true],
                          layout: { ...LINE_LAYOUT, ...layout },
                          paint: dashed ? { ...paint, 'line-dasharray': DASH_PATTERN } : paint,
                        }}
                      />
                    )}
                  </For>
                )}
              </For>
            )}
          </For>
          <SourceData data={lines()} />
        </Source>
      </Show>
      <Show when={overlay.arrowFeatures.length > 0}>
        <Source id={`${kind}-arrow-3d-source-${id}`} source={{ type: 'geojson', data: untrack(arrows) }}>
          <For each={DRAW_PASSES}>
            {(pass) => (
              <For each={strokes}>
                {({ name, layout, paint }) => (
                  <Layer
                    id={`${kind}-arrow-${name}${pass.suffix}-${id}`}
                    beforeId={beforeId(pass)}
                    style={{
                      type: 'line',
                      filter: pass === ABOVE_SECTORS ? OUTSIDE : true,
                      layout: { ...ARROW_LAYOUT, ...layout },
                      paint,
                    }}
                  />
                )}
              </For>
            )}
          </For>
          <SourceData data={arrows()} />
        </Source>
      </Show>
    </>
  );
};

const DOT_IMAGE_ID = 'fix-dot-3d';
const DOT_RADIUS = 4;

/**
 * A dot like the circles in 2D. Circle layers can't be raised, but icons can. As a distance field (`sdf`),
 * so that its color can change: 0.75 at the edge, and 1/8 less for each pixel further out.
 */
const dotImage = () => {
  const size = 4 * DOT_RADIUS;
  const data = new Uint8Array(4 * size * size).fill(255);
  for (let i = 0; i < size * size; i++) {
    const fromCenter = Math.hypot((i % size) + 0.5 - size / 2, Math.floor(i / size) + 0.5 - size / 2);
    data[4 * i + 3] = 255 * Math.min(1, Math.max(0, 0.75 + (DOT_RADIUS - fromCenter) / 8));
  }
  return { width: size, height: size, data };
};

const Fixes3D: Component<{ fixes: ElevatedFix[] }> = (props) => {
  const [ctx] = useMapContext();
  // A new map style doesn't have it.
  if (!ctx.map.hasImage(DOT_IMAGE_ID)) ctx.map.addImage(DOT_IMAGE_ID, dotImage(), { sdf: true });
  const points = createMemo(() => elevatedPoints(props.fixes));
  const posts = createMemo(() => fixPosts(props.fixes));

  return (
    <>
      <Source
        id="fix-posts-3d-source"
        source={{ type: 'geojson', data: untrack(posts), lineMetrics: true, tolerance: 0 }}
      >
        <For each={DRAW_PASSES}>
          {(pass) => (
            <Layer
              id={`fix-posts-3d${pass.suffix}`}
              beforeId={pass.ground}
              style={{
                type: 'line',
                layout: LINE_LAYOUT,
                paint: { 'line-color': GROUND_REFERENCE_COLOR, 'line-width': 1.5 },
              }}
            />
          )}
        </For>
        <SourceData data={posts()} />
      </Source>
      <Source id="fix-points-3d-source" source={{ type: 'geojson', data: untrack(points) }}>
        <Layer
          id="fix-3d-text-layer"
          style={{
            type: 'symbol',
            layout: {
              'icon-image': DOT_IMAGE_ID,
              'icon-allow-overlap': true,
              'text-field': ['get', 'text'],
              'text-rotation-alignment': 'auto',
              'text-allow-overlap': true,
              'text-anchor': 'top',
              'text-size': 12,
              'text-offset': [0, 0.5],
            },
            paint: {
              'icon-color': '#000000',
              'icon-halo-color': '#ffffff',
              'icon-halo-width': 1,
              'text-color': '#000000',
              'symbol-z-offset': ['get', 'height'],
            },
          }}
        />
        <SourceData data={points()} />
      </Source>
    </>
  );
};
