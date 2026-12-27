import { Component, For } from 'solid-js';
import { RouteError } from '~/lib/routeTypes';

export const RouteProblems: Component<{ errors: RouteError[] }> = (props) => (
  <ul class="bg-red-900/40 border border-red-700/60 rounded px-2 py-1.5 text-xs space-y-0.5">
    <For each={props.errors}>
      {(err) => (
        <li class="wrap-break-word">
          <span class="font-mono text-red-300">{err.token}</span>
          <span class="text-red-200">: {err.reason}</span>
        </li>
      )}
    </For>
  </ul>
);
