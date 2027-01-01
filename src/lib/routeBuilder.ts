import { AirportProcedurePack, isUnknownAirport, loadAirportProcedures } from '~/lib/procedureApi';
import { coordPair } from '~/lib/mapGeometry';
import { isRunwayTransition } from '~/lib/routeFilter';
import { parseRoute, ClassifiedToken } from '~/lib/routeParser';
import {
  fetchAirway,
  findProcedure,
  isSameFix,
  latLonTokenToFix,
  parseFixRadialDistance,
  procedureHasTransition,
  resolveAirwaySegment,
  resolveFix,
  resolveSidStar,
  SidStarInput,
  SidStarResolution,
} from '~/lib/routeResolver';
import { Coord, Route, RouteError, RouteFix, RouteInput, RouteSegment } from '~/lib/routeTypes';
import { Procedure } from '~/lib/types';

interface HeadDecision {
  consumedTokens: 0 | 1 | 2;
  sidInput: SidStarInput | null;
}

interface TailDecision {
  consumedTokens: 0 | 1 | 2;
  starInput: SidStarInput | null;
}

const airportFix = (identifier: string, coord: Coord, { info }: AirportProcedurePack): RouteFix => ({
  identifier,
  lat: coord.lat,
  lon: coord.lon,
  label: identifier,
  elevation: info?.elevation ?? 0,
});

const headTokenStr = (tokens: ClassifiedToken[], head: HeadDecision): string =>
  head.consumedTokens === 2 ? `${tokens[0].raw} ${tokens[1].raw}` : tokens[0].raw;

const tailTokenStr = (tokens: ClassifiedToken[], tail: TailDecision): string => {
  const lastIdx = tokens.length - 1;
  return tail.consumedTokens === 2 ? `${tokens[lastIdx - 1].raw} ${tokens[lastIdx].raw}` : tokens[lastIdx].raw;
};

const detectHead = (tokens: ClassifiedToken[], sids: Procedure[], stars: Procedure[]): HeadDecision => {
  if (tokens.length === 0) return { consumedTokens: 0, sidInput: null };
  const first = tokens[0];
  if (first.raw.includes('.')) {
    const [name, transition] = first.raw.split('.');
    // The only token can also be `<transition>.<STAR>`, which detectTail handles.
    if (tokens.length === 1 && !findProcedure(sids, name) && findProcedure(stars, transition)) {
      return { consumedTokens: 0, sidInput: null };
    }
    return { consumedTokens: 1, sidInput: { name, transition: transition || null } };
  }
  const sid = findProcedure(sids, first.raw);
  if (!sid) return { consumedTokens: 0, sidInput: null };
  if (tokens.length >= 2 && procedureHasTransition(sid, tokens[1].raw)) {
    return { consumedTokens: 2, sidInput: { name: first.raw, transition: tokens[1].raw } };
  }
  return { consumedTokens: 1, sidInput: { name: first.raw, transition: null } };
};

const detectTail = (tokens: ClassifiedToken[], stars: Procedure[], reservedHead: number): TailDecision => {
  if (tokens.length <= reservedHead) return { consumedTokens: 0, starInput: null };
  const last = tokens[tokens.length - 1];
  if (last.raw.includes('.')) {
    // STAR convention: <transition>.<STAR>
    const parts = last.raw.split('.');
    return {
      consumedTokens: 1,
      starInput: { name: parts[1] || parts[0], transition: parts[1] ? parts[0] : null },
    };
  }
  const star = findProcedure(stars, last.raw);
  if (!star) return { consumedTokens: 0, starInput: null };
  const prevIdx = tokens.length - 2;
  // Allow head and tail to co-own the boundary token: a fix published as a
  // transition under BOTH the SID and STAR (e.g. ORRCA in `TRUKN2 ORRCA
  // ORRCA1`). Without this, the head greedy-consumes ORRCA and the tail can't
  // see it. With prevIdx == reservedHead - 1, the body slice clamps to empty
  // and SID exit / STAR entry land at the same coord.
  if (prevIdx >= Math.max(0, reservedHead - 1) && procedureHasTransition(star, tokens[prevIdx].raw)) {
    return {
      consumedTokens: 2,
      starInput: { name: last.raw, transition: tokens[prevIdx].raw },
    };
  }
  return { consumedTokens: 1, starInput: { name: last.raw, transition: null } };
};

