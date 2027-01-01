import { Component, Show } from 'solid-js';

interface RemoveAllButtonProps {
  /** Items in the list. A single one has its own remove button. */
  count: number;
  onClick: () => void;
}

export const RemoveAllButton: Component<RemoveAllButtonProps> = (props) => (
  <Show when={props.count >= 2}>
    <button
      type="button"
      onClick={props.onClick}
      class="self-end text-red-400 hover:text-red-300 text-xs cursor-pointer"
    >
      Remove all
    </button>
  </Show>
);
