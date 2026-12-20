import { RgbaDecimal } from '~/lib/types';
import { GeoJSONFeature } from 'mapbox-gl';
import colorString from 'color-string';
import { FillPaint, TraconAreaPolys } from '~/lib/types';

const getGeojsonSources = (areaConfig: TraconAreaPolys) =>
  areaConfig.sectorConfigs.flatMap((sectorConfig) =>
    sectorConfig.configPolyUrls.flatMap((polyDef) =>
      polyDef.configs.map((config) => ({
        id: `${sectorConfig.sectorName}_${config}`,
        url: polyDef.url,
      })),
    ),
  );

const getUniqueLayers = (features: GeoJSONFeature[]) => {
  const uniqueIds = new Set();
  const uniqueFeatures = [];
  for (const feature of features) {
    if (feature.layer === undefined) {
      continue;
    }
    // The same polygon can come back once per tile it spans; one sector's distinct polygons differ in altitude.
    const id = `${feature.layer.id}|${feature.properties?.minAlt}|${feature.properties?.maxAlt}`;
    if (!uniqueIds.has(id)) {
      uniqueIds.add(id);
      uniqueFeatures.push(feature);
    }
  }
  return uniqueFeatures;
};

const getFillColor = (paint: FillPaint | null | undefined): string => {
  if (paint === null || paint === undefined) {
    return '#4b5563';
  }
  const c = paint['fill-color'] as unknown as RgbaDecimal;
  const hex = colorString.to.hex(c.r * 255, c.g * 255, c.b * 255, c.a);
  if (hex) {
    return hex;
  } else {
    return '#4b5563';
  }
};

const isTransparentFill = (paint: FillPaint | undefined | null): boolean => {
  if (paint === null || paint === undefined) {
    return true;
  }

  const c = paint['fill-color'] as unknown as RgbaDecimal;
  return c.a === 0;
};

export { getUniqueLayers, getFillColor, isTransparentFill, getGeojsonSources };
