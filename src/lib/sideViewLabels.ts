/** Text in the side view, in pixels. */

export const FONT_SIZE = 12;
export const LINE_HEIGHT = 13;
export const LABEL_PADDING = 2;

/** Centered on `x` and `y`. */
export interface Label {
  lines: string[];
  x: number;
  y: number;
}

export type TextMeasurer = (text: string) => number;

/** Measures bold text in the font of an element. The labels are measured again on every frame, so it keeps the results. */
export const textMeasurer = (element: HTMLElement): TextMeasurer => {
  const context = document.createElement('canvas').getContext('2d')!;
  context.font = `bold ${FONT_SIZE}px ${getComputedStyle(element).fontFamily}`;
  const widths = new Map<string, number>();
  return (text) => {
    const width = widths.get(text) ?? context.measureText(text).width;
    widths.set(text, width);
    return width;
  };
};

export const labelWidth = ({ lines }: Pick<Label, 'lines'>, widthOf: TextMeasurer) =>
  Math.max(0, ...lines.map(widthOf));

/** A label without lines takes no room: the sector is too small for it. */
export const overlaps = (a: Label, b: Label, widthOf: TextMeasurer) =>
  a.lines.length > 0 &&
  b.lines.length > 0 &&
  Math.abs(a.x - b.x) * 2 < labelWidth(a, widthOf) + labelWidth(b, widthOf) &&
  Math.abs(a.y - b.y) * 2 < (a.lines.length + b.lines.length) * LINE_HEIGHT;
