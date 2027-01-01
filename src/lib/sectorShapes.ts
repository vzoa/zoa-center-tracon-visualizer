import { Accessor, createEffect, createMemo, createResource, createSignal, on, onCleanup, untrack } from 'solid-js';
import { AltitudeView, buildCenterMap, CenterMap, isCenterView, SectorPolygon } from '~/lib/altitudeView';
import { loadCenterPolygons, loadTraconPolygons, TraconPolygon } from '~/lib/sectorPolygons';
import { AppDisplayState } from '~/lib/types';

export const samePolygons = (a: SectorPolygon[], b: SectorPolygon[]) =>
  a.length === b.length && a.every((p, i) => p === b[i]);

/** Wait after the n-th failed fetch of the shapes: 2 s, 4 s, 8 s, … up to a minute. */
const retryDelayMs = (attempt: number) => Math.min(1000 * 2 ** attempt, 60_000);

/**
 * A facility's sector shapes, fetched the first time `wanted` turns true. A failed fetch is tried
 * again after a while as long as they are wanted (an embedded map never switches views), and the
 * next time `wanted` turns true. Undefined until loaded.
 */
export function createShapes<T>(wanted: Accessor<boolean>, load: () => Promise<T[]>): Accessor<T[] | undefined> {
  const [attempt, setAttempt] = createSignal(0);
  const [shapes] = createResource(
    () => attempt() || false,
    () =>
      load().catch((err) => {
        console.error('[altitude view] could not load sector shapes', err);
        throw err;
      }),
  );
  createEffect(
    on(wanted, (isWanted) => {
      if (isWanted && (shapes.state === 'unresolved' || shapes.state === 'errored')) setAttempt((n) => n + 1);
    }),
  );
  createEffect(() => {
    if (!wanted() || shapes.state !== 'errored') return;
    const timer = setTimeout(() => setAttempt((n) => n + 1), retryDelayMs(untrack(attempt)));
    onCleanup(() => clearTimeout(timer));
  });
  return () => (shapes.state === 'ready' ? shapes() : undefined);
}

/** The polygons of the checked center sectors. A combined sector shows when its parent is checked. */
const displayedCenterPolygons = (
  polygons: SectorPolygon[],
  store: AppDisplayState,
  owners: ReadonlyMap<string, string>,
): SectorPolygon[] => {
  const displayed = new Set(
    store.centerDisplayStates.flatMap((a) => a.sectors.filter((s) => s.isDisplayed).map((s) => s.name)),
  );
  return polygons.filter((p) => displayed.has(owners.get(p.sector) ?? p.sector));
};

/** The TRACON polygons of each area's selected config, checked or not. */
const traconPolygonsInConfig = (polygons: TraconPolygon[], store: AppDisplayState): TraconPolygon[] => {
  const configs = new Map(store.areaDisplayStates.map((a) => [a.name, a.selectedConfig]));
  return polygons.filter((p) => {
    const config = configs.get(p.area);
    return config !== undefined && p.configs.includes(config);
  });
};

/** The same for TRACON. A polygon shows in its own area's selected config, whichever area its parent is in. */
export const displayedTraconPolygons = (
  polygons: TraconPolygon[],
  store: AppDisplayState,
  owners: ReadonlyMap<string, string>,
): TraconPolygon[] => {
  const displayed = new Set<string>(
    store.areaDisplayStates.flatMap((a) => a.sectors.filter((s) => s.isDisplayed).map((s) => s.name)),
  );
  return traconPolygonsInConfig(polygons, store).filter((p) => displayed.has(owners.get(p.sector) ?? p.sector));
};

/** The polygons of all checked sectors while `wanted`. Empty until the sector shapes are loaded. */
export function createDisplayedPolygons(
  wanted: Accessor<boolean>,
  store: AppDisplayState,
  centerOwners: Accessor<ReadonlyMap<string, string>>,
  traconOwners: Accessor<ReadonlyMap<string, string>>,
): Accessor<SectorPolygon[]> {
  const center = createShapes(wanted, loadCenterPolygons);
  const tracon = createShapes(wanted, loadTraconPolygons);
  return createMemo<SectorPolygon[]>(
    () =>
      wanted()
        ? [
            ...displayedCenterPolygons(center() ?? [], store, centerOwners()),
            ...displayedTraconPolygons(tracon() ?? [], store, traconOwners()),
          ]
        : [],
    [],
    { equals: samePolygons },
  );
}

/**
 * The center Low or High map of the checked sectors, for the polygon layers and the labels.
 * Undefined in the other views and until the sector shapes are loaded.
 */
export function createCenterMap(
  view: Accessor<AltitudeView>,
  store: AppDisplayState,
  owners: Accessor<ReadonlyMap<string, string>>,
): Accessor<CenterMap | undefined> {
  const shapes = createShapes(() => isCenterView(view()), loadCenterPolygons);

  const displayedPolygons = createMemo<SectorPolygon[]>(
    () => (isCenterView(view()) ? displayedCenterPolygons(shapes() ?? [], store, owners()) : []),
    [],
    { equals: samePolygons },
  );

  return createMemo(() => {
    const v = view();
    return isCenterView(v) && shapes() ? buildCenterMap(v, displayedPolygons(), owners()) : undefined;
  });
}

/** The sectors for the side view. */
export interface SideViewSectors {
  /** The polygons of all checked sectors. */
  displayed: Accessor<SectorPolygon[]>;
  /** All TRACON airspace, also of unchecked sectors. */
  traconAirspace: Accessor<SectorPolygon[]>;
  isLoaded: Accessor<boolean>;
}

/** Both are empty until the sector shapes are loaded, which starts when `wanted` turns true. */
export function createSideViewSectors(
  wanted: Accessor<boolean>,
  store: AppDisplayState,
  centerOwners: Accessor<ReadonlyMap<string, string>>,
  traconOwners: Accessor<ReadonlyMap<string, string>>,
): SideViewSectors {
  const center = createShapes(wanted, loadCenterPolygons);
  const tracon = createShapes(wanted, loadTraconPolygons);
  const isLoaded = () => center() !== undefined && tracon() !== undefined;
  const whenLoaded = (polygons: () => SectorPolygon[]) =>
    createMemo<SectorPolygon[]>(() => (wanted() && isLoaded() ? polygons() : []), [], { equals: samePolygons });
  return {
    displayed: whenLoaded(() => [
      ...displayedCenterPolygons(center()!, store, centerOwners()),
      ...displayedTraconPolygons(tracon()!, store, traconOwners()),
    ]),
    traconAirspace: whenLoaded(() => traconPolygonsInConfig(tracon()!, store)),
    isLoaded,
  };
}
