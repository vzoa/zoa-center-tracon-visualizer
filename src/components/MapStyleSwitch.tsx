import { createEffect, createSignal, onCleanup, ParentComponent, Show } from 'solid-js';
import { useMapContext } from 'solid-map-gl';

/**
 * Switches the map style. The children (all of the app's sources and layers) unmount before the
 * switch and mount again once the new style has loaded, with the state of that moment. Mapbox drops
 * them with the old style anyway, and throws when one is added or changed while a style loads.
 *
 * A style picked while another one loads replaces it. Give MapGL only the first style
 * (`initialUrl`), because solid-map-gl ignores such a pick. Must be rendered inside <MapGL>, which
 * mounts it once the first style has loaded. `styleUrl` can already be a different one by then.
 */
export const MapStyleSwitch: ParentComponent<{ initialUrl: string; styleUrl: string }> = (props) => {
  const [ctx] = useMapContext();
  let currentUrl = props.initialUrl;
  const [isLoaded, setIsLoaded] = createSignal(props.styleUrl === currentUrl);

  createEffect(() => {
    const url = props.styleUrl;
    if (url === currentUrl) return;
    currentUrl = url;
    setIsLoaded(false);
    // The children unmount after this effect, and need the old style for that.
    queueMicrotask(() => ctx.map.setStyle(url, { diff: false }));
  });

  const onStyleLoad = () => setIsLoaded(true);
  ctx.map.on('style.load', onStyleLoad);
  onCleanup(() => ctx.map.off('style.load', onStyleLoad));

  return <Show when={isLoaded()}>{props.children}</Show>;
};
