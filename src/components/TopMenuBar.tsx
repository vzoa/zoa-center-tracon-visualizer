import { Component, JSX } from 'solid-js';
import { ProceduresDropdown } from './ProceduresDropdown';
import { RouteDropdown } from './RouteDropdown';
import { FixesDropdown } from './FixesDropdown';
import { AirportSections } from '~/lib/useAirportSections';
import { DisplayedRoute, RouteAddResult, RouteInput } from '~/lib/routeTypes';
import { DisplayedFix } from '~/lib/fixesTypes';

export type OpenMenu = 'procedures' | 'route' | 'fixes' | null;

interface TopMenuBarProps {
  openMenu: OpenMenu;
  setOpenMenu: (m: OpenMenu) => void;
  airports: AirportSections;
  routes: DisplayedRoute[];
  onRouteAdd: (input: RouteInput) => Promise<RouteAddResult>;
  onRouteRetry: (id: string) => void;
  onRouteRemove: (id: string) => void;
  isRouteLoading: (id: string) => boolean;
  cruiseOf: (routeId: string) => number;
  onCruiseChange: (routeId: string, feet: number | null) => void;
  /** The route in the side view. */
  sideViewRouteId: string | null;
  onSideViewToggle: (routeId: string) => void;
  fixes: DisplayedFix[];
  onFixAdd: (input: string) => Promise<string | null>;
  onFixRetry: (input: string) => void;
  onFixRemove: (input: string) => void;
  children?: JSX.Element;
}

const buttonClass = (open: boolean, width: string) =>
  `flex items-center justify-center ${width} h-8 text-white rounded transition-colors cursor-pointer ${
    open ? 'bg-slate-600 ring-1 ring-blue-400/60' : 'bg-slate-700 hover:bg-slate-600'
  }`;

export const TopMenuBar: Component<TopMenuBarProps> = (props) => {
  const toggle = (id: NonNullable<OpenMenu>) =>
    props.setOpenMenu(props.openMenu === id ? null : id);
  const close = () => props.setOpenMenu(null);

  return (
    <div class="flex items-center bg-slate-900 px-4 h-12 shrink-0 z-50 space-x-2">
      <div class="relative">
        <button
          data-procedures-toggle
          onClick={() => toggle('procedures')}
          class={buttonClass(props.openMenu === 'procedures', 'w-36')}
          title="Airport Procedures"
        >
          Procedures
        </button>
        <ProceduresDropdown
          isOpen={props.openMenu === 'procedures'}
          onClose={close}
          airports={props.airports}
        />
      </div>
      <div class="relative">
        <button
          data-route-toggle
          onClick={() => toggle('route')}
          class={buttonClass(props.openMenu === 'route', 'w-24')}
          title="Flight Plan Routes"
        >
          Routes
        </button>
        <RouteDropdown
          isOpen={props.openMenu === 'route'}
          onClose={close}
          routes={props.routes}
          onRouteAdd={props.onRouteAdd}
          onRouteRetry={props.onRouteRetry}
          onRouteRemove={props.onRouteRemove}
          isRouteLoading={props.isRouteLoading}
          cruiseOf={props.cruiseOf}
          onCruiseChange={props.onCruiseChange}
          sideViewRouteId={props.sideViewRouteId}
          onSideViewToggle={props.onSideViewToggle}
        />
      </div>
      <div class="relative">
        <button
          data-fixes-toggle
          onClick={() => toggle('fixes')}
          class={buttonClass(props.openMenu === 'fixes', 'w-24')}
          title="Standalone Fixes"
        >
          Fixes
        </button>
        <FixesDropdown
          isOpen={props.openMenu === 'fixes'}
          onClose={close}
          fixes={props.fixes}
          onFixAdd={props.onFixAdd}
          onFixRetry={props.onFixRetry}
          onFixRemove={props.onFixRemove}
        />
      </div>
      <div class="ml-auto flex items-center space-x-2">{props.children}</div>
    </div>
  );
};
