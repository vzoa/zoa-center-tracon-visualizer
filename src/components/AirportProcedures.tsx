import { Component, createSignal, For, Show } from 'solid-js';
import { RemoveAllButton } from '~/components/RemoveAllButton';
import { RetryButton } from '~/components/RetryButton';
import { Checkbox } from '~/components/ui-core/Checkbox';
import { AirportSection } from '~/lib/types';
import { AirportSections, SUBSECTION_ORDER } from '~/lib/useAirportSections';

interface AirportProceduresProps {
  airports: AirportSections;
}

/** Something is missing, but not everything: then `error` says so. */
const isIncomplete = (section: AirportSection): boolean =>
  section.infoFailed || SUBSECTION_ORDER.some(({ key }) => section.subsections[key].loadFailed);

export const AirportProcedures: Component<AirportProceduresProps> = (props) => {
  const [airportInput, setAirportInput] = createSignal('');
  const [error, setError] = createSignal<string | null>(null);
  const [isLoading, setIsLoading] = createSignal(false);

  const handleAirportSubmit = async (e: Event) => {
    e.preventDefault();
    if (isLoading()) return;
    const airport = airportInput().trim().toUpperCase();

    if (!airport) {
      setError('Please enter an airport identifier');
      return;
    }

    setError(null);
    setIsLoading(true);

    try {
      const problem = await props.airports.add(airport);
      setError(problem);
      if (!problem) setAirportInput('');
    } catch (err) {
      console.error('Error fetching procedures:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch procedures');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div class="flex flex-col space-y-4">
      <form class="space-y-2" onSubmit={handleAirportSubmit}>
        <label class="text-white text-sm">Enter Airport Identifier</label>
        <div class="flex space-x-2">
          <input
            type="text"
            class="bg-slate-700 text-white p-2 rounded w-full font-mono uppercase read-only:opacity-60"
            value={airportInput()}
            readOnly={isLoading()}
            onInput={(e) => setAirportInput(e.currentTarget.value)}
            placeholder="KSFO"
            maxLength={4}
          />
          <button
            type="submit"
            disabled={isLoading()}
            class="bg-blue-600 hover:bg-blue-700 disabled:bg-blue-800 disabled:cursor-not-allowed text-white px-2 py-2 rounded transition-colors"
          >
            {isLoading() ? 'Loading...' : 'Add'}
          </button>
        </div>
        <Show when={error()}>
          <p class="text-red-400 text-sm">{error()}</p>
        </Show>
      </form>

      <div class="space-y-4">
        <For each={props.airports.sections}>
          {(section) => (
            <div class="bg-slate-800 rounded py-4">
              <div class="flex items-center space-x-3">
                <button
                  onClick={() => props.airports.toggleSection(section.id)}
                  disabled={!section.isLoaded}
                  class="text-slate-300 hover:text-white focus:outline-none disabled:opacity-40"
                  title={section.isExpanded ? 'Collapse' : 'Expand'}
                >
                  <svg
                    class={`w-4 h-4 transform transition-transform ${section.isExpanded ? 'rotate-90' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                  </svg>
                </button>
                <h3 class="text-white font-mono flex-grow">{section.id}</h3>
                <button
                  onClick={() => props.airports.remove(section.id)}
                  class="text-red-400 hover:text-red-300 focus:outline-none"
                  title="Remove airport"
                >
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                    />
                  </svg>
                </button>
              </div>
              {/* Also while collapsed, as saved airports are after a reload. */}
              <div class="pl-4 text-xs space-y-1">
                <Show when={section.isLoading}>
                  <p class="text-slate-400">Loading…</p>
                </Show>
                <Show when={!section.isLoading && (section.error || isIncomplete(section))}>
                  <p class="text-red-400">{section.error ?? 'Could not load everything.'}</p>
                  <RetryButton label={section.id} onClick={() => props.airports.retry(section.id)} />
                </Show>
                <For each={section.notices}>{(notice) => <p class="text-amber-300">{notice}</p>}</For>
              </div>
              <Show when={section.isExpanded && section.isLoaded}>
                <div class="mt-3 space-y-2 pl-4">
                  <Show when={section.infoFailed}>
                    <p class="text-red-400 text-xs">
                      Could not load the magnetic variation and the elevation, so headings and curved legs are
                      drawn in the wrong direction. In 3D, SIDs start at 0 ft, and STARs without altitudes stay at
                      cruise.
                    </p>
                  </Show>
                  <Show when={section.runwaysFailed}>
                    <p class="text-red-400 text-xs">
                      Could not load the runway positions, so SIDs are drawn without their legs from the runway.
                    </p>
                  </Show>
                  <For each={SUBSECTION_ORDER}>
                    {(sub) => {
                      const subsection = section.subsections[sub.key];
                      return (
                        <div>
                          <button
                            onClick={() => props.airports.toggleSubsection(section.id, sub.key)}
                            class="flex items-center space-x-2 text-slate-200 hover:text-white focus:outline-none w-full"
                          >
                            <svg
                              class={`w-3 h-3 transform transition-transform ${subsection.isExpanded ? 'rotate-90' : ''}`}
                              fill="none"
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                            >
                              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7" />
                            </svg>
                            <span class="text-sm font-semibold">
                              {sub.label}{' '}
                              <Show
                                when={!subsection.loadFailed}
                                fallback={<span class="text-red-400">(failed)</span>}
                              >
                                ({subsection.items.length})
                              </Show>
                            </span>
                          </button>
                          <Show when={subsection.isExpanded}>
                            <div class="mt-1 space-y-1 pl-5">
                              <Show
                                when={subsection.items.length > 0}
                                fallback={
                                  <p class="text-slate-400 text-xs italic">
                                    {subsection.loadFailed
                                      ? `Could not load ${sub.name}.`
                                      : `No ${sub.name} published.`}
                                  </p>
                                }
                              >
                                <For each={subsection.items}>
                                  {(item) => (
                                    <Checkbox
                                      label={item.id}
                                      checked={item.isDisplayed}
                                      onChange={(checked) =>
                                        props.airports.toggleProcedure(section.id, sub.key, item.procedure, checked)
                                      }
                                    />
                                  )}
                                </For>
                              </Show>
                            </div>
                          </Show>
                        </div>
                      );
                    }}
                  </For>
                </div>
              </Show>
            </div>
          )}
        </For>
      </div>
      <RemoveAllButton count={props.airports.sections.length} onClick={props.airports.removeAll} />
    </div>
  );
};
