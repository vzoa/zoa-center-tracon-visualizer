import { Accessor, batch, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { createStore } from 'solid-js/store';
import type { Map as MapboxMap } from 'mapbox-gl';
import { OverlayAltitudes } from '~/lib/altitudeProfile';
import { continuousLon, distanceBetween } from '~/lib/mapGeometry';
import { Overlay } from '~/lib/overlay';
import {
  buildRoutePath,
  nearestOnPath,
  nextMovement,
  PathMovement,
  pointOnPath,
  RoutePath,
  RouteRunways,
  routeRunways,
} from '~/lib/routePath';
import { Coord, DisplayedRoute } from '~/lib/routeTypes';
import { createSideViewSectors } from '~/lib/sectorShapes';
import {
  Cut,
  moveForward,
  moveRight,
  normalizeHeading,
  projectPolygons,
  sliceBlocks,
  stretchOf,
  topAltitude,
  turnRight,
} from '~/lib/sideView';
import { AppDisplayState } from '~/lib/types';
import { clamp } from '~/lib/utils';

const MIN_WIDTH_NM = 5;
const MAX_WIDTH_NM = 800;
/** Width of a new side view as part of the map's width, so that both ends of the line are on the map. */
const INITIAL_WIDTH = 0.6;
const INITIAL_ROUTE_WIDTH_NM = 30;
/** Room above the highest point of a route, in hundreds of feet. */
const ROUTE_HEADROOM = 10;

interface Move {
  forward?: number;
  right?: number;
  turn?: number;
}

const FORWARD: Move = { forward: 1 };
const BACKWARD: Move = { forward: -1 };
const LEFT: Move = { right: -1 };
const RIGHT: Move = { right: 1 };

/** By position on the keyboard (`KeyboardEvent.code`), so they are next to each other on every layout. */
const KEY_MOVES: Partial<Record<string, Move>> = {
  KeyW: FORWARD,
  ArrowUp: FORWARD,
  KeyS: BACKWARD,
  ArrowDown: BACKWARD,
  KeyA: LEFT,
  ArrowLeft: LEFT,
  KeyD: RIGHT,
  ArrowRight: RIGHT,
  KeyQ: { turn: -1 },
  KeyE: { turn: 1 },
};

/** Per second, as part of the width. */
const MOVE_SPEED = 0.2;
/** Degrees per second. */
const TURN_SPEED = 45;
/** The step of a short key press. Longer frames count as `MAX_FRAME_S`, so nothing jumps after a delay. */
const FIRST_STEP_S = 1 / 60;
const MAX_FRAME_S = 1 / 20;

/** The point stays at least this part of the map's shorter side away from the map's edges. */
const VIEW_MARGIN = 0.15;

/** Checkboxes and color pickers keep the focus after a click, and don't use these keys. */
const TEXT_FIELDS = 'textarea, select, input:not([type=checkbox], [type=radio], [type=color], [type=button])';
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches(TEXT_FIELDS));
const isMenuOpen = () => document.querySelector('[role=dialog], [role=listbox]') !== null;

/** What the side view shows: a straight cut at a point (null until the user has clicked one), or a route. */
type Target = { kind: 'point'; cut: Cut | null } | { kind: 'route'; id: string; at: number };

/** The side view of a route. */
export interface RouteSideView {
  entry: DisplayedRoute;
  path: RoutePath;
  /** Where the user is, in NM from the start of the path. */
  at: number;
  /** What there is to choose from. */
  runways: RouteRunways<string[]>;
  chosenRunways: Partial<RouteRunways<string>>;
}

interface SideViewOptions {
  store: AppDisplayState;
  centerOwners: Accessor<ReadonlyMap<string, string>>;
  traconOwners: Accessor<ReadonlyMap<string, string>>;
  owners: Accessor<ReadonlyMap<string, string>>;
  routes: Accessor<DisplayedRoute[]>;
  /** The altitudes of one route, apart from those on the 3D map. */
  altitudesOf: (entry: DisplayedRoute) => ReadonlyMap<Overlay, OverlayAltitudes>;
  map: () => MapboxMap | undefined;
  /** Called from event handlers and animation frames only, never from an effect. */
  centerMapOn: (point: Coord) => void;
}

