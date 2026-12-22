import { For, JSX } from 'solid-js';
import { cn } from '~/lib/utils';

export interface SegmentedToggleOption<T extends string> {
  value: T;
  label: string;
  /** Lower-case phrase used in tooltips: "Switch to {description}" / "Current: {description}". */
  description: string;
}

interface SegmentedToggleButtonProps<T extends string> {
  options: SegmentedToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** `map` (default): light, for controls over the map. `sidebar`: dark, for the sidebar. */
  variant?: 'map' | 'sidebar';
}

const VARIANT_CLASSES = {
  map: {
    group: 'border-gray-400 bg-white/50 font-bold',
    button: 'px-2 py-1',
    active: 'bg-gray-700 text-white',
    inactive: 'text-gray-700 hover:bg-gray-300/50',
  },
  sidebar: {
    group: 'border-slate-600 bg-slate-800 font-medium',
    button: 'h-8 px-2.5',
    active: 'bg-slate-500 text-white',
    inactive: 'text-slate-300 hover:bg-slate-700 hover:text-white',
  },
};

/** Two (or more) side-by-side buttons; the active one is highlighted, the others switch to their value. */
export const SegmentedToggleButton = <T extends string>(props: SegmentedToggleButtonProps<T>): JSX.Element => {
  const classes = () => VARIANT_CLASSES[props.variant ?? 'map'];
  return (
    <div class={cn('flex border rounded overflow-hidden text-sm select-none', classes().group)}>
      <For each={props.options}>
        {(option) => {
          const active = () => option.value === props.value;
          return (
            <button
              type="button"
              aria-pressed={active()}
              title={active() ? `Current: ${option.description}` : `Switch to ${option.description}`}
              class={cn(
                'transition',
                classes().button,
                active() ? cn(classes().active, 'cursor-default') : cn(classes().inactive, 'cursor-pointer'),
              )}
              onClick={() => {
                if (!active()) props.onChange(option.value);
              }}
            >
              {option.label}
            </button>
          );
        }}
      </For>
    </div>
  );
};
