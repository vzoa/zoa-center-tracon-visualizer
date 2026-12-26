import { Accessor, batch, Component, createMemo, createSignal, For, Show } from 'solid-js';
import { SetStoreFunction } from 'solid-js/store';
import { Merge, Plus, Trash2, X } from 'lucide-solid';
import {
  CENTER_POLY_DEFINITIONS,
  COMMON_TRACON_COMBINATIONS,
  SECTOR_AREA_MAP,
  TRACON_AREA_ORDER,
  TRACON_POLY_DEFINITIONS,
} from '~/lib/config';
import { AppDisplayState, SectorCombination } from '~/lib/types';
import {
  addCombination,
  addMember,
  areCommonSectorsCombined,
  buildOwnerMap,
  combineCommonSectors,
  removeCombination,
  removeMember,
  splitCommonSectors,
} from '~/lib/sectorCombinations';
import { useSectorState } from '~/lib/useSectorState';
import { Checkbox } from '~/components/ui-core';
import { cn } from '~/lib/utils';

type DisplayType = 'center' | 'tracon';

interface SectorCombinePanelProps {
  displayType: DisplayType;
  combinations: Accessor<SectorCombination[]>;
  setCombinations: (next: SectorCombination[]) => void;
  store: AppDisplayState;
  setStore: SetStoreFunction<AppDisplayState>;
  onClose: () => void;
}

const chipBase = 'flex items-center gap-1 h-7 min-w-11 px-2 rounded text-sm transition-colors';

const TITLES: Record<DisplayType, string> = {
  center: 'Combined Center Sectors',
  tracon: 'Combined TRACON Sectors',
};

/** Each facility's areas and their sectors, in sidebar order. */
const AREAS: Record<DisplayType, { name: string; sectors: string[] }[]> = {
  center: CENTER_POLY_DEFINITIONS.map((a) => ({ name: a.name, sectors: a.sectors.map((s) => s.sectorName) })),
  tracon: TRACON_AREA_ORDER.flatMap((name) =>
    TRACON_POLY_DEFINITIONS.filter((d) => d.name === name).map((d) => ({
      name,
      sectors: d.polys.sectorConfigs.map((s) => s.sectorName),
    })),
  ),
};

const COMMON_SUMMARY = COMMON_TRACON_COMBINATIONS.map((c) => `${c.parent} + ${c.children.join(' + ')}`).join(', ');

