import { Component, createEffect, createMemo, createSignal, For, Index, JSX, onCleanup, onMount, Show } from 'solid-js';
import { X } from 'lucide-solid';
import { formatMaxAlt, formatMinAlt, labelColors } from '~/lib/altitudeView';
import { axisTicks, blocksAt, isFlat, limitsWithHeight, normalizeHeading, SliceBlock } from '~/lib/sideView';
import { SideView } from '~/lib/useSideView';
import { cn } from '~/lib/utils';

interface SideViewPanelProps {
  view: SideView;
  colorOf: (sector: string) => string;
  /** What is subtracted from a direction in degrees true to show it, and its name. */
  north: { variation: number; label: string };
  /** Same background as the map. */
  isDark: boolean;
  onPointerEnter: () => void;
}

const INITIAL_HEIGHT = 300;
const MIN_HEIGHT = 160;

const MARGIN = { top: 8, right: 16, bottom: 22, left: 44 };
/** Pixels per axis label. */
const ALTITUDE_TICK_SPACING = 32;
const DISTANCE_TICK_SPACING = 90;

const TURN_DEG_PER_PX = 0.3;
const ZOOM_PER_WHEEL_PX = 0.0015;

const FONT_SIZE = 12;
const LINE_HEIGHT = 13;
const LABEL_PADDING = 2;

/** In pixels, for airspace at a single altitude: it is drawn as a line, and the mouse only has to be near it. */
const FLAT_DRAWN_HEIGHT = 1.5;
const FLAT_HOVER_HEIGHT = 8;

const PLOT_CLIP = 'side-view-plot';

/** Measures bold text in the font of an element. The labels are measured again on every frame, so it keeps the results. */
const textMeasurer = (element: HTMLElement) => {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `bold ${FONT_SIZE}px ${getComputedStyle(element).fontFamily}`;
  const widths = new Map<string, number>();
  return (text: string): number => {
    const width = widths.get(text) ?? context.measureText(text).width;
    widths.set(text, width);
    return width;
  };
};

/**
 * As much of the owner, top and bottom as fits: on three lines, on one, or only the owner. The label of
 * airspace at a single altitude is above it, where its height doesn't matter.
 */
const labelLines = (
  { owner, minAlt, maxAlt }: SliceBlock,
  width: number,
  height: number,
  widthOf: (text: string) => number,
): string[] => {
  const [top, bottom] = [formatMaxAlt(maxAlt), formatMinAlt(minAlt)];
  const variants = [[owner, top, bottom], [`${owner} ${top}/${bottom}`], [owner]];
  const available = isFlat({ minAlt, maxAlt }) ? LINE_HEIGHT : height;
  const fits = (lines: string[]) =>
    lines.length * LINE_HEIGHT <= available && Math.max(...lines.map(widthOf)) + 2 * LABEL_PADDING <= width;
  return variants.find(fits) ?? [];
};

/** Centered on `x` and `y`, in pixels. */
interface Label {
  lines: string[];
  x: number;
  y: number;
}

const labelWidth = ({ lines }: Pick<Label, 'lines'>, widthOf: (text: string) => number) =>
  Math.max(0, ...lines.map(widthOf));

const overlaps = (a: Label, b: Label, widthOf: (text: string) => number) =>
  Math.abs(a.x - b.x) * 2 < labelWidth(a, widthOf) + labelWidth(b, widthOf) &&
  Math.abs(a.y - b.y) * 2 < (a.lines.length + b.lines.length) * LINE_HEIGHT;

const formatNm = (nm: number) => `${Math.abs(nm) < 10 ? nm.toFixed(1) : Math.round(nm)} NM`;

/**
 * The side view, docked below the map: distance from the point across, altitude up. It shrinks when the
 * map above it reaches its minimum height (see `App.tsx`).
 */
