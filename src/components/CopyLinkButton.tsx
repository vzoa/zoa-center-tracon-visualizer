import { Component, createSignal, JSX, Show } from 'solid-js';
import { Check, X } from 'lucide-solid';

interface CopyLinkButtonProps {
  label: string;
  title: string;
  icon: JSX.Element;
  /** Builds the link when the button is clicked. */
  getUrl: () => string;
}

/** Top bar button that copies a link and briefly shows whether that worked. */
export const CopyLinkButton: Component<CopyLinkButtonProps> = (props) => {
  const [copied, setCopied] = createSignal(false);
  const [error, setError] = createSignal(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(props.getUrl());
      setCopied(true);
      setError(false);

      // Reset after 2 seconds
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error('Failed to copy URL:', e);
      setError(true);
      setCopied(false);

      // Reset error after 3 seconds
      setTimeout(() => setError(false), 3000);
    }
  };

  return (
    <button
      onClick={handleCopy}
      class="flex items-center gap-1 h-8 px-3 text-sm font-medium rounded bg-slate-700 hover:bg-slate-600 text-white transition-colors cursor-pointer"
      classList={{ 'bg-red-600 hover:bg-red-500': error() }}
      title={props.title}
    >
      <Show when={error()}>
        <X class="w-4 h-4" />
        <span>Failed!</span>
      </Show>
      <Show when={!error() && copied()}>
        <Check class="w-4 h-4" />
        <span>Copied!</span>
      </Show>
      <Show when={!error() && !copied()}>
        {props.icon}
        <span>{props.label}</span>
      </Show>
    </button>
  );
};
