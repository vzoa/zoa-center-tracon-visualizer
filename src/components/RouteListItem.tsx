import { Component, createSignal, onMount, Show } from 'solid-js';
import { ChartArea, ChevronRight, X } from 'lucide-solid';
import { CruiseAltitudeInput } from '~/components/CruiseAltitudeInput';
import { RetryButton } from '~/components/RetryButton';
import { RouteProblems } from '~/components/RouteProblems';
import { isDrawable } from '~/lib/displayedRoutes';
import { routeTotalNm } from '~/lib/routeGeojson';
import { DisplayedRoute, Route } from '~/lib/routeTypes';
import { cn } from '~/lib/utils';

interface RouteListItemProps {
  entry: DisplayedRoute;
  isLoading: boolean;
  onRetry: () => void;
  onRemove: () => void;
  /** Feet. */
  cruise: number;
  onCruiseChange: (feet: number | null) => void;
  isInSideView: boolean;
  onSideViewToggle: () => void;
}

/** The distance on the en-route line. SID and STAR lengths depend on the runway, which isn't known. */
const distanceLabel = (route: Route): string => {
  const nm = `${Math.round(routeTotalNm(route))} NM`;
  // A radar-vectors SID has no exit fix, so the line starts at the airport.
  const excluded = [route.sidExitFix && 'SID', route.starProcedure && 'STAR'].filter(Boolean);
  return excluded.length > 0 ? `${nm} en route, without ${excluded.join('/')}` : nm;
};

export const RouteListItem: Component<RouteListItemProps> = (props) => {
  const route = () => props.entry.route;
  const problemCount = () => route().errors.length;
  const text = () => route().raw || 'Direct';
  // Problems have to be seen right after adding the route, also when the list is long.
  const [isExpanded, setIsExpanded] = createSignal(problemCount() > 0);
  let ref!: HTMLDivElement;
  onMount(() => {
    // Saved routes are built while the menu is closed. The menu would then open scrolled down.
    const isMenuOpen = getComputedStyle(ref).visibility === 'visible';
    if (problemCount() > 0 && isMenuOpen) ref.scrollIntoView({ block: 'nearest' });
  });

  return (
    <div ref={ref} class="bg-slate-700 px-2 py-1 rounded scroll-mb-4">
      <div class="flex items-start">
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded()}
          title={isExpanded() ? undefined : text()}
          class="flex items-start flex-1 min-w-0 text-left cursor-pointer"
        >
          <ChevronRight
            size={16}
            class={cn('mt-0.5 mr-1 shrink-0 text-slate-300 transition-transform', isExpanded() && 'rotate-90')}
          />
          <div class="flex-1 min-w-0">
            <div class="flex items-center space-x-2">
              <span
                class="w-3 h-3 rounded-sm shrink-0 border border-white/60"
                style={{ 'background-color': props.entry.color }}
              />
              <span class="text-white font-mono text-sm">
                {route().departure} → {route().destination}
              </span>
              <Show
                when={!props.isLoading}
                fallback={<span class="text-slate-400 text-xs">Loading…</span>}
              >
                <Show when={problemCount() > 0}>
                  <span class="text-red-300 text-xs">
                    {problemCount()} {problemCount() === 1 ? 'problem' : 'problems'}
                  </span>
                </Show>
              </Show>
            </div>
            <Show when={!isExpanded()}>
              <div class="text-slate-300 font-mono text-xs truncate">{text()}</div>
            </Show>
          </div>
        </button>
        <button
          type="button"
          aria-pressed={props.isInSideView}
          onClick={props.onSideViewToggle}
          disabled={!isDrawable(route())}
          class={cn(
            'shrink-0 ml-2 p-0.5 rounded cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
            props.isInSideView ? 'bg-blue-600 text-white' : 'text-slate-300 hover:text-white',
          )}
          title={props.isInSideView ? 'Close the side view' : 'Side view along this route'}
          aria-label={`Side view of ${route().departure} to ${route().destination} ${text()}`}
        >
          <ChartArea size={16} />
        </button>
        <button
          type="button"
          onClick={props.onRemove}
          class="text-red-400 hover:text-red-300 focus:outline-none cursor-pointer shrink-0 ml-2 mt-0.5"
          title="Remove"
          aria-label={`Remove ${route().departure} to ${route().destination} ${text()}`}
        >
          <X size={16} />
        </button>
      </div>
      {/* Outside the button, so that the text can be selected and copied. */}
      <Show when={isExpanded()}>
        <div class="pl-5 pb-1 space-y-1">
          <div class="text-slate-200 font-mono text-xs wrap-break-word">{text()}</div>
          <Show when={route().segments.length > 0}>
            <div class="text-slate-400 text-xs">{distanceLabel(route())}</div>
          </Show>
          <div class="flex items-center space-x-1.5 text-slate-400 text-xs" title="Empty the field for the default in Settings">
            <span>Cruise altitude</span>
            <CruiseAltitudeInput
              value={props.cruise}
              onChange={props.onCruiseChange}
              label="Cruise altitude in feet"
              class="w-16 bg-slate-800 text-white border-slate-600 font-mono"
            />
            <span>ft</span>
          </div>
          <Show when={problemCount() > 0}>
            <RouteProblems errors={route().errors} />
            <Show when={!props.isLoading}>
              <RetryButton label={`${route().departure} to ${route().destination} ${text()}`} onClick={props.onRetry} />
            </Show>
          </Show>
        </div>
      </Show>
    </div>
  );
};
