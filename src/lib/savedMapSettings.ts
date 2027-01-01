import { BASE_MAPS, MAP_STYLES } from '~/lib/config';
import { DEFAULT_MAP_STYLE } from '~/lib/defaults';
import { BaseMapState, MapStyle } from '~/lib/types';

/*
 * How the map style and the base maps are saved: only what the visitor chose. The definitions come
 * from the config, so a changed tileset or a new base map also reaches returning visitors. Older
 * versions saved the whole definitions, which contain the fields read here. When a saved value can't
 * be read, `makePersisted` keeps the default.
 */

export const mapStyleStorage = {
  serialize: (style: MapStyle): string => JSON.stringify({ value: style.value }),
  deserialize: (saved: string): MapStyle => {
    const { value } = JSON.parse(saved) as { value?: string };
    return MAP_STYLES.find((s) => s.value === value) ?? DEFAULT_MAP_STYLE;
  },
};

export const baseMapStorage = {
  serialize: (maps: BaseMapState[]): string => JSON.stringify(maps.map(({ id, checked }) => ({ id, checked }))),
  deserialize: (saved: string): BaseMapState[] => {
    const checkedById = new Map(
      (JSON.parse(saved) as { id: string; checked: boolean }[]).map((m) => [m.id, m.checked]),
    );
    return BASE_MAPS.map((m) => ({ id: m.name, baseMap: m, checked: checkedById.get(m.name) ?? m.showDefault }));
  },
};