/** Non-modal panel over the map's left edge for combining one facility's sectors. */
export const SectorCombinePanel: Component<SectorCombinePanelProps> = (props) => {
  const sectorState = useSectorState(props.store, props.setStore);
  const [selected, setSelected] = createSignal<string | null>(null);
  const [picking, setPicking] = createSignal(false);

  const owners = createMemo(() => buildOwnerMap(props.combinations()));
  // The combination being edited: the selected one, else the first.
  const active = createMemo(() => {
    const combinations = props.combinations();
    return combinations.find((c) => c.parent === selected()) ?? combinations[0] ?? null;
  });
  // With no combinations yet, the first click always picks a parent.
  const isPicking = () => picking() || props.combinations().length === 0;

  const sectorDisplay = (name: string) =>
    (props.displayType === 'center' ? props.store.centerDisplayStates : props.store.areaDisplayStates)
      .flatMap((a) => a.sectors)
      .find((s) => s.name === name);
  const areaOf = (name: string) => SECTOR_AREA_MAP.get(name) ?? '';
  const membersOf = (parent: string) => props.combinations().find((c) => c.parent === parent)?.children ?? [];

  const select = (parent: string) => {
    setSelected(parent);
    setPicking(false);
  };

  const startCombination = (parent: string) => {
    props.setCombinations(addCombination(props.combinations(), parent));
    // Show the new combined sector right away so assignments are visible on the map.
    sectorState.toggleSectorDisplay(props.displayType, areaOf(parent), parent, true);
    select(parent);
  };

  const handleSectorClick = (sector: string) => {
    if (isPicking()) {
      if (owners().get(sector) === sector) select(sector);
      else startCombination(sector);
      return;
    }
    const parent = active()?.parent;
    if (parent === undefined || sector === parent) return;
    props.setCombinations(
      owners().get(sector) === parent
        ? removeMember(props.combinations(), parent, sector)
        : addMember(props.combinations(), parent, sector),
    );
  };

  const split = (parent: string) => {
    props.setCombinations(removeCombination(props.combinations(), parent));
    setSelected(null);
  };

  const commonCombined = createMemo(() => areCommonSectorsCombined(props.combinations()));

  const toggleCommon = () => {
    const next = (commonCombined() ? splitCommonSectors : combineCommonSectors)(props.combinations());
    // What is on the map stays on the map: check the new owner of every sector shown now.
    const nextOwners = buildOwnerMap(next);
    const toCheck = new Set(
      props.store.areaDisplayStates
        .flatMap((a) => a.sectors.map((s) => s.name as string))
        .filter((s) => sectorDisplay(owners().get(s) ?? s)?.isDisplayed)
        .map((s) => nextOwners.get(s) ?? s),
    );
    batch(() => {
      props.setCombinations(next);
      for (const sector of toCheck) sectorState.toggleSectorDisplay('tracon', areaOf(sector), sector, true);
    });
  };

  const SectorChip: Component<{ sector: string }> = (chip) => {
    const owner = () => owners().get(chip.sector);
    const parent = () => active()?.parent;
    const isActiveParent = () => !isPicking() && chip.sector === parent();
    const isActiveMember = () => !isPicking() && owner() === parent() && chip.sector !== parent();
    const isOtherParent = () => owner() === chip.sector && !isActiveParent();
    const isOtherMember = () => owner() !== undefined && owner() !== chip.sector && !isActiveMember();

    const title = () => {
      const s = chip.sector;
      if (isPicking()) {
        if (isOtherParent()) return `Edit combined sector ${s}`;
        if (isOtherMember()) return `Make ${s} the parent of a new combined sector (takes it out of ${owner()})`;
        return `Make ${s} the parent of a new combined sector`;
      }
      const p = parent();
      if (isActiveParent()) return `${s} owns this combined sector`;
      if (isActiveMember()) return `Remove ${s} from ${p}`;
      if (isOtherParent()) return `Combine ${s} and the ${membersOf(s).length} sectors it owns into ${p}`;
      if (isOtherMember()) return `Move ${s} from ${owner()} to ${p}`;
      return `Add ${s} to ${p}`;
    };

    return (
      <button
        class={cn(
          chipBase,
          isActiveParent()
            ? 'bg-blue-600 text-white font-semibold cursor-default'
            : isActiveMember()
              ? 'bg-slate-600 text-white ring-1 ring-blue-400 hover:bg-slate-500 cursor-pointer'
              : isOtherMember()
                ? 'bg-slate-700 text-slate-400 hover:bg-slate-600 cursor-pointer'
                : 'bg-slate-700 text-slate-200 hover:bg-slate-600 cursor-pointer',
        )}
        title={title()}
        onClick={() => handleSectorClick(chip.sector)}
      >
        <Show when={owner()}>
          {(o) => <span class="w-2 h-2 rounded-full shrink-0" style={{ background: sectorDisplay(o())?.color }} />}
        </Show>
        <span>{chip.sector}</span>
        <Show when={isOtherParent()}>
          <span class="text-xs text-slate-400">+{membersOf(chip.sector).length}</span>
        </Show>
        <Show when={isOtherMember()}>
          <span class="text-xs">→{owner()}</span>
        </Show>
      </button>
    );
  };

  return (
    <div class="absolute top-3 left-3 z-[45] w-[340px] max-h-[calc(100%-1.5rem)] flex flex-col bg-slate-800 rounded-lg shadow-2xl border border-slate-700 text-white">
      <div class="flex items-center justify-between px-4 py-3 border-b border-slate-700">
        <h2 class="font-semibold">{TITLES[props.displayType]}</h2>
        <button class="text-slate-400 hover:text-white cursor-pointer" title="Close" onClick={props.onClose}>
          <X class="w-4 h-4" />
        </button>
      </div>

      <div class="p-4 space-y-4 overflow-y-auto overscroll-contain">
        <Show when={props.displayType === 'tracon'}>
          <button
            class={cn(
              chipBase,
              'cursor-pointer',
              commonCombined() ? 'bg-slate-600 ring-1 ring-blue-400' : 'bg-slate-700 hover:bg-slate-600',
            )}
            title={`${commonCombined() ? 'Split' : 'Combine'} the sectors that are usually worked together: ${COMMON_SUMMARY}`}
            aria-pressed={commonCombined()}
            onClick={toggleCommon}
          >
            <Merge class="w-3.5 h-3.5" />
            Combine common sectors
          </button>
        </Show>

        <Show when={props.combinations().length > 0}>
          <div class="flex flex-wrap gap-1.5">
            <For each={props.combinations()}>
              {(c) => (
                <button
                  class={cn(
                    chipBase,
                    'cursor-pointer',
                    !isPicking() && active()?.parent === c.parent
                      ? 'bg-slate-600 ring-1 ring-blue-400'
                      : 'bg-slate-700 hover:bg-slate-600',
                  )}
                  title={`Edit combined sector ${c.parent}`}
                  onClick={() => select(c.parent)}
                >
                  <span class="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: sectorDisplay(c.parent)?.color }} />
                  <span class="font-semibold">{c.parent}</span>
                  <span class="text-xs text-slate-400">+{c.children.length}</span>
                </button>
              )}
            </For>
            <button
              class={cn(
                chipBase,
                'cursor-pointer',
                isPicking() ? 'bg-slate-600 ring-1 ring-blue-400' : 'bg-slate-700 hover:bg-slate-600',
              )}
              title="Start a new combined sector"
              onClick={() => setPicking(true)}
            >
              <Plus class="w-3.5 h-3.5" />
              New
            </button>
          </div>
        </Show>

        <Show
          when={!isPicking() && active()}
          fallback={
            <div class="flex items-center justify-between text-sm text-slate-300">
              <span>Click the sector that will own the new combined sector.</span>
              <Show when={props.combinations().length > 0}>
                <button class="ml-2 text-slate-400 hover:text-white cursor-pointer" onClick={() => setPicking(false)}>
                  Cancel
                </button>
              </Show>
            </div>
          }
        >
          {(c) => (
            <div class="space-y-2">
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2">
                  <span class="font-semibold">Sector {c().parent}</span>
                  <input
                    type="color"
                    class="w-6 h-6 cursor-pointer"
                    title={`Color of combined sector ${c().parent}`}
                    value={sectorDisplay(c().parent)?.color}
                    onChange={(e) =>
                      sectorState.updateSectorColor(props.displayType, areaOf(c().parent), c().parent, e.target.value)
                    }
                  />
                </div>
                <button
                  class="flex items-center gap-1 text-sm text-slate-400 hover:text-red-400 cursor-pointer"
                  title="Split back into individual sectors"
                  onClick={() => split(c().parent)}
                >
                  <Trash2 class="w-4 h-4" />
                  Split
                </button>
              </div>
              <Checkbox
                label="Show on map"
                checked={sectorDisplay(c().parent)?.isDisplayed ?? false}
                onChange={(val: boolean) =>
                  sectorState.toggleSectorDisplay(props.displayType, areaOf(c().parent), c().parent, val)
                }
              />
              <p class="text-xs text-slate-400">
                {c().children.length > 0
                  ? `Also works ${c().children.join(', ')}.`
                  : `Click sectors below to combine them into ${c().parent}.`}
              </p>
            </div>
          )}
        </Show>

        <For each={AREAS[props.displayType]}>
          {(area) => (
            <div>
              <div class="text-xs uppercase tracking-wide text-slate-400 mb-1">{area.name}</div>
              <div class="flex flex-wrap gap-1.5">
                <For each={area.sectors}>{(sector) => <SectorChip sector={sector} />}</For>
              </div>
            </div>
          )}
        </For>
      </div>
    </div>
  );
};
