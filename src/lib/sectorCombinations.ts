import {
  CENTER_POLY_DEFINITIONS,
  COMMON_TRACON_COMBINATIONS,
  NCT_AREAS,
  NCT_PARENT,
  TRACON_AREA_PARENTS,
  TRACON_POLY_DEFINITIONS,
} from '~/lib/config';
import { SectorCombination } from '~/lib/types';

/**
 * Sector altitudes are in 100s of feet, and vertically stacked sectors meet at a 10 step
 * (SFC–230 under 240–UNL, SFC–190 under 200–UNL, …). Two bands are one continuous band when
 * the upper one starts no more than this far above the lower one's top.
 */
export const ALTITUDE_BAND_STEP = 10;

export const CENTER_SECTOR_NAMES: ReadonlySet<string> = new Set(
  CENTER_POLY_DEFINITIONS.flatMap((a) => a.sectors.map((s) => s.sectorName)),
);

export const TRACON_SECTOR_NAMES: ReadonlySet<string> = new Set(
  TRACON_POLY_DEFINITIONS.flatMap((d) => d.polys.sectorConfigs.map((s) => s.sectorName)),
);

export const compareSectorNames = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Every sector in a combination (parents included) mapped to its parent. Uncombined sectors are absent. */
export function buildOwnerMap(combinations: readonly SectorCombination[]): Map<string, string> {
  const owners = new Map<string, string>();
  for (const c of combinations) {
    owners.set(c.parent, c.parent);
    for (const child of c.children) owners.set(child, c.parent);
  }
  return owners;
}

/**
 * Cleans combinations read from localStorage or a share link: drops sectors not in `sectorNames`
 * (one facility's sectors) and malformed entries, and enforces one level with each sector
 * claimed once (first claim wins).
 */
export function sanitizeCombinations(raw: unknown, sectorNames: ReadonlySet<string>): SectorCombination[] {
  if (!Array.isArray(raw)) return [];
  const claimed = new Set<string>();
  const result: SectorCombination[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { parent, children } = entry as Record<string, unknown>;
    if (typeof parent !== 'string' || !sectorNames.has(parent) || claimed.has(parent)) continue;
    claimed.add(parent);
    const kept: string[] = [];
    for (const child of Array.isArray(children) ? children : []) {
      if (typeof child !== 'string' || !sectorNames.has(child) || claimed.has(child)) continue;
      claimed.add(child);
      kept.push(child);
    }
    result.push({ parent, children: kept.sort(compareSectorNames) });
  }
  return result;
}

const withoutMember = (combinations: readonly SectorCombination[], sector: string): SectorCombination[] =>
  combinations.map((c) =>
    c.children.includes(sector) ? { ...c, children: c.children.filter((s) => s !== sector) } : c,
  );

/** Starts an empty combination owned by `parent`, taking it out of any combination it was a member of. */
export function addCombination(combinations: readonly SectorCombination[], parent: string): SectorCombination[] {
  if (combinations.some((c) => c.parent === parent)) return [...combinations];
  return [...withoutMember(combinations, parent), { parent, children: [] }];
}

export function removeCombination(combinations: readonly SectorCombination[], parent: string): SectorCombination[] {
  return combinations.filter((c) => c.parent !== parent);
}

/**
 * Adds `sector` to `parent`'s combination. A member of another combination moves over; a sector
 * that is itself a parent brings its members with it and its own combination is dissolved.
 */
export function addMember(
  combinations: readonly SectorCombination[],
  parent: string,
  sector: string,
): SectorCombination[] {
  if (sector === parent || !combinations.some((c) => c.parent === parent)) return [...combinations];
  const absorbed = combinations.find((c) => c.parent === sector)?.children ?? [];
  const incoming = [sector, ...absorbed];
  return withoutMember(removeCombination(combinations, sector), sector).map((c) =>
    c.parent === parent
      ? { ...c, children: [...c.children.filter((s) => !incoming.includes(s)), ...incoming].sort(compareSectorNames) }
      : c,
  );
}

export function removeMember(
  combinations: readonly SectorCombination[],
  parent: string,
  sector: string,
): SectorCombination[] {
  return combinations.map((c) =>
    c.parent === parent ? { ...c, children: c.children.filter((s) => s !== sector) } : c,
  );
}

/**
 * Takes `sectors` out of every combination. If one of them was the parent, the next member takes
 * over. A combination left with one sector is removed.
 */
function takeOut(combinations: readonly SectorCombination[], sectors: ReadonlySet<string>): SectorCombination[] {
  return combinations.flatMap((c) => {
    const all = [c.parent, ...c.children];
    const [parent, ...children] = all.filter((s) => !sectors.has(s));
    if (children.length + 1 === all.length) return [c];
    return children.length > 0 ? [{ parent, children }] : [];
  });
}

