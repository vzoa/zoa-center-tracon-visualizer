import { Component, createMemo, Index, Show } from 'solid-js';
import { CASING_WIDTH, DASH_PATTERN, LINE_WIDTH } from '~/lib/overlay';
import { PathPoint, RoutePath } from '~/lib/routePath';
import { FONT_SIZE, Label, LABEL_PADDING, labelWidth, LINE_HEIGHT, overlaps, TextMeasurer } from '~/lib/sideViewLabels';

interface SideViewRouteProfileProps {
  path: RoutePath;
  color: string;
  /** Pixels for a distance (NM) and an altitude (hundreds of feet). */
  xOf: (nm: number) => number;
  yOf: (alt: number) => number;
  /** The visible part, in pixels. */
  plot: { left: number; right: number; top: number; bottom: number };
  widthOf: TextMeasurer;
  /** Where the names of the fixes can't be. */
  labels: Label[];
  textColor: string;
  haloColor: string;
}

const DOT_RADIUS = 3.5;
const ARROW = 'M-10,-6 L0,0 L-10,6';

/** The route in its side view: its altitude along the way, its fixes, and arrows where it ends in radar vectors. */
export const SideViewRouteProfile: Component<SideViewRouteProfileProps> = (props) => {
  const positionOf = ({ at, feet }: PathPoint) => ({ x: props.xOf(at), y: props.yOf(feet / 100) });

  const drawn = createMemo(() => {
    const points = props.path.points.map((point) => ({ ...point, ...positionOf(point) }));
    const { left, right } = props.plot;
    const lines = { solid: '', dashed: '' };
    const arrows: { x: number; y: number; angle: number }[] = [];
    let previousKind: keyof typeof lines | null = null;
    points.slice(1).forEach((to, i) => {
      const from = points[i];
      if (to.x < left || from.x > right) {
        previousKind = null;
        return;
      }
      const kind = to.dashed ? 'dashed' : 'solid';
      lines[kind] += `${kind === previousKind ? '' : `M${from.x},${from.y}`}L${to.x},${to.y}`;
      previousKind = kind;
      if (to.isVectorTip) {
        arrows.push({ x: to.x, y: to.y, angle: (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI });
      }
    });
    return { lines, arrows, fixes: points.filter((p) => p.name) };
  });

  /** The names of all fixes, also of those further along, so that a name doesn't come and go while the route moves. */
  const names = createMemo(() => {
    const placed: Label[] = [];
    const { left, right, top, bottom } = props.plot;
    for (const { name, x, y } of drawn().fixes) {
      const offset = DOT_RADIUS + LABEL_PADDING + LINE_HEIGHT / 2;
      const label = [y - offset, y + offset]
        .filter((center) => center - LINE_HEIGHT / 2 >= top && center + LINE_HEIGHT / 2 <= bottom)
        .map((center): Label => ({ lines: [name!], x, y: center }))
        .find((l) => ![...placed, ...props.labels].some((other) => overlaps(l, other, props.widthOf)));
      if (label) placed.push(label);
    }
    return placed.filter((l) => {
      const half = labelWidth(l, props.widthOf) / 2;
      return l.x + half > left && l.x - half < right;
    });
  });

  const visibleFixes = () =>
    drawn().fixes.filter(({ x }) => x > props.plot.left - DOT_RADIUS && x < props.plot.right + DOT_RADIUS);

  return (
    <g stroke-linecap="round" stroke-linejoin="round">
      <g fill="none" stroke={props.haloColor} stroke-width={CASING_WIDTH}>
        <path d={drawn().lines.solid} />
        <path d={drawn().lines.dashed} stroke-opacity="0.6" />
        <Index each={drawn().arrows}>
          {(arrow) => <path d={ARROW} transform={`translate(${arrow().x},${arrow().y}) rotate(${arrow().angle})`} />}
        </Index>
      </g>
      <g fill="none" stroke={props.color} stroke-width={LINE_WIDTH}>
        <path d={drawn().lines.solid} />
        <path
          d={drawn().lines.dashed}
          stroke-linecap="butt"
          stroke-dasharray={DASH_PATTERN.map((n) => n * LINE_WIDTH).join(' ')}
        />
        <Index each={drawn().arrows}>
          {(arrow) => <path d={ARROW} transform={`translate(${arrow().x},${arrow().y}) rotate(${arrow().angle})`} />}
        </Index>
      </g>
      <Index each={visibleFixes()}>
        {(fix) => (
          <circle cx={fix().x} cy={fix().y} r={DOT_RADIUS} fill={props.textColor} stroke={props.haloColor}>
            <title>{fix().name}</title>
          </circle>
        )}
      </Index>
      <Show when={names().length > 0}>
        <g
          text-anchor="middle"
          font-size={`${FONT_SIZE - 1}`}
          fill={props.textColor}
          stroke={props.haloColor}
          stroke-width="3"
          paint-order="stroke"
        >
          <Index each={names()}>
            {(name) => (
              <text x={name().x} y={name().y} dominant-baseline="central">
                {name().lines[0]}
              </text>
            )}
          </Index>
        </g>
      </Show>
    </g>
  );
};
