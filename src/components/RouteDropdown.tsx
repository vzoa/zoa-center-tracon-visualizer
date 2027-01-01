import { Component } from 'solid-js';
import { MenuDropdown } from './MenuDropdown';
import { RoutePanel } from './RoutePanel';
import { DisplayedRoute, RouteAddResult, RouteInput } from '~/lib/routeTypes';

interface RouteDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  routes: DisplayedRoute[];
  onRouteAdd: (input: RouteInput) => Promise<RouteAddResult>;
  onRouteRetry: (id: string) => void;
  onRouteRemove: (id: string) => void;
  isRouteLoading: (id: string) => boolean;
  cruiseOf: (routeId: string) => number;
  onCruiseChange: (routeId: string, feet: number | null) => void;
  sideViewRouteId: string | null;
  onSideViewToggle: (routeId: string) => void;
}

export const RouteDropdown: Component<RouteDropdownProps> = (props) => (
  <MenuDropdown
    isOpen={props.isOpen}
    onClose={props.onClose}
    width="w-[320px]"
    height="max-h-[60vh]"
    toggleDataAttr="data-route-toggle"
  >
    <RoutePanel
      routes={props.routes}
      onAdd={props.onRouteAdd}
      onRetry={props.onRouteRetry}
      onRemove={props.onRouteRemove}
      isRouteLoading={props.isRouteLoading}
      cruiseOf={props.cruiseOf}
      onCruiseChange={props.onCruiseChange}
      sideViewRouteId={props.sideViewRouteId}
      onSideViewToggle={props.onSideViewToggle}
    />
  </MenuDropdown>
);