const COMMON_CHILDREN: ReadonlySet<string> = new Set(COMMON_TRACON_COMBINATIONS.flatMap((c) => c.children));

/** Whether every common combination is in place, whichever sector owns it. */
export function areCommonSectorsCombined(combinations: readonly SectorCombination[]): boolean {
  const owners = buildOwnerMap(combinations);
  return COMMON_TRACON_COMBINATIONS.every(({ parent, children }) =>
    children.every((child) => owners.has(child) && owners.get(child) === owners.get(parent)),
  );
}

/**
 * Puts the children of each common combination onto the sector that works its parent, which is
 * another sector if the parent is itself combined. The children leave their current combinations
 * first (see {@link splitCommonSectors}), so one that owns a combination doesn't bring its members.
 */
export function combineCommonSectors(combinations: readonly SectorCombination[]): SectorCombination[] {
  let next = splitCommonSectors(combinations);
  for (const { parent, children } of COMMON_TRACON_COMBINATIONS) {
    for (const child of children) {
      const owner = buildOwnerMap(next).get(parent) ?? parent;
      next = addMember(addCombination(next, owner), owner, child);
    }
  }
  return next;
}

/** Takes the children of the common combinations out of every combination (see {@link takeOut}). */
export function splitCommonSectors(combinations: readonly SectorCombination[]): SectorCombination[] {
  return takeOut(combinations, COMMON_CHILDREN);
}

/** A set of sectors that one of them, `parent`, can work on its own: a TRACON area or all of NCT. */
export interface SectorGroup {
  parent: string;
  /** The other sectors in the group. */
  children: string[];
}

const groupOf = (parent: string, areas: readonly string[]): SectorGroup => ({
  parent,
  children: TRACON_POLY_DEFINITIONS.filter((d) => areas.includes(d.name))
    .flatMap((d) => d.polys.sectorConfigs.map((s) => s.sectorName as string))
    .filter((s) => s !== parent),
});

/** The TRACON areas that can be combined, by area name. */
export const AREA_GROUPS: ReadonlyMap<string, SectorGroup> = new Map(
  Object.entries(TRACON_AREA_PARENTS).map(([area, parent]) => [area, groupOf(parent, [area])]),
);

export const NCT_GROUP: SectorGroup = groupOf(NCT_PARENT, NCT_AREAS);

/** Whether the group's own parent works all of it. Another owner doesn't count. */
export function isGroupCombined(combinations: readonly SectorCombination[], group: SectorGroup): boolean {
  const owners = buildOwnerMap(combinations);
  return group.children.every((s) => owners.get(s) === group.parent);
}

/**
 * Puts the whole group onto its parent. The parent leaves a combination it doesn't own, and keeps
 * the members from outside the group in one that it does. Sectors outside the group stay combined
 * as they were.
 */
export function combineGroup(combinations: readonly SectorCombination[], group: SectorGroup): SectorCombination[] {
  const { parent, children } = group;
  const ownsOne = combinations.some((c) => c.parent === parent);
  const rest = takeOut(combinations, new Set(ownsOne ? children : [parent, ...children]));
  return children.reduce((next, child) => addMember(next, parent, child), addCombination(rest, parent));
}

/** Splits a combined group into single sectors. Its parent keeps the members from outside the group. */
export function splitGroup(combinations: readonly SectorCombination[], group: SectorGroup): SectorCombination[] {
  return takeOut(combinations, new Set(group.children));
}

/** Splits NCT into one combination per area. */
export function splitNctIntoAreas(combinations: readonly SectorCombination[]): SectorCombination[] {
  return NCT_AREAS.reduce<SectorCombination[]>(
    (next, area) => {
      const group = AREA_GROUPS.get(area);
      return group ? combineGroup(next, group) : next;
    },
    [...combinations],
  );
}

export interface AltitudeBand {
  minAlt: number;
  maxAlt: number;
}

/**
 * Merges bands that overlap or meet at the {@link ALTITUDE_BAND_STEP} into continuous bands,
 * lowest first, keeping the inputs that make up each one.
 */
export function mergeAltitudeBands<T extends AltitudeBand>(bands: readonly T[]): (AltitudeBand & { parts: T[] })[] {
  const sorted = [...bands].sort((a, b) => a.minAlt - b.minAlt || a.maxAlt - b.maxAlt);
  const merged: (AltitudeBand & { parts: T[] })[] = [];
  for (const band of sorted) {
    const last = merged[merged.length - 1];
    if (last && band.minAlt <= last.maxAlt + ALTITUDE_BAND_STEP) {
      last.maxAlt = Math.max(last.maxAlt, band.maxAlt);
      last.parts.push(band);
    } else {
      merged.push({ minAlt: band.minAlt, maxAlt: band.maxAlt, parts: [band] });
    }
  }
  return merged;
}
