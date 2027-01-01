import { FixCandidate } from '~/lib/fixesTypes';
import { FRD_RE } from '~/lib/routeParser';
import { latLonTokenToFix, parseFixRadialDistance, resolveFixAllCandidates } from '~/lib/routeResolver';
import { Coord, RouteFix } from '~/lib/routeTypes';

/**
 * All places that a standalone fix can be. Empty when it isn't in the nav data, rejects when the request
 * failed. Of several navaids with the name in an FRD, the one closest to `anchor` counts.
 */
export const lookUpFix = async (input: string, anchor: Coord): Promise<FixCandidate[]> => {
  const latLon = latLonTokenToFix(input);
  let found: (RouteFix | null)[];
  if (latLon) found = [latLon];
  else if (FRD_RE.test(input)) found = [await parseFixRadialDistance(input, anchor)];
  else found = await resolveFixAllCandidates(input);
  return found.flatMap((fix) => (fix ? [{ identifier: fix.identifier, lat: fix.lat, lon: fix.lon }] : []));
};
