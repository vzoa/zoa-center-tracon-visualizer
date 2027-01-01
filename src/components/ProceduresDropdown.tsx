import { Component } from 'solid-js';
import { MenuDropdown } from './MenuDropdown';
import { AirportProcedures } from './AirportProcedures';
import { AirportSections } from '~/lib/useAirportSections';

interface ProceduresDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  airports: AirportSections;
}

export const ProceduresDropdown: Component<ProceduresDropdownProps> = (props) => (
  <MenuDropdown
    isOpen={props.isOpen}
    onClose={props.onClose}
    width="w-[200px]"
    height="h-[40vh]"
    toggleDataAttr="data-procedures-toggle"
  >
    <AirportProcedures airports={props.airports} />
  </MenuDropdown>
);