/** State and controls of the side view (see `lib/sideView.ts`). Session-only, like 3D. */
export function useSideView(options: SideViewOptions) {
  /** Null while it is closed. */
  const [target, setTarget] = createSignal<Target | null>(null);
  const [widthNm, setWidthNm] = createSignal(0);
  /** Where the mouse is in the side view, in NM on its horizontal axis. */
  const [hoverNm, setHoverNm] = createSignal<number | null>(null);
  /** By route id. They stay when the side view closes. */
  const [chosenRunways, setChosenRunways] = createStore<Record<string, Partial<RouteRunways<string>> | undefined>>({});

  const isOpen = createMemo(() => target() !== null);
  const cut = createMemo(() => {
    const t = target();
    return t?.kind === 'point' ? t.cut : null;
  });
  const setCut = (to: Cut) => setTarget({ kind: 'point', cut: to });

  const routeId = createMemo(() => {
    const t = target();
    return t?.kind === 'route' ? t.id : null;
  });
  const entry = createMemo(() => options.routes().find((r) => r.id === routeId()));
  const path = createMemo(() => {
    const e = entry();
    return e ? buildRoutePath(e, options.altitudesOf(e), { ...chosenRunways[e.id] }) : null;
  });
  const runways = createMemo(() => {
    const e = entry();
    return e ? routeRunways(e.route) : null;
  });
  const route = createMemo((): RouteSideView | null => {
    const [t, e, p, r] = [target(), entry(), path(), runways()];
    if (t?.kind !== 'route' || !e || !p || !r) return null;
    return {
      entry: e,
      path: p,
      at: clamp(t.at, 0, p.length),
      runways: r,
      chosenRunways: { ...chosenRunways[e.id] },
    };
  });
  const START: PathMovement = { direction: 1, furthest: 0 };
  let movement = START;
  const goTo = (to: number) => {
    const r = route();
    if (!r) return;
    const at = clamp(to, 0, r.path.length);
    movement = nextMovement(movement, at);
    setTarget({ kind: 'route', id: r.entry.id, at });
  };
  /** Like `goTo`, for a place that isn't the next one of a movement. A drag from there first follows the route. */
  const jumpTo = (at: number) => {
    movement = { direction: 1, furthest: at };
    goTo(at);
  };

  /** The point in the middle of the side view. Null when there is nothing to show yet. */
  const point = (): Coord | null => {
    const r = route();
    return r ? pointOnPath(r.path, r.at) : (cut()?.point ?? null);
  };

  const sectors = createSideViewSectors(isOpen, options.store, options.centerOwners, options.traconOwners);
  const projectedSectors = createMemo(() => projectPolygons(sectors.displayed()));
  const projectedTracon = createMemo(() => projectPolygons(sectors.traconAirspace()));
  const stretches = createMemo(() => {
    const c = cut();
    return c ? [stretchOf(c)] : (path()?.legs ?? []);
  });
  // Of a route, the whole length. So moving along it calculates nothing again.
  const blocks = createMemo(() => sliceBlocks(stretches(), projectedSectors(), projectedTracon(), options.owners()));
  const topAlt = createMemo(() => {
    const p = path();
    return p ? p.highest / 100 + ROUTE_HEADROOM : topAltitude(sectors.displayed());
  });

  const show = (to: Target | null) =>
    batch(() => {
      setTarget(to);
      setHoverNm(null);
    });
  const close = () => show(null);

  const openRoute = (id: string) => {
    movement = START;
    batch(() => {
      show({ kind: 'route', id, at: 0 });
      zoomTo(INITIAL_ROUTE_WIDTH_NM);
    });
    // The panel has made the map smaller. Mapbox would only notice later.
    options.map()?.resize();
    if (!isPointOnMap()) options.centerMapOn(point()!);
  };

  /** A route that is built again gets a new id. Call it in a batch with the change of the routes. */
  const replaceRoute = (oldId: string, newId: string) => {
    setChosenRunways(newId, chosenRunways[oldId]);
    const t = target();
    if (t?.kind === 'route' && t.id === oldId) setTarget({ ...t, id: newId });
  };

  const chooseRunway = (change: Partial<RouteRunways<string>>) => {
    const r = route();
    const before = point();
    if (!r || !before) return;
    setChosenRunways(r.entry.id, { ...r.chosenRunways, ...change });
    // The other runway changes the length of the path. Stay as close as possible to the same place on the map.
    jumpTo(r.at === 0 ? 0 : nearestOnPath(path()!, before, { from: r.at, direction: movement.direction }));
  };

  const placeAt = (to: Coord) => {
    const r = route();
    if (r) {
      jumpTo(nearestOnPath(r.path, to));
      keepPointOnMap();
      return;
    }
    const current = cut();
    if (current) {
      setCut({ ...current, point: to });
      return;
    }
    const map = options.map();
    if (!map) return;
    const { clientWidth, clientHeight } = map.getContainer();
    const [left, right] = [0, clientWidth].map((x) => map.unproject([x, clientHeight / 2]));
    batch(() => {
      zoomTo(INITIAL_WIDTH * distanceBetween(left.lat, left.lng, right.lat, right.lng));
      // Left on the map is then left in the side view.
      setCut({ point: to, heading: normalizeHeading(map.getBearing()) });
    });
  };

  /** Moves along the route to the place closest to a position on the map. */
  const dragAlongRoute = (to: Coord) => {
    const r = route();
    if (r) goTo(nearestOnPath(r.path, to, { from: r.at, direction: movement.direction }));
  };

  const zoomTo = (nm: number) => setWidthNm(clamp(nm, MIN_WIDTH_NM, MAX_WIDTH_NM));

  const isPointOnMap = (): boolean => {
    const map = options.map();
    const p = point();
    if (!map || !p) return true;
    const { clientWidth, clientHeight } = map.getContainer();
    const margin = VIEW_MARGIN * Math.min(clientWidth, clientHeight);
    // `project` doesn't wrap longitudes, and a route across the 180° meridian goes on past it.
    const { x, y } = map.project([continuousLon(p.lon, map.getCenter().lng), p.lat]);
    return x >= margin && x <= clientWidth - margin && y >= margin && y <= clientHeight - margin;
  };

  const keepPointOnMap = () => {
    if (!options.map()?.isMoving() && !isPointOnMap()) options.centerMapOn(point()!);
  };

  /**
   * Moves in the looking direction and to the right (NM), and turns to the right (degrees). On a route,
   * forward and right are both toward its destination, and it can't turn.
   */
  const move = ({ forward = 0, right = 0, turn = 0 }: Move) => {
    const r = route();
    const c = cut();
    if (r) goTo(r.at + forward + right);
    else if (c) setCut(turnRight(moveRight(moveForward(c, forward), right), turn));
    else return;
    keepPointOnMap();
  };

  const heldKeys = new Set<string>();
  let frame: number | undefined;

  const moveFor = (seconds: number) => {
    const total = (direction: keyof Move) =>
      clamp(
        [...heldKeys].reduce((sum, code) => sum + (KEY_MOVES[code]?.[direction] ?? 0), 0),
        -1,
        1,
      );
    const nm = MOVE_SPEED * widthNm() * seconds;
    move({ forward: total('forward') * nm, right: total('right') * nm, turn: total('turn') * TURN_SPEED * seconds });
  };

  const releaseKeys = () => {
    heldKeys.clear();
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  };

  const startMoving = () => {
    let previous = performance.now();
    const step = (now: number) => {
      moveFor(clamp((now - previous) / 1000, 0, MAX_FRAME_S));
      previous = now;
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  const handleKeyDown = (evt: KeyboardEvent) => {
    // macOS doesn't report the release of other keys while Command is held.
    if (evt.metaKey || evt.ctrlKey || evt.altKey) return releaseKeys();
    if (isTyping(evt.target) || isMenuOpen()) return;
    if (evt.code === 'Escape') return close();
    if (!point() || !KEY_MOVES[evt.code]) return;
    // Otherwise arrow keys also pan the map or scroll the sidebar, and letters pick an option in a select.
    evt.preventDefault();
    evt.stopPropagation();
    if (heldKeys.has(evt.code)) return;
    heldKeys.add(evt.code);
    if (frame !== undefined) return;
    moveFor(FIRST_STEP_S);
    startMoving();
  };

  const handleKeyUp = (evt: KeyboardEvent) => {
    heldKeys.delete(evt.code);
    if (heldKeys.size === 0) releaseKeys();
  };

  createEffect(() => {
    if (!isOpen()) return;
    // In the capture phase, to come before the map and the sidebar.
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    window.addEventListener('blur', releaseKeys);
    onCleanup(() => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
      window.removeEventListener('blur', releaseKeys);
      releaseKeys();
    });
  });

  return {
    isOpen,
    open: () => show({ kind: 'point', cut: null }),
    close,
    cut,
    setCut,
    route,
    openRoute,
    replaceRoute,
    chooseRunway,
    dragAlongRoute,
    /** Whether there is something to show. */
    isPlaced: () => point() !== null,
    placeAt,
    move,
    /** What is in the middle of the side view, in NM on its horizontal axis. */
    centerNm: () => route()?.at ?? 0,
    widthNm,
    zoomTo,
    hoverNm,
    setHoverNm,
    blocks,
    topAlt,
    isLoaded: sectors.isLoaded,
    hasSectors: () => sectors.displayed().length > 0,
  };
}

export type SideView = ReturnType<typeof useSideView>;
