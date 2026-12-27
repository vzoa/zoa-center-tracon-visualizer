import { ROUTE_COLORS } from '~/lib/config';
import { DisplayedRoute, Route, RouteInput } from '~/lib/routeTypes';

export const isSameRoute = (a: RouteInput, b: RouteInput): boolean =>
  a.departure === b.departure && a.destination === b.destination && a.raw === b.raw;

/** False when a route has only errors. */
export const isDrawable = (route: Route): boolean =>
  route.segments.length > 0 || route.sidProcedure !== null || route.starProcedure !== null;

/** The first color that the fewest routes have. */
export const nextRouteColor = (routes: DisplayedRoute[]): string => {
  const uses = ROUTE_COLORS.map((color) => routes.filter((r) => r.color === color).length);
  return ROUTE_COLORS[uses.indexOf(Math.min(...uses))];
};
