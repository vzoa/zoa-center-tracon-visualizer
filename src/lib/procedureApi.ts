import { isValidNavdataIdentifier, navdataAirportUrl, navdataUrl } from '~/lib/config';
import { coordPair, isValidCoord } from '~/lib/mapGeometry';
import { AirportInfo, Procedure, ProcedureKind } from '~/lib/types';

export interface AirportProcedurePack {
  /** Null when navdata doesn't know the airport, or when `failed` contains `info`. */
  info: AirportInfo | null;
  sids: Procedure[];
  stars: Procedure[];
  apps: Procedure[];
  /** Requests that failed, 404s excluded. What they would have filled is empty. */
  failed: (ProcedureKind | 'info')[];
}

/** Navdata answers procedure requests for an unknown airport with empty lists, not a 404. */
export const isUnknownAirport = (pack: AirportProcedurePack): boolean =>
  pack.info === null && !pack.failed.includes('info');

const RUNWAY_RE = /^RW(\d{1,2})([A-Z]?)$/;

const airportProceduresCache = new Map<string, Promise<AirportProcedurePack>>();
const proceduresCache = new Map<string, Promise<Procedure[]>>();
const airportInfoCache = new Map<string, Promise<AirportInfo | null>>();

export const clearProcedureCache = () => {
  airportProceduresCache.clear();
  proceduresCache.clear();
  airportInfoCache.clear();
};

interface RawProcedureResponse {
  departureIdentifier?: string;
  arrivalIdentifier?: string;
  approachIdentifier?: string;
  sequences: Procedure['sequences'];
}

const identifierFor = (kind: ProcedureKind, raw: RawProcedureResponse): string | undefined => {
  if (kind === 'sid') return raw.departureIdentifier;
  if (kind === 'star') return raw.arrivalIdentifier;
  return raw.approachIdentifier;
};

export const fetchProcedures = (kind: ProcedureKind, airport: string): Promise<Procedure[]> => {
  const key = `${kind}:${airport}`;
  const cached = proceduresCache.get(key);
  if (cached) return cached;
  const promise = (async (): Promise<Procedure[]> => {
    if (!isValidNavdataIdentifier(airport)) return [];
    const response = await fetch(navdataUrl(kind, airport));
    if (!response.ok) {
      if (response.status === 404) return [];
      throw new Error(`Failed to fetch ${kind} procedures for ${airport}`);
    }
    const raw: RawProcedureResponse[] = await response.json();
    return raw.map((r) => ({
      kind,
      airport,
      identifier: identifierFor(kind, r) ?? '',
      sequences: r.sequences,
    }));
  })();
  promise.catch(() => proceduresCache.delete(key));
  proceduresCache.set(key, promise);
  return promise;
};

export const fetchAirportInfo = (airport: string): Promise<AirportInfo | null> => {
  const cached = airportInfoCache.get(airport);
  if (cached) return cached;
  const promise = (async (): Promise<AirportInfo | null> => {
    if (!isValidNavdataIdentifier(airport)) return null;
    const response = await fetch(navdataAirportUrl(airport));
    if (!response.ok) {
      if (response.status === 404) return null;
      throw new Error(`Failed to fetch airport info for ${airport}`);
    }
    const raw = await response.json();
    return {
      identifier: typeof raw.identifier === 'string' ? raw.identifier : airport,
      variation: typeof raw.variation === 'number' ? raw.variation : null,
      courseType: typeof raw.courseType === 'string' ? raw.courseType : null,
      latitude: typeof raw.latitude === 'number' ? raw.latitude : null,
      longitude: typeof raw.longitude === 'number' ? raw.longitude : null,
      elevation: typeof raw.elevation === 'number' ? raw.elevation : null,
    };
  })();
  promise.catch(() => airportInfoCache.delete(airport));
  airportInfoCache.set(airport, promise);
  return promise;
};

export const runwayCoordsFromApproaches = (
  approaches: Procedure[],
): Map<string, { latitude: number; longitude: number }> => {
  const map = new Map<string, { latitude: number; longitude: number }>();
  for (const procedure of approaches) {
    for (const sequence of procedure.sequences) {
      for (const point of sequence.points) {
        if (
          point.identifier &&
          isValidCoord(point.latitude, point.longitude) &&
          point.descriptions.includes('RunwayHelipad') &&
          !map.has(point.identifier)
        ) {
          map.set(point.identifier, {
            latitude: point.latitude as number,
            longitude: point.longitude as number,
          });
        }
      }
    }
  }
  return map;
};

const flipRunwaySuffix = (suffix: string): string => {
  switch (suffix) {
    case 'L':
      return 'R';
    case 'R':
      return 'L';
    case 'A':
      return 'B';
    case 'B':
      return 'A';
    default:
      return suffix;
  }
};

