import { Component } from 'solid-js';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '~/components/ui-core';

interface RunwaySelectProps {
  label: string;
  /** Transitions of a SID or STAR, such as `RW28B`. */
  runways: string[];
  value: string;
  onChange: (runway: string) => void;
}

/** `B` is for both parallel runways. */
const runwayName = (transition: string) => transition.replace(/^RW/, '').replace(/B$/, 'L/R');

export const RunwaySelect: Component<RunwaySelectProps> = (props) => (
  <div class="flex items-center gap-1.5">
    <span class="text-xs text-slate-400">{props.label}</span>
    <Select
      options={props.runways}
      value={props.value}
      onChange={(runway: string | null) => runway && props.onChange(runway)}
      disallowEmptySelection={true}
      itemComponent={(item) => <SelectItem item={item.item}>{runwayName(item.item.rawValue)}</SelectItem>}
    >
      <SelectTrigger aria-label={props.label} class="h-6 w-20 px-2 py-0 cursor-pointer">
        <SelectValue<string>>{(state) => runwayName(state.selectedOption())}</SelectValue>
      </SelectTrigger>
      <SelectContent />
    </Select>
  </div>
);
