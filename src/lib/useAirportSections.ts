import { makePersisted } from '@solid-primitives/storage';
import { batch, createEffect, createSignal } from 'solid-js';
import { createStore, produce } from 'solid-js/store';
import { AirportProcedurePack, isUnknownAirport, loadAirportProcedures } from '~/lib/procedureApi';
import { procedureKey } from '~/lib/procedureGeojson';
import { isRunwayTransition } from '~/lib/routeFilter';
import { parseSavedAirports, SavedAirport } from '~/lib/savedItems';
import { AirportSection, Procedure, ProcedureKind, ProcedureSubsection } from '~/lib/types';

export type SubsectionKey = keyof AirportSection['subsections'];

export const SUBSECTION_ORDER: { key: SubsectionKey; kind: ProcedureKind; label: string; name: string }[] = [
  { key: 'sids', kind: 'sid', label: 'SIDs', name: 'SIDs' },
  { key: 'stars', kind: 'star', label: 'STARs', name: 'STARs' },
  { key: 'apps', kind: 'app', label: 'APPs', name: 'approaches' },
];

const emptySubsection = (unloadedChecks: string[] = []): ProcedureSubsection => ({
  isExpanded: false,
  loadFailed: false,
  items: [],
  unloadedChecks,
});

const newSection = (id: string, saved?: SavedAirport): AirportSection => ({
  id,
  isExpanded: !saved,
  isLoading: false,
  isLoaded: false,
  error: null,
  infoFailed: false,
  runwaysFailed: false,
  notices: [],
  subsections: {
    sids: emptySubsection(saved?.sids),
    stars: emptySubsection(saved?.stars),
    apps: emptySubsection(saved?.apps),
  },
});

/** Something couldn't be loaded, or nothing at all. */
export const hasProblem = ({ error, infoFailed, subsections }: AirportSection): boolean =>
  error !== null || infoFailed || SUBSECTION_ORDER.some(({ key }) => subsections[key].loadFailed);

const checkedIn = ({ items, unloadedChecks }: ProcedureSubsection): string[] => [
  ...items.filter((i) => i.isDisplayed).map((i) => i.id),
  ...unloadedChecks,
];

/** A SID or STAR gets a new number when it changes: OAK6 becomes OAK7. */
const newRevisionOf = (identifier: string, procedures: Procedure[]): string | undefined => {
  const nameOf = (id: string) => id.match(/^([A-Z]+)\d$/)?.[1];
  const name = nameOf(identifier);
  const sameName = name ? procedures.filter((p) => p.kind !== 'app' && nameOf(p.identifier) === name) : [];
  return sameName.length === 1 ? sameName[0].identifier : undefined;
};

/**
 * Why a pack can't be used at all. `hasChecks`: navdata answers with empty lists when it doesn't know
 * the airport, so without any procedure, the checked ones haven't all been withdrawn.
 */
const packError = (airport: string, pack: AirportProcedurePack, hasChecks: boolean): string | null => {
  if (SUBSECTION_ORDER.every(({ kind }) => pack.failed.includes(kind))) {
    return `Could not load procedures for ${airport}, try again`;
  }
  if (SUBSECTION_ORDER.some(({ key }) => pack[key].length > 0)) return null;
  if (isUnknownAirport(pack) && pack.failed.length === 0) return `${airport} is not in the nav data`;
  return hasChecks ? `Could not load procedures for ${airport}, try again` : null;
};

/** Puts the loaded procedures in the section. What was checked stays checked, also what couldn't be loaded. */
const applyPack = (section: AirportSection, pack: AirportProcedurePack): void => {
  section.isLoaded = true;
  section.infoFailed = pack.failed.includes('info');
  section.runwaysFailed =
    pack.failed.includes('app') && pack.sids.some((p) => p.sequences.some((s) => isRunwayTransition(s.transition)));

  for (const { key, kind } of SUBSECTION_ORDER) {
    const subsection = section.subsections[key];
    const checked = checkedIn(subsection);
    // An empty list can be a wrong answer, so it doesn't delete what was checked.
    subsection.loadFailed = pack.failed.includes(kind) || (pack[key].length === 0 && checked.length > 0);
    if (subsection.loadFailed) {
      subsection.items = [];
      subsection.unloadedChecks = checked;
      continue;
    }
    const procedures = pack[key];
    const displayed = new Set<string>();
    for (const identifier of checked) {
      const current = procedures.some((p) => p.identifier === identifier)
        ? identifier
        : newRevisionOf(identifier, procedures);
      if (current) displayed.add(current);
      if (!current) section.notices.push(`${identifier} is no longer published`);
      else if (current !== identifier) section.notices.push(`${identifier} was replaced by ${current}`);
    }
    subsection.items = procedures.map((p) => ({
      id: p.identifier,
      isDisplayed: displayed.has(p.identifier),
      procedure: p,
    }));
    subsection.unloadedChecks = [];
  }
};