const runwayVariants = (runway: string): string[] => {
  const m = runway.match(RUNWAY_RE);
  if (!m) return [runway];
  const [, num, suffix] = m;
  const variants = [runway];
  if (suffix === 'A') variants.push(`RW${num}L`, `RW${num}R`);
  else if (suffix === 'B') variants.push(`RW${num}R`, `RW${num}L`);
  else if (suffix === 'L') variants.push(`RW${num}A`);
  else if (suffix === 'R') variants.push(`RW${num}B`);
  return variants;
};

export const oppositeRunway = (runway: string): string | null => {
  const m = runway.match(RUNWAY_RE);
  if (!m) return null;
  const num = parseInt(m[1], 10);
  if (num < 1 || num > 36) return null;
  const opposite = ((num - 1 + 18) % 36) + 1;
  const suffix = flipRunwaySuffix(m[2]);
  return `RW${String(opposite).padStart(2, '0')}${suffix}`;
};

export const lookupRunway = (
  map: Map<string, { latitude: number; longitude: number }>,
  runway: string,
): { latitude: number; longitude: number } | undefined => {
  for (const variant of runwayVariants(runway)) {
    const coords = map.get(variant);
    if (coords) return coords;
  }
  return undefined;
};

export const annotateSidRunwayOrigins = (
  sids: Procedure[],
  runwayCoords: Map<string, { latitude: number; longitude: number }>,
): void => {
  for (const sid of sids) {
    for (const sequence of sid.sequences) {
      if (!sequence.transition) continue;
      const opposite = oppositeRunway(sequence.transition);
      const coords =
        (opposite ? lookupRunway(runwayCoords, opposite) : undefined) ??
        lookupRunway(runwayCoords, sequence.transition);
      if (coords) sequence.runwayOrigin = coords;
    }
  }
};

export const applyAirportProcedureAnnotations = (pack: AirportProcedurePack): void => {
  const { info } = pack;
  annotateSidRunwayOrigins(pack.sids, runwayCoordsFromApproaches(pack.apps));
  const magneticCorrection =
    info && info.courseType === 'Magnetic' && info.variation !== null ? info.variation : undefined;
  const position = info && coordPair(info);
  const airportPosition = position ? { latitude: position.lat, longitude: position.lon } : undefined;
  for (const p of [...pack.sids, ...pack.stars, ...pack.apps]) {
    p.magneticCorrection = magneticCorrection;
    p.elevation = info?.elevation ?? undefined;
    p.airportPosition = airportPosition;
  }
};

/**
 * The annotations of a pack depend on its other requests, so they go on copies. Sequences are copied
 * too, because their overlays are cached per sequence object.
 */
const copyProcedures = (procedures: Procedure[]): Procedure[] =>
  procedures.map((p) => ({ ...p, sequences: p.sequences.map((s) => ({ ...s })) }));

export const loadAirportProcedures = (airport: string): Promise<AirportProcedurePack> => {
  const cached = airportProceduresCache.get(airport);
  if (cached) return cached;
  const promise = (async (): Promise<AirportProcedurePack> => {
    const [sidResult, starResult, appResult, infoResult] = await Promise.allSettled([
      fetchProcedures('sid', airport),
      fetchProcedures('star', airport),
      fetchProcedures('app', airport),
      fetchAirportInfo(airport),
    ]);
    const failed: AirportProcedurePack['failed'] = [];
    if (sidResult.status === 'rejected') failed.push('sid');
    if (starResult.status === 'rejected') failed.push('star');
    if (appResult.status === 'rejected') failed.push('app');
    if (infoResult.status === 'rejected') failed.push('info');
    const pack: AirportProcedurePack = {
      info: infoResult.status === 'fulfilled' ? infoResult.value : null,
      sids: sidResult.status === 'fulfilled' ? copyProcedures(sidResult.value) : [],
      stars: starResult.status === 'fulfilled' ? copyProcedures(starResult.value) : [],
      apps: appResult.status === 'fulfilled' ? copyProcedures(appResult.value) : [],
      failed,
    };
    applyAirportProcedureAnnotations(pack);
    return pack;
  })();
  // Keep only complete packs, so the next call tries again what failed. The requests that succeeded
  // are cached themselves, so a later pack never has less than an earlier one. A pack without the
  // airport info counts as incomplete: its magnetic courses would be drawn uncorrected.
  promise.then(
    (pack) => pack.failed.length > 0 && airportProceduresCache.delete(airport),
    () => airportProceduresCache.delete(airport),
  );
  airportProceduresCache.set(airport, promise);
  return promise;
};