export const SideViewPanel: Component<SideViewPanelProps> = (props) => {
  let panel!: HTMLDivElement;
  let plotArea!: HTMLDivElement;
  let widthOf: (text: string) => number = () => 0;
  const [height, setHeight] = createSignal(INITIAL_HEIGHT);
  const [size, setSize] = createSignal({ width: 0, height: 0 });
  /** In pixels, because the sectors also move below a mouse that doesn't. */
  const [mouse, setMouse] = createSignal<{ x: number; y: number } | null>(null);

  onMount(() => {
    widthOf = textMeasurer(plotArea);
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(plotArea);
    onCleanup(() => observer.disconnect());
  });

  const plot = createMemo(() => ({
    width: Math.max(1, size().width - MARGIN.left - MARGIN.right),
    height: Math.max(1, size().height - MARGIN.top - MARGIN.bottom),
  }));
  const nmPerPx = () => props.view.widthNm() / plot().width;
  const altPerPx = () => props.view.topAlt() / plot().height;
  const xOf = (nm: number) => MARGIN.left + plot().width / 2 + nm / nmPerPx();
  const yOf = (alt: number) => MARGIN.top + plot().height * (1 - alt / props.view.topAlt());
  const bottomEdge = () => MARGIN.top + plot().height;
  const rightEdge = () => MARGIN.left + plot().width;

  const altitudeTicks = createMemo(() => axisTicks(0, props.view.topAlt(), plot().height / ALTITUDE_TICK_SPACING));
  const distanceTicks = createMemo(() => {
    const half = props.view.widthNm() / 2;
    return half > 0 ? axisTicks(-half, half, plot().width / DISTANCE_TICK_SPACING) : [];
  });

  const colors = () =>
    props.isDark
      ? { background: '#111827', grid: '#374151', text: '#d1d5db' }
      : { background: '#ffffff', grid: '#e5e7eb', text: '#374151' };

  const shapes = createMemo(() => {
    const half = props.view.widthNm() / 2;
    const placed: Label[] = [];
    return (
      props.view
        .blocks()
        .filter((block) => block.to > -half && block.from < half)
        // Flat ones last: they are drawn over the edges of the others, and their labels use the room that is left.
        .sort((a, b) => Number(isFlat(a)) - Number(isFlat(b)))
        .map((block) => {
          const color = props.colorOf(block.owner);
          const [x1, x2] = [xOf(block.from), xOf(block.to)];
          const [bottom, top] = limitsWithHeight(block, FLAT_DRAWN_HEIGHT * altPerPx());
          const [y1, y2] = [yOf(top), yOf(bottom)];
          // The label is in the middle of the part that is visible.
          const [left, right] = [Math.max(x1, MARGIN.left), Math.min(x2, rightEdge())];
          const visibleTop = Math.max(y1, MARGIN.top);
          const lines = labelLines(block, right - left, y2 - visibleTop, widthOf);
          let label: Label = { lines, x: (left + right) / 2, y: (visibleTop + y2) / 2 };
          if (isFlat(block)) {
            const inset = labelWidth(label, widthOf) / 2 + LABEL_PADDING;
            const y = y1 - LINE_HEIGHT / 2 - LABEL_PADDING;
            label = [label.x, left + inset, right - inset]
              .map((x) => ({ lines, x, y }))
              .find((l) => !placed.some((other) => overlaps(l, other, widthOf))) ?? { ...label, lines: [] };
          }
          placed.push(label);
          return {
            x: x1,
            y: y1,
            width: x2 - x1,
            height: y2 - y1,
            color,
            label: { ...label, ...labelColors(color, props.isDark) },
          };
        })
    );
  });

  const hover = createMemo(() => {
    const at = mouse();
    if (!at || !props.view.cut()) return null;
    if (at.x < MARGIN.left || at.x > rightEdge() || at.y < MARGIN.top || at.y > bottomEdge()) return null;
    const nm = (at.x - MARGIN.left - plot().width / 2) * nmPerPx();
    const alt = (1 - (at.y - MARGIN.top) / plot().height) * props.view.topAlt();
    return { ...at, nm, alt, blocks: blocksAt(props.view.blocks(), nm, alt, FLAT_HOVER_HEIGHT * altPerPx()) };
  });
  createEffect(() => props.view.setHoverNm(hover()?.nm ?? null));

  const startResize = (evt: PointerEvent & { currentTarget: HTMLElement }) => {
    const handle = evt.currentTarget;
    const [startY, startHeight] = [evt.clientY, panel.offsetHeight];
    const resize = (e: PointerEvent) => setHeight(Math.max(MIN_HEIGHT, startHeight + startY - e.clientY));
    handle.setPointerCapture(evt.pointerId);
    handle.addEventListener('pointermove', resize);
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', resize), {
      once: true,
    });
  };

  let dragX: number | null = null;
  const handlePointerDown: JSX.EventHandler<SVGSVGElement, PointerEvent> = (evt) => {
    if (evt.button !== 0) return;
    evt.currentTarget.setPointerCapture(evt.pointerId);
    dragX = evt.clientX;
  };
  const handlePointerMove: JSX.EventHandler<SVGSVGElement, PointerEvent> = (evt) => {
    const bounds = evt.currentTarget.getBoundingClientRect();
    setMouse({ x: evt.clientX - bounds.left, y: evt.clientY - bounds.top });
    if (dragX === null) return;
    const dx = evt.clientX - dragX;
    dragX = evt.clientX;
    // The sectors follow the mouse, so the point goes the other way.
    props.view.move(evt.shiftKey ? { turn: -dx * TURN_DEG_PER_PX } : { right: -dx * nmPerPx() });
  };
  const handleWheel = (evt: WheelEvent) => {
    evt.preventDefault();
    props.view.zoomTo(props.view.widthNm() * Math.exp(evt.deltaY * ZOOM_PER_WHEEL_PX));
  };

  const headingText = (trueHeading: number) => {
    const shown = Math.round(normalizeHeading(trueHeading - props.north.variation)) % 360;
    return `${(shown === 0 ? 360 : shown).toString().padStart(3, '0')}°`;
  };

  const message = () => {
    if (!props.view.cut()) return 'Click a point on the map';
    if (!props.view.isLoaded()) return 'Loading sectors';
    if (!props.view.hasSectors()) return 'Check sectors in the sidebar to see them here';
    return shapes().length === 0 ? 'No checked sectors here' : null;
  };

  return (
    <div
      ref={panel}
      class="relative flex flex-col bg-slate-900 text-white border-t border-slate-700"
      style={{ height: `${height()}px`, 'min-height': `${MIN_HEIGHT}px` }}
      onPointerEnter={props.onPointerEnter}
    >
      <div
        class="absolute -top-1 inset-x-0 h-2 z-10 cursor-ns-resize touch-none"
        title="Drag to change the height"
        onPointerDown={startResize}
      />
      <div class="flex items-center gap-4 h-8 shrink-0 px-3 text-sm whitespace-nowrap">
        <h2 class="font-semibold">Side View</h2>
        <Show when={props.view.cut()}>
          {(cut) => (
            <>
              <span title="Looking direction">
                Looking {headingText(cut().heading)} ({props.north.label})
              </span>
              <span>{formatNm(props.view.widthNm())} wide</span>
              <span class="text-xs text-slate-400 truncate">
                W/S forward and back, A/D left and right, Q/E rotate. Drag to move, Shift + drag to rotate, scroll to
                zoom.
              </span>
            </>
          )}
        </Show>
        <button
          class="ml-auto text-slate-400 hover:text-white cursor-pointer"
          title="Close (Esc)"
          onClick={props.view.close}
        >
          <X class="w-4 h-4" />
        </button>
      </div>

      <div ref={plotArea} class="relative grow min-h-0 overflow-hidden" style={{ background: colors().background }}>
        <Show when={props.view.cut()}>
          <svg
            class="absolute inset-0 w-full h-full select-none touch-none cursor-grab active:cursor-grabbing"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onLostPointerCapture={() => (dragX = null)}
            onPointerLeave={() => setMouse(null)}
            onWheel={handleWheel}
          >
            <defs>
              <clipPath id={PLOT_CLIP}>
                <rect x={MARGIN.left} y={MARGIN.top} width={plot().width} height={plot().height} />
              </clipPath>
            </defs>

            <For each={altitudeTicks()}>
              {(alt) => (
                <>
                  <line x1={MARGIN.left} x2={rightEdge()} y1={yOf(alt)} y2={yOf(alt)} stroke={colors().grid} />
                  <text
                    x={MARGIN.left - 6}
                    y={yOf(alt)}
                    text-anchor="end"
                    dominant-baseline="central"
                    font-size="11"
                    class="font-mono"
                    fill={colors().text}
                  >
                    {formatMinAlt(alt)}
                  </text>
                </>
              )}
            </For>
            <For each={distanceTicks()}>
              {(nm) => (
                <>
                  <line x1={xOf(nm)} x2={xOf(nm)} y1={bottomEdge()} y2={bottomEdge() + 4} stroke={colors().text} />
                  <text
                    x={xOf(nm)}
                    y={bottomEdge() + 16}
                    text-anchor="middle"
                    font-size="11"
                    class="font-mono"
                    fill={colors().text}
                  >
                    {/* Steps below 1 NM aren't exact in binary. */}
                    {Number(Math.abs(nm).toFixed(2))}
                  </text>
                </>
              )}
            </For>

            <g clip-path={`url(#${PLOT_CLIP})`}>
              {/* Index keeps the elements while the sectors move. */}
              <Index each={shapes()}>
                {(shape) => (
                  <rect
                    x={shape().x}
                    y={shape().y}
                    width={shape().width}
                    height={shape().height}
                    fill={shape().color}
                    fill-opacity="0.25"
                    stroke={shape().color}
                    stroke-width="1.5"
                  />
                )}
              </Index>
              <line
                x1={xOf(0)}
                x2={xOf(0)}
                y1={MARGIN.top}
                y2={bottomEdge()}
                stroke={colors().text}
                stroke-dasharray="4 4"
              />
              <Index each={shapes()}>
                {(shape) => (
                  <text
                    text-anchor="middle"
                    font-size={`${FONT_SIZE}`}
                    font-weight="bold"
                    fill={shape().label.text}
                    stroke={shape().label.halo}
                    stroke-width="3"
                    stroke-linejoin="round"
                    paint-order="stroke"
                  >
                    <Index each={shape().label.lines}>
                      {(line, i) => (
                        <tspan
                          x={shape().label.x}
                          y={shape().label.y + (i - (shape().label.lines.length - 1) / 2) * LINE_HEIGHT}
                          dominant-baseline="central"
                        >
                          {line()}
                        </tspan>
                      )}
                    </Index>
                  </text>
                )}
              </Index>
              <Show when={hover()}>
                {(at) => (
                  <g stroke={colors().text} stroke-opacity="0.5">
                    <line x1={at().x} x2={at().x} y1={MARGIN.top} y2={bottomEdge()} />
                    <line x1={MARGIN.left} x2={rightEdge()} y1={at().y} y2={at().y} />
                  </g>
                )}
              </Show>
            </g>
            <rect
              x={MARGIN.left}
              y={MARGIN.top}
              width={plot().width}
              height={plot().height}
              fill="none"
              stroke={colors().text}
            />
          </svg>

          {/* The same letters as at the ends of the line on the map. */}
          <For each={['L', 'R']}>
            {(side) => (
              <div
                class="absolute flex items-center justify-center w-6 h-6 rounded-full border-2 border-white bg-gray-900 text-xs font-bold pointer-events-none"
                style={{
                  top: `${MARGIN.top + 6}px`,
                  [side === 'L' ? 'left' : 'right']: `${side === 'L' ? MARGIN.left + 6 : MARGIN.right + 6}px`,
                }}
              >
                {side}
              </div>
            )}
          </For>

          <Show when={hover()}>
            {(at) => (
              <div
                class="absolute z-10 px-2 py-1 rounded border border-gray-800 bg-gray-200/90 text-gray-800 text-sm whitespace-nowrap pointer-events-none"
                style={{
                  // Beside the mouse, on the side with more room.
                  ...(at().x < size().width / 2
                    ? { left: `${at().x + 12}px` }
                    : { right: `${size().width - at().x + 12}px` }),
                  ...(at().y < size().height / 2
                    ? { top: `${at().y + 12}px` }
                    : { bottom: `${size().height - at().y + 12}px` }),
                }}
              >
                <div>
                  {(Math.round(at().alt) * 100).toLocaleString('en-US')} ft, {formatNm(Math.abs(at().nm))}{' '}
                  {at().nm < 0 ? 'left' : 'right'}
                </div>
                <For each={at().blocks}>
                  {(block) => (
                    <div class="flex gap-3">
                      <span class="font-bold" style={{ color: labelColors(props.colorOf(block.owner), false).text }}>
                        {block.owner}
                      </span>
                      <span class="ml-auto font-mono">{formatMinAlt(block.minAlt)}</span>
                      <span class="font-mono">{formatMaxAlt(block.maxAlt)}</span>
                    </div>
                  )}
                </For>
              </div>
            )}
          </Show>
        </Show>
        <Show when={message()}>
          {(text) => (
            <div
              class={cn(
                'absolute inset-0 flex items-center justify-center pointer-events-none',
                props.isDark ? 'text-gray-300' : 'text-gray-600',
              )}
            >
              {text()}
            </div>
          )}
        </Show>
      </div>
    </div>
  );
};
