import { Accessor, batch, createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import type { Map as MapboxMap } from 'mapbox-gl';
import { distanceBetween } from '~/lib/mapGeometry';
import { Coord } from '~/lib/routeTypes';
import { createSideViewSectors } from '~/lib/sectorShapes';
import {
  Cut,
  moveForward,
  moveRight,
  normalizeHeading,
  projectPolygons,
  sliceBlocks,
  topAltitude,
  turnRight,
} from '~/lib/sideView';
import { AppDisplayState } from '~/lib/types';
import { clamp } from '~/lib/utils';

const MIN_WIDTH_NM = 5;
const MAX_WIDTH_NM = 800;
/** Width of a new side view as part of the map's width, so that both ends of the line are on the map. */
const INITIAL_WIDTH = 0.6;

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

interface SideViewOptions {
  store: AppDisplayState;
  centerOwners: Accessor<ReadonlyMap<string, string>>;
  traconOwners: Accessor<ReadonlyMap<string, string>>;
  owners: Accessor<ReadonlyMap<string, string>>;
  map: () => MapboxMap | undefined;
  /** Called from event handlers and animation frames only, never from an effect. */
  centerMapOn: (point: Coord) => void;
}

/** State and controls of the side view (see `lib/sideView.ts`). Session-only, like 3D. */
export function useSideView(options: SideViewOptions) {
  const [isOpen, setIsOpen] = createSignal(false);
  /** Null until the user has clicked a point on the map. */
  const [cut, setCut] = createSignal<Cut | null>(null);
  const [widthNm, setWidthNm] = createSignal(0);
  /** Where the mouse is in the side view, in NM from the point. */
  const [hoverNm, setHoverNm] = createSignal<number | null>(null);

  const sectors = createSideViewSectors(isOpen, options.store, options.centerOwners, options.traconOwners);
  const projectedSectors = createMemo(() => projectPolygons(sectors.displayed()));
  const projectedTracon = createMemo(() => projectPolygons(sectors.traconAirspace()));
  const blocks = createMemo(() => {
    const c = cut();
    return c ? sliceBlocks(c, projectedSectors(), projectedTracon(), options.owners()) : [];
  });
  const topAlt = createMemo(() => topAltitude(sectors.displayed()));

  const close = () =>
    batch(() => {
      setIsOpen(false);
      setCut(null);
      setHoverNm(null);
    });

  const placeAt = (point: Coord) => {
    const current = cut();
    if (current) {
      setCut({ ...current, point });
      return;
    }
    const map = options.map();
    if (!map) return;
    const { clientWidth, clientHeight } = map.getContainer();
    const [left, right] = [0, clientWidth].map((x) => map.unproject([x, clientHeight / 2]));
    batch(() => {
      zoomTo(INITIAL_WIDTH * distanceBetween(left.lat, left.lng, right.lat, right.lng));
      // Left on the map is then left in the side view.
      setCut({ point, heading: normalizeHeading(map.getBearing()) });
    });
  };

  const zoomTo = (nm: number) => setWidthNm(clamp(nm, MIN_WIDTH_NM, MAX_WIDTH_NM));

  const keepPointOnMap = () => {
    const map = options.map();
    const point = cut()?.point;
    if (!map || !point || map.isMoving()) return;
    const { clientWidth, clientHeight } = map.getContainer();
    const margin = VIEW_MARGIN * Math.min(clientWidth, clientHeight);
    const { x, y } = map.project([point.lon, point.lat]);
    const isVisible = x >= margin && x <= clientWidth - margin && y >= margin && y <= clientHeight - margin;
    if (!isVisible) options.centerMapOn(point);
  };

  /** Moves in the looking direction and to the right (NM), and turns to the right (degrees). */
  const move = ({ forward = 0, right = 0, turn = 0 }: Move) => {
    const c = cut();
    if (!c) return;
    setCut(turnRight(moveRight(moveForward(c, forward), right), turn));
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
    if (!cut() || !KEY_MOVES[evt.code]) return;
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
    open: () => setIsOpen(true),
    close,
    cut,
    setCut,
    placeAt,
    move,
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
