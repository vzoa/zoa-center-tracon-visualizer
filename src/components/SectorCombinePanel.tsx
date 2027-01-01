import { Accessor, batch, Component, createMemo, createSignal, For, Show } from 'solid-js';
import { SetStoreFunction } from 'solid-js/store';
import { Merge, Plus, Split, Trash2, X } from 'lucide-solid';
import {
  CENTER_POLY_DEFINITIONS,
  COMMON_TRACON_COMBINATIONS,
  NCT_AREAS,
  SECTOR_AREA_MAP,
  TRACON_AREA_ORDER,
  TRACON_POLY_DEFINITIONS,
} from '~/lib/config';
import { AppDisplayState, SectorCombination } from '~/lib/types';
import {
  addCombination,
  addMember,
  AREA_GROUPS,
  areCommonSectorsCombined,
  buildOwnerMap,
  combineCommonSectors,
  combineGroup,
  isGroupCombined,
  NCT_GROUP,
  removeCombination,
  removeMember,
  SectorGroup,
  splitCommonSectors,
  splitGroup,
  splitNctIntoAreas,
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

const NCT_AREA_LIST = NCT_AREAS.map((a) => a.replace('Area ', '')).join(', ');

interface CombineToggleProps {
  label: string;
  title: string;
  combined: boolean;
  class?: string;
  onClick: () => void;
}

/** A button that combines a fixed set of sectors, or splits them while they are combined. The label says which. */
const CombineToggle: Component<CombineToggleProps> = (props) => (
  <button
    class={cn(chipBase, 'cursor-pointer bg-slate-700 hover:bg-slate-600', props.class)}
    title={props.title}
    onClick={props.onClick}
  >
    <Show when={props.combined} fallback={<Merge class="w-3.5 h-3.5" />}>
      <Split class="w-3.5 h-3.5" />
    </Show>
    {props.label}
  </button>
);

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

  const nctCombined = createMemo(() => isGroupCombined(props.combinations(), NCT_GROUP));

  /**
   * Replaces the TRACON combinations and keeps what is on the map: a combination is shown if any
   * of its sectors was, and a sector that ends up on its own if it was shown itself.
   */
  const applyTraconCombinations = (next: SectorCombination[]) => {
    const sectors = props.store.areaDisplayStates.flatMap((a) => a.sectors.map((s) => s.name as string));
    const nextOwners = buildOwnerMap(next);
    const shown = new Set(
      sectors.filter((s) => sectorDisplay(owners().get(s) ?? s)?.isDisplayed).map((s) => nextOwners.get(s) ?? s),
    );
    batch(() => {
      props.setCombinations(next);
      for (const sector of sectors) {
        // A member's own checkbox isn't used while it is combined.
        if ((nextOwners.get(sector) ?? sector) !== sector) continue;
        sectorState.toggleSectorDisplay('tracon', areaOf(sector), sector, shown.has(sector));
      }
    });
  };

  const toggleCommon = () =>
    applyTraconCombinations((commonCombined() ? splitCommonSectors : combineCommonSectors)(props.combinations()));

  const toggleGroup = (group: SectorGroup, split: (combinations: SectorCombination[]) => SectorCombination[]) => {
    const combined = isGroupCombined(props.combinations(), group);
    applyTraconCombinations(combined ? split(props.combinations()) : combineGroup(props.combinations(), group));
    if (!combined) select(group.parent);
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
          <div class="flex flex-wrap gap-1.5">
            <CombineToggle
              label={commonCombined() ? 'Split common sectors' : 'Combine common sectors'}
              title={`${commonCombined() ? 'Split' : 'Combine'} the sectors that are usually worked together: ${COMMON_SUMMARY}`}
              combined={commonCombined()}
              onClick={toggleCommon}
            />
            <CombineToggle
              label={nctCombined() ? 'Split NCT by area' : 'Combine all NCT'}
              title={
                nctCombined()
                  ? 'Split NCT into one combined sector per area'
                  : `Combine all sectors of Areas ${NCT_AREA_LIST} into ${NCT_GROUP.parent}`
              }
              combined={nctCombined()}
              onClick={() => toggleGroup(NCT_GROUP, splitNctIntoAreas)}
            />
          </div>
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
                  <span
                    class="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ background: sectorDisplay(c.parent)?.color }}
                  />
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
              <div class="flex items-center justify-between mb-1">
                <div class="text-xs uppercase tracking-wide text-slate-400">{area.name}</div>
                <Show when={AREA_GROUPS.get(area.name)}>
                  {(group) => {
                    const combined = () => isGroupCombined(props.combinations(), group());
                    return (
                      <CombineToggle
                        class="h-6 text-xs"
                        label={combined() ? `Split ${area.name}` : `Combine into ${group().parent}`}
                        title={
                          combined()
                            ? `Split ${area.name} into single sectors`
                            : `Combine all sectors of ${area.name} into ${group().parent}`
                        }
                        combined={combined()}
                        onClick={() => toggleGroup(group(), (c) => splitGroup(c, group()))}
                      />
                    );
                  }}
                </Show>
              </div>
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
