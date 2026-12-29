import type { WhiteboardElement } from "@shared/types";
import { resolveImageUrl } from "@/lib/api";
import { getCombinedBounds, getContrastStrokeColor, getLabelColor, getNormalizedBounds, wrapShapeText } from "./drawingUtils";
import { isRough, SvgPath, tracePencil, traceRough } from "./strokePath";
import { BOARD_TEXT_FONT, NOTE_FONT, textMeasurer, wrapText } from "./textLayout";

function escapeXml(value: string) {
  return value
    // XML 1.0 does not allow these characters at all, not even escaped.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function attributes(values: Record<string, string | number | undefined>) {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => ` ${name}="${escapeXml(String(value))}"`)
    .join("");
}

function textLines(lines: string[], x: number, firstBaseline: number, lineHeight: number, style: Record<string, string | number>) {
  return lines.map((line, index) => line &&
    `<text${attributes({ x, y: firstBaseline + index * lineHeight, "xml:space": "preserve", ...style })}>${escapeXml(line)}</text>`
  ).join("");
}

function dashes({ strokeStyle, strokeWidth }: WhiteboardElement) {
  if (strokeStyle === "dashed") return `${strokeWidth * 4 + 2} ${strokeWidth * 3 + 2}`;
  if (strokeStyle === "dotted") return `${strokeWidth} ${strokeWidth * 2 + 2}`;
  return undefined;
}

function elementToSvg(element: WhiteboardElement, theme: "dark" | "light"): string {
  const bounds = getNormalizedBounds(element);
  const { x, y, width, height } = bounds;
  const color = getContrastStrokeColor(element.strokeColor, theme);
  const outline = {
    fill: "none", stroke: color, "stroke-width": element.strokeWidth, "stroke-dasharray": dashes(element),
    "stroke-linecap": "round", "stroke-linejoin": "round"
  };

  if (element.type === "pencil") {
    const path = new SvgPath();
    tracePencil(path, element.points);
    return `<path${attributes({ d: path.toString(), ...outline })}/>`;
  }

  if (element.type === "text") {
    const fontSize = element.fontSize || 24;
    return textLines((element.text || "").split("\n"), x, y + fontSize * 0.85, fontSize * 1.2,
      { fill: color, "font-family": BOARD_TEXT_FONT, "font-size": fontSize });
  }

  if (element.type === "sticky") {
    const fontSize = element.fontSize || 18;
    const fill = element.fillColor && element.fillColor !== "transparent" ? element.fillColor : "#fef08a";
    const lines = wrapText(element.text || "", width - 32, textMeasurer(`${fontSize}px ${NOTE_FONT}`, fontSize));
    return `<rect${attributes({ x, y, width, height, rx: 8, fill, stroke: element.strokeColor, "stroke-width": 1 })}/>` +
      textLines(lines, x + 16, y + 16 + fontSize * 0.85, fontSize * 1.3,
        { fill: "#1e293b", "font-family": NOTE_FONT, "font-size": fontSize });
  }

  if (element.type === "image") {
    return element.imageUrl
      ? `<image${attributes({ href: resolveImageUrl(element.imageUrl), x, y, width, height, preserveAspectRatio: "none" })}/>`
      : "";
  }

  let shape: string;
  let geometry: Record<string, string | number | undefined>;
  if (element.type === "line" || element.type === "arrow") {
    shape = "line";
    geometry = { x1: element.x, y1: element.y, x2: element.x + element.width, y2: element.y + element.height };
  } else if (element.type === "diamond") {
    shape = "polygon";
    geometry = { points: `${x + width / 2},${y} ${x + width},${y + height / 2} ${x + width / 2},${y + height} ${x},${y + height / 2}` };
  } else if (element.type === "rectangle") {
    shape = "rect";
    geometry = { x, y, width, height, rx: element.roundness ? Math.min(16, width / 4, height / 4) : undefined };
  } else {
    shape = "ellipse";
    geometry = { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 };
  }

  const parts: string[] = [];
  if (shape !== "line" && element.fillColor && element.fillColor !== "transparent") {
    parts.push(`<${shape}${attributes({
      ...geometry, fill: element.fillColor, "fill-opacity": element.fillStyle === "semi" ? 0.35 : undefined
    })}/>`);
  }
  if (isRough(element)) {
    const path = new SvgPath();
    traceRough(path, element, bounds);
    parts.push(`<path${attributes({ d: path.toString(), ...outline })}/>`);
  } else {
    parts.push(`<${shape}${attributes({ ...geometry, ...outline })}/>`);
  }

  if (element.type === "arrow") {
    const tip = { x: element.x + element.width, y: element.y + element.height };
    const angle = Math.atan2(element.height, element.width);
    const size = Math.max(10, element.strokeWidth * 4);
    const corner = (turn: number) => `${tip.x - size * Math.cos(angle + turn)},${tip.y - size * Math.sin(angle + turn)}`;
    parts.push(`<polygon${attributes({ points: `${tip.x},${tip.y} ${corner(-Math.PI / 6)} ${corner(Math.PI / 6)}`, fill: color })}/>`);
  }

  if (element.text && shape !== "line") {
    const fontSize = element.fontSize || 16;
    const lineHeight = fontSize * 1.3;
    const lines = wrapShapeText(element.text, width, fontSize);
    parts.push(textLines(lines, x + width / 2, y + height / 2 - ((lines.length - 1) * lineHeight) / 2 + fontSize * 0.35, lineHeight,
      { fill: getLabelColor(element, theme), "font-family": NOTE_FONT, "font-size": fontSize, "font-weight": 600, "text-anchor": "middle" }));
  }
  return parts.join("");
}

/** Exports elements as a standalone SVG that matches the canvas. */
export function exportToSvg(elements: WhiteboardElement[], theme: "dark" | "light", backgroundColor: string): string {
  const padding = 40;
  const content = getCombinedBounds(elements) ?? { x: 0, y: 0, width: 720, height: 520 };
  const x = content.x - padding;
  const y = content.y - padding;
  const width = content.width + padding * 2;
  const height = content.height + padding * 2;
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg"${attributes({ width, height, viewBox: `${x} ${y} ${width} ${height}` })}>`,
    `<rect${attributes({ x, y, width, height, fill: backgroundColor })}/>`,
    ...elements.map((element) => {
      const opacity = Math.max(0, Math.min(1, element.opacity ?? 1));
      const content = elementToSvg(element, theme);
      return opacity < 1 ? `<g opacity="${opacity}">${content}</g>` : content;
    }),
    `</svg>`
  ].join("\n");
}
