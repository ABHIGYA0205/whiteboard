export const BOARD_TEXT_FONT = '"Avenir Next", "Segoe UI", sans-serif';
export const NOTE_FONT = '"Inter", "Segoe UI", sans-serif';

export type MeasureText = (text: string) => number;

/**
 * Splits text into the lines that fit maxWidth, and keeps blank lines. A word that is wider than the
 * line is broken, unless breakWords is off: then it stays whole and sticks out on both sides.
 * The canvas, the text editor and the SVG export all use this, so they agree.
 */
export function wrapText(text: string, maxWidth: number, measure: MeasureText, breakWords = true): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      while (breakWords && line.length > 1 && measure(line) > maxWidth) {
        let end = line.length - 1;
        while (end > 1 && measure(line.slice(0, end)) > maxWidth) end--;
        lines.push(line.slice(0, end));
        line = line.slice(end);
      }
    }
    lines.push(line);
  }
  return lines;
}

let measuringContext: CanvasRenderingContext2D | null | undefined;

/** Measures with the real font. Without a document (unit tests) it uses an average glyph width. */
export function textMeasurer(font: string, fontSize: number): MeasureText {
  if (measuringContext === undefined) {
    measuringContext = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  }
  const context = measuringContext;
  if (!context) return (text) => text.length * fontSize * 0.55;
  return (text) => {
    context.font = font;
    return context.measureText(text).width;
  };
}
