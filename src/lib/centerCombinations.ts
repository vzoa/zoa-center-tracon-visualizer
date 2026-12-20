import { CENTER_POLY_DEFINITIONS } from '~/lib/config';
import { CenterCombination } from '~/lib/types';

/**
 * Sector altitudes are in 100s of feet, and vertically stacked sectors meet at a 10 step
 * (SFC–230 under 240–UNL, SFC–190 under 200–UNL, …). Two bands are one continuous band when
 * the upper one starts no more than this far above the lower one's top.
 */
export const ALTITUDE_BAND_STEP = 10;

const CENTER_SECTOR_NAMES = new Set(CENTER_POLY_DEFINITIONS.flatMap((a) => a.sectors.map((s) => s.sectorName)));

export const CENTER_AREA_BY_SECTOR = new Map(
  CENTER_POLY_DEFINITIONS.flatMap((a) => a.sectors.map((s) => [s.sectorName, a.name] as const)),
);

export const compareSectorNames = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Every sector in a combination (parents included) mapped to its parent. Uncombined sectors are absent. */
export function buildOwnerMap(combinations: readonly CenterCombination[]): Map<string, string> {
  const owners = new Map<string, string>();
  for (const c of combinations) {
    owners.set(c.parent, c.parent);
    for (const child of c.children) owners.set(child, c.parent);
  }
  return owners;
}

/**
 * Cleans combinations read from localStorage or a share link: drops unknown sectors and
 * malformed entries, and enforces one level with each sector claimed once (first claim wins).
 */
export function sanitizeCombinations(raw: unknown): CenterCombination[] {
  if (!Array.isArray(raw)) return [];
  const claimed = new Set<string>();
  const result: CenterCombination[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const { parent, children } = entry as Record<string, unknown>;
    if (typeof parent !== 'string' || !CENTER_SECTOR_NAMES.has(parent) || claimed.has(parent)) continue;
    claimed.add(parent);
    const kept: string[] = [];
    for (const child of Array.isArray(children) ? children : []) {
      if (typeof child !== 'string' || !CENTER_SECTOR_NAMES.has(child) || claimed.has(child)) continue;
      claimed.add(child);
      kept.push(child);
    }
    result.push({ parent, children: kept.sort(compareSectorNames) });
  }
  return result;
}

const withoutMember = (combinations: readonly CenterCombination[], sector: string): CenterCombination[] =>
  combinations.map((c) => (c.children.includes(sector) ? { ...c, children: c.children.filter((s) => s !== sector) } : c));

/** Starts an empty combination owned by `parent`, taking it out of any combination it was a member of. */
export function addCombination(combinations: readonly CenterCombination[], parent: string): CenterCombination[] {
  if (combinations.some((c) => c.parent === parent)) return [...combinations];
  return [...withoutMember(combinations, parent), { parent, children: [] }];
}

export function removeCombination(combinations: readonly CenterCombination[], parent: string): CenterCombination[] {
  return combinations.filter((c) => c.parent !== parent);
}

/**
 * Adds `sector` to `parent`'s combination. A member of another combination moves over; a sector
 * that is itself a parent brings its members with it and its own combination is dissolved.
 */
export function addMember(
  combinations: readonly CenterCombination[],
  parent: string,
  sector: string,
): CenterCombination[] {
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
  combinations: readonly CenterCombination[],
  parent: string,
  sector: string,
): CenterCombination[] {
  return combinations.map((c) => (c.parent === parent ? { ...c, children: c.children.filter((s) => s !== sector) } : c));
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
