import { ROUTE_COLORS } from '~/lib/config';
import { emptyRoute } from '~/lib/routeBuilder';
import { DisplayedRoute, Route, RouteInput } from '~/lib/routeTypes';
import { SavedRoute } from '~/lib/savedItems';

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

/** The saved routes as they are in the list before they are built. */
export const restoreRoutes = (saved: SavedRoute[]): DisplayedRoute[] => {
  const routes: DisplayedRoute[] = [];
  for (const { color, ...input } of saved) {
    const buildNumber = routes.length + 1;
    routes.push({
      id: `route-${buildNumber}`,
      buildNumber,
      // The palette can have changed.
      color: ROUTE_COLORS.includes(color) ? color : nextRouteColor(routes),
      route: emptyRoute(input),
    });
  }
  return routes;
};

/** A route that couldn't be built at all. */
export const failedRoute = (input: RouteInput): Route => ({
  ...emptyRoute(input),
  errors: [{ token: `${input.departure} to ${input.destination}`, reason: 'Could not build this route' }],
});
