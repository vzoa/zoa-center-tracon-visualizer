import { Procedure } from '~/lib/types';

export interface Coord {
  lat: number;
  lon: number;
}

export interface RouteFix {
  identifier: string;
  lat: number;
  lon: number;
  label?: string;
  /** Feet. Only set for an airport. */
  elevation?: number;
}

export type RouteSegment =
  | {
      kind: 'direct';
      from: RouteFix;
      to: RouteFix;
      dashed?: boolean;
    }
  | {
      kind: 'airway';
      identifier: string;
      fixes: RouteFix[];
    };

export interface RouteError {
  token: string;
  reason: string;
}

export interface Route {
  departure: string;
  destination: string;
  raw: string;
  segments: RouteSegment[];
  sidProcedure: Procedure | null;
  starProcedure: Procedure | null;
  sidTransition: string | null;
  starTransition: string | null;
  // Null when the SID is radar-vectors-only (no published exit fix) or the
  // STAR has no published entry fix. Without an exit fix, the route line starts
  // at the departure airport. Without an entry fix, no line goes to the STAR.
  sidExitFix: RouteFix | null;
  starEntryFix: RouteFix | null;
  errors: RouteError[];
}

export interface RouteInput {
  departure: string;
  destination: string;
  raw: string;
}

/** A route in the list and on the map. */
export interface DisplayedRoute {
  id: string;
  /** Higher for a route whose build started later, because that one has the most nav data. A route that is built again keeps its place in the list. */
  buildNumber: number;
  color: string;
  route: Route;
}

/**
 * An added route can have errors too: then only a part of it is drawn. Not added and no errors: the
 * user removed the route while it was being built again.
 */
export interface RouteAddResult {
  added: boolean;
  errors: RouteError[];
}