interface BodyToken extends Pick<ClassifiedToken, 'raw' | 'type'> {
  /** The route has an error about it already, so it gives no second one when it isn't a known fix. */
  isReported?: boolean;
}

const transitionAsFix = (resolved: SidStarResolution | null): BodyToken[] =>
  resolved?.transitionFallback && resolved.transition
    ? [{ raw: resolved.transition, type: 'fix', isReported: true }]
    : [];

const resolveBodyToken = async (tok: BodyToken, anchor: Coord | null): Promise<RouteFix | null> => {
  if (tok.type === 'latlon') return latLonTokenToFix(tok.raw);
  if (tok.type === 'frd') return parseFixRadialDistance(tok.raw, anchor);
  return resolveFix(tok.raw, anchor);
};

/**
 * Starts the lookups together. The build loop goes one token at a time, because each needs the fix
 * before it, and then finds the responses in the resolver's cache. The loop also reports errors.
 */
const prefetchBodyTokens = (tokens: BodyToken[]): void => {
  tokens.forEach((tok, i) => {
    if (tok.type === 'dct') return;
    // Usually not needed: the airway's response includes the fix where the route leaves it.
    if (tok.type === 'fix' && tokens[i - 1]?.type === 'airway') return;
    const lookup = tok.type === 'airway' ? fetchAirway(tok.raw) : resolveBodyToken(tok, null);
    lookup.catch(() => {});
  });
};

/** A route with only an endpoint pair: nothing drawn, no procedures. */
export const emptyRoute = (input: RouteInput): Route => ({
  departure: input.departure,
  destination: input.destination,
  raw: input.raw,
  segments: [],
  sidProcedure: null,
  starProcedure: null,
  sidTransition: null,
  starTransition: null,
  sidExitFix: null,
  starEntryFix: null,
  errors: [],
});

const airportErrors = (airport: string, pack: AirportProcedurePack, coord: Coord | null): RouteError[] => {
  if (pack.failed.includes('info')) return [{ token: airport, reason: 'Could not load the airport, try again' }];
  if (isUnknownAirport(pack)) return [{ token: airport, reason: 'Airport is not in the nav data' }];
  if (!coord) return [{ token: airport, reason: 'Airport has no coordinates' }];
  return [];
};

