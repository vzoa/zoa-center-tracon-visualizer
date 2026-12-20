import { AppDisplayState, TraconAirspaceConfig } from '~/lib/types';
import { SetStoreFunction } from 'solid-js/store';

export function useSectorState(_store: AppDisplayState, setStore: SetStoreFunction<AppDisplayState>) {
  const toggleSectorDisplay = (
    displayType: 'center' | 'tracon',
    airspaceGroup: string,
    sectorName: string,
    value: boolean,
  ) => {
    const stateKey = displayType === 'center' ? 'centerDisplayStates' : 'areaDisplayStates';

    setStore(
      stateKey,
      (a) => a.name === airspaceGroup,
      'sectors',
      (s) => s.name === sectorName,
      'isDisplayed',
      value,
    );
  };

  const updateSectorColor = (
    displayType: 'center' | 'tracon',
    airspaceGroup: string,
    sectorName: string,
    color: string,
  ) => {
    const stateKey = displayType === 'center' ? 'centerDisplayStates' : 'areaDisplayStates';

    setStore(
      stateKey,
      (a) => a.name === airspaceGroup,
      'sectors',
      (s) => s.name === sectorName,
      'color',
      color,
    );
  };

  const toggleAllSectors = (
    displayType: 'center' | 'tracon',
    airspaceGroup: string,
    value: boolean,
    // Sectors to leave alone, e.g. combined members whose visibility follows their parent.
    skip?: ReadonlySet<string>,
  ) => {
    const stateKey = displayType === 'center' ? 'centerDisplayStates' : 'areaDisplayStates';

    setStore(
      stateKey,
      (a) => a.name === airspaceGroup,
      'sectors',
      (s) => !skip?.has(s.name),
      'isDisplayed',
      value,
    );
  };

  const updateTraconConfig = (airspaceGroup: string, config: TraconAirspaceConfig) => {
    setStore('areaDisplayStates', (a) => a.name === airspaceGroup, 'selectedConfig', config);
  };

  return {
    toggleSectorDisplay,
    updateSectorColor,
    toggleAllSectors,
    updateTraconConfig,
  };
}
