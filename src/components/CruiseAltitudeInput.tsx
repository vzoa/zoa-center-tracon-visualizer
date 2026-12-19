import { Component } from 'solid-js';
import { MAX_CRUISE_ALTITUDE, MIN_CRUISE_ALTITUDE } from '~/lib/defaults';
import { clamp, cn } from '~/lib/utils';

interface CruiseAltitudeInputProps {
  /** Feet. */
  value: number;
  /** Null when the field was emptied. */
  onChange: (feet: number | null) => void;
  label: string;
  class?: string;
}

/** Applies the value on Enter or when the field loses focus, because a half-typed one is out of range. */
export const CruiseAltitudeInput: Component<CruiseAltitudeInputProps> = (props) => {
  const commit = (input: HTMLInputElement) => {
    const feet = Math.round(input.valueAsNumber);
    props.onChange(Number.isNaN(feet) ? null : clamp(feet, MIN_CRUISE_ALTITUDE, MAX_CRUISE_ALTITUDE));
    // Solid doesn't update the field when the value stays the same, e.g. after emptying it.
    input.value = String(props.value);
  };

  return (
    <input
      type="number"
      min={MIN_CRUISE_ALTITUDE}
      max={MAX_CRUISE_ALTITUDE}
      step={1000}
      value={props.value}
      onChange={(e) => commit(e.currentTarget)}
      aria-label={props.label}
      class={cn('px-1 rounded border', props.class)}
    />
  );
};
