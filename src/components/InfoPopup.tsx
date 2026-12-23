import { Accessor, Component, createMemo, For, Show } from 'solid-js';
import { PopupState, Settings } from '~/lib/types';
import { buildPopupRows } from '~/lib/popupRows';
import { createMousePosition } from '@solid-primitives/mouse';
import { cn } from '~/lib/utils';
import { formatMaxAlt, formatMinAlt } from '~/lib/altitudeView';

interface InfoPopupProps {
  popupState: PopupState;
  settings: Settings;
  // Combined center and TRACON sectors (parents included) mapped to their parent.
  owners: Accessor<ReadonlyMap<string, string>>;
  /** Move the pinned (non-follow-mouse) popup right, clear of a panel docked on the map's left edge. */
  clearLeftPanel?: boolean;
}

export const InfoPopup: Component<InfoPopupProps> = (props) => {
  const rows = createMemo(() =>
    buildPopupRows(
      props.popupState.hoveredPolys,
      props.owners(),
      props.settings.popup.expandCombinedSectors ?? false,
      props.popupState.traconCeiling,
    ),
  );
  const pos = createMousePosition(window);
  const styleOffset = createMemo(() =>
    props.settings.popup.followMouse ? { top: `${pos.y + 5}px`, left: `${pos.x + 5}px` } : {},
  );

  return (
    <div>
      <Show when={props.popupState.vis}>
        <div
          class={cn(
            'bg-gray-200/80 rounded border border-gray-800 p-1.5 z-40 items-center',
            { fixed: props.settings.popup.followMouse },
            { 'absolute top-14 w-48': !props.settings.popup.followMouse },
            { 'left-5': !props.settings.popup.followMouse && !props.clearLeftPanel },
            { 'left-[372px]': !props.settings.popup.followMouse && props.clearLeftPanel },
          )}
          style={styleOffset()}
        >
          <table>
            <For each={rows()}>
              {(row) => (
                <tr class={cn({ 'text-xs': row.isMember })}>
                  <td
                    class={cn(
                      { 'font-bold': !row.isTransparent && !row.isMember },
                      { italic: row.isTransparent },
                      { 'pl-3': row.isMember },
                      { 'w-20': !props.settings.popup.followMouse },
                    )}
                    style={{ color: row.isTransparent ? '#4b5563' : row.color }}
                  >
                    {row.isMember ? `↳ ${row.label}` : row.label}
                  </td>
                  <Show
                    when={!row.isInTracon}
                    fallback={
                      <td colSpan={2} class="px-2 text-xs italic text-center text-gray-600">
                        in TRACON
                      </td>
                    }
                  >
                    <td class="font-mono w-12 text-center ml-3">{formatMinAlt(row.minAlt)}</td>
                    <td class="font-mono w-12 text-center">{formatMaxAlt(row.maxAlt)}</td>
                  </Show>
                </tr>
              )}
            </For>
          </table>
        </div>
      </Show>
    </div>
  );
};
