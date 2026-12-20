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
}

/** Two (or more) side-by-side buttons; the active one is highlighted, the others switch to their value. */
export const SegmentedToggleButton = <T extends string>(props: SegmentedToggleButtonProps<T>): JSX.Element => (
  <div class="flex border border-gray-400 rounded overflow-hidden bg-white/50 text-sm font-bold select-none">
    <For each={props.options}>
      {(option) => {
        const active = () => option.value === props.value;
        return (
          <button
            type="button"
            aria-pressed={active()}
            title={active() ? `Current: ${option.description}` : `Switch to ${option.description}`}
            class={cn(
              'px-2 py-1 transition',
              active() ? 'bg-gray-700 text-white cursor-default' : 'text-gray-700 hover:bg-gray-300/50 cursor-pointer',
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
