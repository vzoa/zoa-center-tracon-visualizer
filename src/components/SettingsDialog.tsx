import {
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui-core';
import { Component, Show } from 'solid-js';
import { Settings } from '~/lib/types';
import { SetStoreFunction } from 'solid-js/store';
import { CruiseAltitudeInput } from '~/components/CruiseAltitudeInput';
import { DEFAULT_CRUISE_ALTITUDE } from '~/lib/defaults';

interface SettingsProps {
  settings: Settings;
  setSettings: SetStoreFunction<Settings>;
}

export const SettingsDialog: Component<SettingsProps> = (props) => {
  return (
    <Dialog>
      <DialogTrigger class="flex items-center justify-center h-8 px-3 text-sm font-medium rounded bg-slate-700 hover:bg-slate-600 text-white transition-colors cursor-pointer">
        Settings
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Changes will be be saved automatically to your local browser.</DialogDescription>
        </DialogHeader>
        <div class="flex items-center">
          <Checkbox
            checked={props.settings.popup.followMouse}
            onChange={(val: boolean) => props.setSettings('popup', 'followMouse', val)}
          ></Checkbox>
          <label class="ml-1.5">Popup: follow mouse</label>
        </div>
        <div class="flex items-center">
          <Checkbox
            checked={props.settings.popup.showUncheckedSectors}
            onChange={(val: boolean) => props.setSettings('popup', 'showUncheckedSectors', val)}
          ></Checkbox>
          <label class="ml-1.5">Popup: show information for non-displayed sectors</label>
        </div>
        <Show when={props.settings.popup.showUncheckedSectors}>
          <div class="flex items-center">
            <Checkbox
              checked={props.settings.popup.uncheckedSectorsInVisibleSectorsOnly}
              onChange={(val: boolean) => props.setSettings('popup', 'uncheckedSectorsInVisibleSectorsOnly', val)}
            ></Checkbox>
            <label class="ml-1.5">
              Popup: show information for non-displayed sectors only when hovering visible sectors
            </label>
          </div>
        </Show>
        <div class="flex items-center">
          <Checkbox
            checked={props.settings.popup.expandCombinedSectors ?? false}
            onChange={(val: boolean) => props.setSettings('popup', 'expandCombinedSectors', val)}
          ></Checkbox>
          <label class="ml-1.5">Popup: show the sectors inside combined sectors</label>
        </div>
        <div class="flex items-center">
          <CruiseAltitudeInput
            value={props.settings.route.cruiseAltitude}
            onChange={(feet) => props.setSettings('route', 'cruiseAltitude', feet ?? DEFAULT_CRUISE_ALTITUDE)}
            label="Default cruise altitude in feet"
            class="w-20 border-slate-400"
          />
          <span class="ml-1.5">Routes: cruise altitude (ft) in 3D and the side view, unless a route has its own</span>
        </div>
      </DialogContent>
    </Dialog>
  );
};