export const buildRoute = async (input: RouteInput): Promise<Route> => {
  const [depPack, destPack] = await Promise.all([
    loadAirportProcedures(input.departure),
    loadAirportProcedures(input.destination),
  ]);
  const departureCoord = depPack.info ? coordPair(depPack.info) : null;
  const destinationCoord = destPack.info ? coordPair(destPack.info) : null;
  const errors: RouteError[] = [
    ...airportErrors(input.departure, depPack, departureCoord),
    ...airportErrors(input.destination, destPack, destinationCoord),
  ];

  if (input.raw.trim() === '' && departureCoord && destinationCoord) {
    return {
      ...emptyRoute(input),
      segments: [
        {
          kind: 'direct',
          from: airportFix(input.departure, departureCoord, depPack),
          to: airportFix(input.destination, destinationCoord, destPack),
        },
      ],
      errors,
    };
  }

  const { tokens } = parseRoute(input.raw);
  const sidsFailed = tokens.length > 0 && depPack.failed.includes('sid');
  const starsFailed = tokens.length > 0 && destPack.failed.includes('star');
  if (sidsFailed) errors.push({ token: input.departure, reason: 'Could not load SIDs, try again' });
  if (starsFailed) errors.push({ token: input.destination, reason: 'Could not load STARs, try again' });

  const head = detectHead(tokens, depPack.sids, destPack.stars);
  const tail = detectTail(tokens, destPack.stars, head.consumedTokens);
  const sid = head.sidInput && resolveSidStar(head.sidInput, 'sid', depPack.sids);
  const star = tail.starInput && resolveSidStar(tail.starInput, 'star', destPack.stars);
  // The runway positions, where the SID's lines start, come from the approaches.
  if (depPack.failed.includes('app') && sid?.procedure.sequences.some((s) => isRunwayTransition(s.transition))) {
    errors.push({ token: input.departure, reason: 'Could not load approaches, try again' });
  }

  const bodyStart = head.consumedTokens;
  // Clamp to empty when head/tail co-own the boundary token (see detectTail).
  const bodyEnd = Math.max(bodyStart, tokens.length - tail.consumedTokens);
  // Without the list of SIDs or STARs, the name of one looks like an unknown fix.
  const mayBeProcedure = (tok: ClassifiedToken) =>
    (sidsFailed && tok === tokens[0]) || (starsFailed && tok === tokens[tokens.length - 1]);
  // A transition that isn't published may still be a fix on the route (`SSTIK5.EBAYE`).
  const bodyTokens: BodyToken[] = [
    ...transitionAsFix(sid),
    ...tokens.slice(bodyStart, bodyEnd).map((tok) => ({ ...tok, isReported: mayBeProcedure(tok) })),
    ...transitionAsFix(star),
  ];
  prefetchBodyTokens(bodyTokens);

  let sidProcedure: Route['sidProcedure'] = null;
  let sidTransition: string | null = null;
  let sidExitFix: RouteFix | null = null;
  let lastFix: RouteFix | null = null;
  let anchor: Coord | null = departureCoord;
  // True when the chosen SID transition ends in a vector (manual-termination
  // arrow): the FIRST post-SID segment renders dashed and starts at the arrow
  // tip, representing the implicit ATC vector hand-off.
  let nextSegmentDashed = false;

  if (head.sidInput) {
    if (!sid) {
      if (!sidsFailed) {
        errors.push({
          token: headTokenStr(tokens, head),
          reason: `SID "${head.sidInput.name}" not found at ${input.departure}`,
        });
      }
    } else {
      sidProcedure = sid.procedure;
      sidTransition = sid.transition;
      sidExitFix = sid.connectingFix;
      if (sid.transitionFallback) {
        errors.push({
          token: headTokenStr(tokens, head),
          reason: `Transition "${sid.transition}" is not published for ${head.sidInput.name}`,
        });
      }
      if (sid.connectingFix) {
        lastFix = sid.connectingFix;
        anchor = { lat: sid.connectingFix.lat, lon: sid.connectingFix.lon };
        nextSegmentDashed = sid.endsWithVector;
      } else {
        // Radar-vectors-only SID (SFO4, GAPP7, OAK6 …): no published exit fix.
        // The dep-airport seed below + dashed flag bridges to the first fix.
        nextSegmentDashed = true;
      }
    }
  }

  if (!lastFix && departureCoord) {
    lastFix = airportFix(input.departure, departureCoord, depPack);
    anchor = departureCoord;
  }

  const segments: RouteSegment[] = [];
  let i = 0;
  while (i < bodyTokens.length) {
    const tok = bodyTokens[i];

    if (tok.type === 'dct') {
      i += 1;
      continue;
    }

    try {
      if (tok.type === 'airway') {
        if (!lastFix) {
          errors.push({ token: tok.raw, reason: 'Airway needs a preceding fix' });
          i += 1;
          continue;
        }
        // The airway terminates at the next body token, OR — if the airway sits
        // at the body's tail — at the STAR's transition fix (already swallowed
        // by tail-fusion). E.g. `... B453 MDO WITTI5` where MDO is both the
        // airway endpoint and the STAR's entry transition.
        const next = bodyTokens[i + 1];
        let terminalId: string | null = null;
        let consumed = 2;
        if (next && (next.type === 'fix' || next.type === 'airway')) {
          terminalId = next.raw;
        } else if (i === bodyTokens.length - 1 && tail.starInput?.transition) {
          terminalId = tail.starInput.transition;
          consumed = 1;
        }
        if (!terminalId) {
          errors.push({ token: tok.raw, reason: 'Airway needs a following fix' });
          i += 1;
          continue;
        }
        const slice = await resolveAirwaySegment(tok.raw, lastFix.identifier, terminalId);
        if (!slice) {
          // Recovery 1: the "airway" token may actually be a fix (e.g., V52).
          const asFix = await resolveBodyToken({ ...tok, type: 'fix' }, anchor);
          if (asFix) {
            if (lastFix) segments.push({ kind: 'direct', from: lastFix, to: asFix, dashed: nextSegmentDashed });
            nextSegmentDashed = false;
            lastFix = asFix;
            anchor = { lat: asFix.lat, lon: asFix.lon };
            i += 1;
            continue;
          }
          // Recovery 2: airway exists but the response omits both endpoints
          // (common across borders — J523 ends at CFSKH, data omits the rest
          // into Canada). Draw a direct to keep the route connected; warn.
          const fromIdentifier = lastFix.identifier;
          const terminalFix = await resolveFix(terminalId, anchor);
          if (terminalFix) {
            segments.push({
              kind: 'direct',
              from: lastFix,
              to: terminalFix,
              dashed: nextSegmentDashed,
            });
            nextSegmentDashed = false;
            lastFix = terminalFix;
            anchor = { lat: terminalFix.lat, lon: terminalFix.lon };
            errors.push({
              token: tok.raw,
              reason: `Airway doesn't connect ${fromIdentifier} and ${terminalId} — drew direct`,
            });
            i += consumed;
            continue;
          }
          errors.push({
            token: tok.raw,
            reason: `Airway not found between ${lastFix.identifier} and ${terminalId}`,
          });
          i += 1;
          continue;
        }
        segments.push({
          kind: 'airway',
          identifier: slice.airwayIdentifier,
          fixes: slice.fixes,
        });
        nextSegmentDashed = false;
        lastFix = slice.fixes[slice.fixes.length - 1];
        anchor = { lat: lastFix.lat, lon: lastFix.lon };
        i += consumed;
        continue;
      }

      const fix = await resolveBodyToken(tok, anchor);
      if (!fix) {
        if (!tok.isReported) {
          errors.push({ token: tok.raw, reason: `Could not resolve ${tok.type}` });
        }
        i += 1;
        continue;
      }
      // Already there, e.g. PORTE in `SSTIK5 PORTE`: the SID ends at it.
      if (lastFix && isSameFix(lastFix, fix)) {
        i += 1;
        continue;
      }
      if (lastFix) segments.push({ kind: 'direct', from: lastFix, to: fix, dashed: nextSegmentDashed });
      nextSegmentDashed = false;
      lastFix = fix;
      anchor = { lat: fix.lat, lon: fix.lon };
      i += 1;
    } catch (err) {
      errors.push({
        token: tok.raw,
        reason: err instanceof Error ? err.message : String(err),
      });
      i += 1;
    }
  }

  let starProcedure: Route['starProcedure'] = null;
  let starTransition: string | null = null;
  let starEntryFix: RouteFix | null = null;
  if (tail.starInput) {
    if (!star) {
      if (!starsFailed) {
        errors.push({
          token: tailTokenStr(tokens, tail),
          reason: `STAR "${tail.starInput.name}" not found at ${input.destination}`,
        });
      }
    } else {
      starProcedure = star.procedure;
      starTransition = star.transition;
      starEntryFix = star.connectingFix;
      if (star.transitionFallback) {
        errors.push({
          token: tailTokenStr(tokens, tail),
          reason: `Transition "${star.transition}" is not published for ${tail.starInput.name}`,
        });
      }
      if (lastFix && star.connectingFix && !isSameFix(lastFix, star.connectingFix)) {
        segments.push({
          kind: 'direct',
          from: lastFix,
          to: star.connectingFix,
          dashed: nextSegmentDashed,
        });
        nextSegmentDashed = false;
      }
    }
  }

  // No STAR: land the en-route line at the destination airport so it doesn't
  // dangle at the last filed fix. With a STAR, its runway-tail handles this.
  if (!starProcedure && lastFix && destinationCoord) {
    segments.push({
      kind: 'direct',
      from: lastFix,
      to: airportFix(input.destination, destinationCoord, destPack),
      dashed: nextSegmentDashed,
    });
    nextSegmentDashed = false;
  }

  return {
    ...emptyRoute(input),
    segments,
    sidProcedure,
    starProcedure,
    sidTransition,
    starTransition,
    sidExitFix,
    starEntryFix,
    errors,
  };
};
