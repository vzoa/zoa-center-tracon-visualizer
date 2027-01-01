import { batch, Component, createSignal, For, Show } from 'solid-js';
import { RemoveAllButton } from '~/components/RemoveAllButton';
import { RouteListItem } from '~/components/RouteListItem';
import { RouteProblems } from '~/components/RouteProblems';
import { isSameRoute } from '~/lib/displayedRoutes';
import { DisplayedRoute, RouteAddResult, RouteError, RouteInput } from '~/lib/routeTypes';
import { cn } from '~/lib/utils';

interface RoutePanelProps {
  routes: DisplayedRoute[];
  onAdd: (input: RouteInput) => Promise<RouteAddResult>;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  isRouteLoading: (id: string) => boolean;
  /** Feet: the route's own cruise altitude, or the default. */
  cruiseOf: (routeId: string) => number;
  /** Null: back to the default. */
  onCruiseChange: (routeId: string, feet: number | null) => void;
  /** The route in the side view. */
  sideViewRouteId: string | null;
  onSideViewToggle: (routeId: string) => void;
}

export const RoutePanel: Component<RoutePanelProps> = (props) => {
  const [departure, setDeparture] = createSignal('');
  const [destination, setDestination] = createSignal('');
  const [raw, setRaw] = createSignal('');
  // The last route that wasn't added, and why. The problems of an added route are in its list item.
  const [rejected, setRejected] = createSignal<{ input: RouteInput; errors: RouteError[] } | null>(null);
  const errors = () => rejected()?.errors ?? [];
  // The fields are read-only while loading, because a route that is added clears them.
  const [isLoading, setIsLoading] = createSignal(false);

  const isComplete = () => departure().trim() !== '' && destination().trim() !== '';

  const clearForm = () => {
    setDeparture('');
    setDestination('');
    setRaw('');
    setRejected(null);
  };

  const handleRemove = (entry: DisplayedRoute) => {
    const last = rejected();
    // It isn't "Already added" anymore.
    if (last && isSameRoute(entry.route, last.input)) setRejected(null);
    props.onRemove(entry.id);
  };

  const handleSubmit = async (e: Event) => {
    e.preventDefault();
    if (isLoading() || !isComplete()) return;
    const input: RouteInput = {
      departure: departure().trim().toUpperCase(),
      destination: destination().trim().toUpperCase(),
      raw: raw().trim().toUpperCase().replace(/\s+/g, ' '),
    };
    setRejected(null);
    setIsLoading(true);
    try {
      const result = await props.onAdd(input);
      if (!result.added) {
        setRejected({ input, errors: result.errors });
      } else if (result.errors.length === 0) {
        clearForm();
      }
    } catch (err) {
      console.error('[route] build failed', err);
      setRejected({
        input,
        errors: [{ token: `${input.departure} to ${input.destination}`, reason: 'Could not build this route' }],
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div class="flex flex-col space-y-3">
      <form onSubmit={handleSubmit} class="flex flex-col space-y-3">
        <div class="flex space-x-2">
          <div class="flex flex-col w-20">
            <label class="text-slate-300 text-xs mb-1">Departure</label>
            <input
              type="text"
              maxlength="4"
              value={departure()}
              readOnly={isLoading()}
              onInput={(e) => setDeparture(e.currentTarget.value.toUpperCase())}
              placeholder="KSFO"
              class="bg-slate-700 text-white px-2 py-1 rounded border border-slate-600 focus:border-blue-400 focus:outline-none read-only:opacity-60 uppercase font-mono text-sm"
            />
          </div>
          <div class="flex flex-col w-20">
            <label class="text-slate-300 text-xs mb-1">Destination</label>
            <input
              type="text"
              maxlength="4"
              value={destination()}
              readOnly={isLoading()}
              onInput={(e) => setDestination(e.currentTarget.value.toUpperCase())}
              placeholder="KSEA"
              class="bg-slate-700 text-white px-2 py-1 rounded border border-slate-600 focus:border-blue-400 focus:outline-none read-only:opacity-60 uppercase font-mono text-sm"
            />
          </div>
        </div>

        <div class="flex flex-col">
          <label class="text-slate-300 text-xs mb-1">Route</label>
          <textarea
            rows={3}
            value={raw()}
            readOnly={isLoading()}
            onInput={(e) => setRaw(e.currentTarget.value)}
            placeholder="MOD3.LIN OAL J88 BOI ABC.PIRAT3"
            class="bg-slate-700 text-white px-2 py-1 rounded border border-slate-600 focus:border-blue-400 focus:outline-none read-only:opacity-60 font-mono text-sm resize-none"
          />
        </div>

        <div class="flex space-x-2">
          <button
            type="submit"
            disabled={isLoading() || !isComplete()}
            class={cn(
              'flex-1 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-600 text-white px-3 py-1.5 rounded text-sm font-medium cursor-pointer transition-colors',
              isLoading() ? 'disabled:cursor-wait' : 'disabled:cursor-not-allowed',
            )}
          >
            {isLoading() ? 'Loading…' : 'Add Route'}
          </button>
          <button
            type="button"
            onClick={clearForm}
            disabled={isLoading()}
            title="Empty the form. The routes in the list stay."
            class="bg-slate-700 hover:bg-slate-600 disabled:opacity-60 text-white px-3 py-1.5 rounded text-sm cursor-pointer transition-colors"
          >
            Clear
          </button>
        </div>
        <Show when={errors().length > 0}>
          <RouteProblems errors={errors()} />
        </Show>
      </form>

      <Show when={props.routes.length > 0}>
        <div class="flex flex-col space-y-1">
          <For each={props.routes}>
            {(entry) => (
              <RouteListItem
                entry={entry}
                isLoading={props.isRouteLoading(entry.id)}
                onRetry={() => props.onRetry(entry.id)}
                onRemove={() => handleRemove(entry)}
                cruise={props.cruiseOf(entry.id)}
                onCruiseChange={(feet) => props.onCruiseChange(entry.id, feet)}
                isInSideView={props.sideViewRouteId === entry.id}
                onSideViewToggle={() => props.onSideViewToggle(entry.id)}
              />
            )}
          </For>
        </div>
        <RemoveAllButton count={props.routes.length} onClick={() => batch(() => props.routes.forEach(handleRemove))} />
      </Show>
    </div>
  );
};
