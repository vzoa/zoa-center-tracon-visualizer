import { Component } from 'solid-js';

interface RetryButtonProps {
  onClick: () => void;
  /** What is loaded again, for screen readers. */
  label: string;
}

export const RetryButton: Component<RetryButtonProps> = (props) => (
  <button
    type="button"
    onClick={props.onClick}
    aria-label={`Retry ${props.label}`}
    class="shrink-0 bg-slate-600 hover:bg-slate-500 text-white px-2 py-0.5 rounded text-xs cursor-pointer transition-colors"
  >
    Retry
  </button>
);
