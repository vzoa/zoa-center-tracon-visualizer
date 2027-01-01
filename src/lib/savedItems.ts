import { RouteInput } from '~/lib/routeTypes';

/*
 * How the airports, routes and fixes are saved: only what the visitor chose. The nav data is loaded
 * again on every visit, so it is always current.
 */

export interface SavedAirport {
  id: string;
  /** Identifiers of the checked procedures. */
  sids: string[];
  stars: string[];
  apps: string[];
}

export interface SavedRoute extends RouteInput {
  color: string;
  /** Feet. Only when the route doesn't use the default. */
  cruise?: number;
}

export interface SavedFix {
  input: string;
}

/** Drops entries without the fields that the app can't do without. */
const parseList = <T>(saved: string, isUsable: (entry: Partial<T>) => boolean): T[] => {
  const list: unknown = JSON.parse(saved);
  return Array.isArray(list) ? list.filter((entry) => entry && isUsable(entry)) : [];
};

const areTexts = (...values: unknown[]) => values.every((v) => typeof v === 'string');

export const parseSavedAirports = (saved: string) =>
  parseList<SavedAirport>(saved, (a) => areTexts(a.id) && [a.sids, a.stars, a.apps].every(Array.isArray));

export const parseSavedRoutes = (saved: string) =>
  parseList<SavedRoute>(saved, (r) => areTexts(r.departure, r.destination, r.raw));

export const parseSavedFixes = (saved: string) => parseList<SavedFix>(saved, (f) => areTexts(f.input));