/** The airports of the Procedures panel, and which of their procedures are checked. Saved in `storage`. */
export function useAirportSections(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  const [saved, setSaved] = makePersisted(createSignal<SavedAirport[]>([]), {
    name: 'airports',
    storage,
    deserialize: parseSavedAirports,
  });
  const [sections, setSections] = createStore<AirportSection[]>(saved().map((a) => newSection(a.id, a)));
  /** In the order in which they were checked, because the last one is drawn on top. */
  const [displayedProcedures, setDisplayedProcedures] = createSignal<Procedure[]>([]);

  createEffect(() =>
    setSaved(
      sections.map(({ id, subsections: { sids, stars, apps } }) => ({
        id,
        sids: checkedIn(sids),
        stars: checkedIn(stars),
        apps: checkedIn(apps),
      })),
    ),
  );

  const find = (id: string) => sections.find((s) => s.id === id);
  const update = (id: string, change: (section: AirportSection) => void) =>
    setSections((s) => s.id === id, produce(change));

  const showPack = (id: string, pack: AirportProcedurePack) =>
    batch(() => {
      update(id, (section) => applyPack(section, pack));
      // All of them again: what has loaded now can change how the others are drawn, like the magnetic variation.
      const checked = SUBSECTION_ORDER.flatMap(({ key }) =>
        find(id)!
          .subsections[key].items.filter((i) => i.isDisplayed)
          .map((i) => i.procedure),
      );
      setDisplayedProcedures((prev) => [...prev.filter((p) => p.airport !== id), ...checked]);
    });

  /** Loads an airport of the list: a saved one, or one that loaded partly or not at all. */
  const load = async (id: string) => {
    update(id, (section) => {
      section.isLoading = true;
      section.error = null;
    });
    const pack = await loadAirportProcedures(id).catch((err) => {
      console.error(`[procedures] loading ${id} failed`, err);
      return null;
    });
    const section = find(id);
    // The user removed it in the meantime.
    if (!section) return;
    const hasChecks = SUBSECTION_ORDER.some(({ key }) => checkedIn(section.subsections[key]).length > 0);
    const error = pack ? packError(id, pack, hasChecks) : `Could not load procedures for ${id}, try again`;
    batch(() => {
      update(id, (s) => {
        s.isLoading = false;
        s.error = error;
      });
      if (pack && !error) showPack(id, pack);
    });
  };
  sections.forEach((s) => void load(s.id));

  /** Returns why the airport wasn't added, or null. */
  const add = async (id: string): Promise<string | null> => {
    if (find(id)) return 'This airport has already been added';
    const pack = await loadAirportProcedures(id);
    const error = packError(id, pack, false);
    if (error) return error;
    batch(() => {
      setSections(produce((all) => all.push(newSection(id))));
      showPack(id, pack);
    });
    return null;
  };

  const remove = (id: string) =>
    batch(() => {
      setDisplayedProcedures((prev) => prev.filter((p) => p.airport !== id));
      setSections((all) => all.filter((s) => s.id !== id));
    });

  const toggleProcedure = (id: string, key: SubsectionKey, procedure: Procedure, isDisplayed: boolean) =>
    batch(() => {
      setSections(
        (s) => s.id === id,
        'subsections',
        key,
        'items',
        (i) => i.id === procedure.identifier,
        'isDisplayed',
        isDisplayed,
      );
      setDisplayedProcedures((prev) => [
        ...prev.filter((p) => procedureKey(p) !== procedureKey(procedure)),
        ...(isDisplayed ? [procedure] : []),
      ]);
    });

  return {
    sections,
    displayedProcedures,
    add,
    retry: load,
    remove,
    removeAll: () => batch(() => sections.map((s) => s.id).forEach(remove)),
    toggleProcedure,
    toggleSection: (id: string) => update(id, (s) => (s.isExpanded = !s.isExpanded)),
    toggleSubsection: (id: string, key: SubsectionKey) =>
      update(id, ({ subsections }) => (subsections[key].isExpanded = !subsections[key].isExpanded)),
  };
}

export type AirportSections = ReturnType<typeof useAirportSections>;
