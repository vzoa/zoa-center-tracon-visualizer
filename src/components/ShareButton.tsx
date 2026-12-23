import { Accessor, Component, Show } from 'solid-js';
import { CodeXml, Link } from 'lucide-solid';
import {
  AppDisplayState,
  CenterAreaDefinition,
  SectorCombination,
  TraconAirspaceConfig,
  TraconAirportConfig,
  TraconPolyDefinition,
} from '~/lib/types';
import { AltitudeView, LabelledView } from '~/lib/altitudeView';
import { encodeStateToURL, MapDisplay, URL_EMBED_PARAM, URL_STATE_PARAM } from '~/lib/urlState';
import { CopyLinkButton } from '~/components/CopyLinkButton';

interface ShareButtonProps {
  store: AppDisplayState;
  centerDefaults: CenterAreaDefinition[];
  traconDefaults: TraconPolyDefinition[];
  bayConfig: Accessor<TraconAirspaceConfig>;
  sfoConfig: Accessor<TraconAirportConfig>;
  oakConfig: Accessor<TraconAirportConfig>;
  sjcConfig: Accessor<TraconAirportConfig>;
  centerCombinations: Accessor<SectorCombination[]>;
  traconCombinations: Accessor<SectorCombination[]>;
  altitudeView: Accessor<AltitudeView>;
  /** Map settings that go into an embed link. */
  mapDisplay: Accessor<MapDisplay>;
}

/**
 * Share copies a link to the app with the current sectors. While a labelled view is on, Embed
 * copies a link to only that map, without any controls.
 */
export const ShareButton: Component<ShareButtonProps> = (props) => {
  const buildUrl = (embedView?: LabelledView) => {
    const encoded = encodeStateToURL(
      props.store,
      props.centerDefaults,
      props.traconDefaults,
      {
        bayConfig: props.bayConfig(),
        sfoConfig: props.sfoConfig(),
        oakConfig: props.oakConfig(),
        sjcConfig: props.sjcConfig(),
      },
      { center: props.centerCombinations(), tracon: props.traconCombinations() },
      embedView && props.mapDisplay(),
    );

    const url = new URL(window.location.href);
    url.search = ''; // Clear existing params

    if (embedView) url.searchParams.set(URL_EMBED_PARAM, embedView);
    if (encoded) url.searchParams.set(URL_STATE_PARAM, encoded);
    return url.toString();
  };

  const labelledView = () => {
    const view = props.altitudeView();
    return view === 'all' ? undefined : view;
  };

  return (
    <>
      <Show when={labelledView()}>
        {(view) => (
          <CopyLinkButton
            label="Embed"
            title="Copy a link to only this map, without menus or buttons, to show on a website"
            icon={<CodeXml class="w-4 h-4" />}
            getUrl={() => buildUrl(view())}
          />
        )}
      </Show>
      <CopyLinkButton
        label="Share"
        title="Copy shareable URL with current sector states, configs and combined sectors"
        icon={<Link class="w-4 h-4" />}
        getUrl={() => buildUrl()}
      />
    </>
  );
};
