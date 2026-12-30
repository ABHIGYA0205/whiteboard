import type {
  ElementType,
  Point,
  WhiteboardElement
} from "@shared/types";
import { resolveImageUrl } from "@/lib/api";
import { newId } from "@/lib/id";
import { sketchInkColor } from "@/lib/sketchInk";
import type { Guide } from "@/lib/snapping";
import { isRough, tracePencil, traceRough } from "./strokePath";
import { BOARD_TEXT_FONT, NOTE_FONT, textMeasurer, wrapText } from "./textLayout";

const HANDLE_SIZE = 6;

// Module-level cache so loaded images persist across render cycles
const imageCache = new Map<string, HTMLImageElement>();

export type ResizeHandle =
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right";

export type Bounds = { x: number; y: number; width: number; height: number };

const TEXT_TYPES = new Set<ElementType>(["text", "sticky", "rectangle", "diamond", "circle", "ellipse"]);

/** Whether double-click or Enter opens the text editor on this element. */
export function canHoldText(element: WhiteboardElement) {
  return TEXT_TYPES.has(element.type);
}

/** The element drawn on top at this point. */
export function topElementAt(point: Point, elements: WhiteboardElement[]): WhiteboardElement | undefined {
  for (let index = elements.length - 1; index >= 0; index--) {
    if (hitTestElement(point, elements[index])) return elements[index];
  }
  return undefined;
}

// A stroke's width and height fields only span its first and last sample. A closed loop has almost
// none, so the box has to come from the samples. Point arrays are never mutated, so cache by array.
const strokeBounds = new WeakMap<Point[], Bounds>();

function getStrokeBounds(points: Point[]): Bounds {
  let bounds = strokeBounds.get(points);
  if (!bounds) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const { x, y } of points) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    bounds = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
    strokeBounds.set(points, bounds);
  }
  return bounds;
}

/** The empty board. Keep it in step with --canvas-bg in globals.css. */
export const BOARD_BACKGROUND = { dark: "#0e0b18", light: "#faf9ff" } as const;

export function getNormalizedBounds(element: WhiteboardElement): Bounds {
  if (element.type === "pencil" && element.points?.length) return getStrokeBounds(element.points);

  const x = element.width >= 0 ? element.x : element.x + element.width;
  const y = element.height >= 0 ? element.y : element.y + element.height;
  let width = Math.abs(element.width);
  let height = Math.abs(element.height);

  if (element.type === "text") {
    const fontSize = element.fontSize || 24;
    const lines = (element.text || " ").split("\n");
    const maxLineLen = lines.reduce((max, l) => Math.max(max, l.length), 0);
    width = Math.max(width, maxLineLen * (fontSize * 0.62), 60);
    height = Math.max(height, lines.length * (fontSize * 1.25), fontSize);
  }

  if (element.type === "sticky" && element.text) {
    const fontSize = element.fontSize || 18;
    const padding = 16;
    const maxWidth = Math.max(width - padding * 2, 80);
    const lineHeight = fontSize * 1.35;
    const paragraphs = element.text.split("\n");
    let totalLines = 0;
    for (const para of paragraphs) {
      const charPerLine = Math.max(Math.floor(maxWidth / (fontSize * 0.55)), 1);
      totalLines += Math.max(Math.ceil((para.length || 1) / charPerLine), 1);
    }
    const neededHeight = padding * 2 + totalLines * lineHeight + 16;
    height = Math.max(height, neededHeight);
  }

  return { x, y, width, height };
}

export function createElement(
  type: ElementType,
  start: Point,
  color: string,
  strokeWidth: number,
  fillColor: string = "transparent",
  options?: {
    strokeStyle?: "solid" | "dashed" | "dotted";
    fillStyle?: "transparent" | "semi" | "solid";
    roughness?: number;
    roundness?: boolean;
    opacity?: number;
  }
): WhiteboardElement {
  const isSticky = type === "sticky";
  return {
    id: newId(),
    type,
    x: start.x,
    y: start.y,
    width: isSticky ? 200 : 0,
    height: isSticky ? 200 : 0,
    strokeColor: isSticky ? "#ca8a04" : color,
    fillColor: isSticky ? "#fef08a" : fillColor,
    strokeWidth: isSticky ? 1 : strokeWidth,
    strokeStyle: options?.strokeStyle || "solid",
    fillStyle: options?.fillStyle || (fillColor !== "transparent" ? "solid" : "transparent"),
    roughness: options?.roughness ?? 0,
    roundness: options?.roundness ?? false,
    opacity: options?.opacity ?? 1,
    points: type === "pencil" ? [start] : [],
    ...(type === "text" || isSticky ? { text: "", fontSize: isSticky ? 18 : 24 } : {})
  };
}

/** Text in a shape has the color of its outline. On a solid fill that can be unreadable, so there it is dark or white. */
export function getLabelColor(element: WhiteboardElement, theme: "dark" | "light"): string {
  const fill = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(element.fillColor ?? "");
  if (!fill || element.fillStyle === "semi") return getContrastStrokeColor(element.strokeColor, theme);
  const [red, green, blue] = fill.slice(1).map((part) => parseInt(part, 16));
  return (red * 299 + green * 587 + blue * 114) / 1000 >= 140 ? "#1c1042" : "#ffffff";
}

export function updateElementDraft(
  element: WhiteboardElement,
  point: Point,
  strokePoints: Point[] = [point]
): WhiteboardElement {
  return {
    ...element,
    ...(element.type === "pencil" ? { points: [...element.points, ...strokePoints] } : {}),
    width: point.x - element.x,
    height: point.y - element.y
  };
}

export function getContrastStrokeColor(color: string, theme: "dark" | "light" = "dark"): string {
  if (!color) return theme === "light" ? "#1e293b" : "#ececf1";
  const normalized = color.toLowerCase().trim();
  if (theme === "light") {
    // If color is very light on light canvas background, map to dark slate for high contrast
    if (
      normalized === "#ececf1" ||
      normalized === "#ffffff" ||
      normalized === "#fff" ||
      normalized === "#f1f5f9" ||
      normalized === "#f8fafc" ||
      normalized === "white"
    ) {
      return "#1e293b";
    }
  } else {
    // If color is very dark on dark canvas background, map to light grey
    if (
      normalized === "#1e293b" ||
      normalized === "#0f172a" ||
      normalized === "#000000" ||
      normalized === "#000" ||
      normalized === "#18181b" ||
      normalized === "black"
    ) {
      return "#ececf1";
    }
  }
  return color;
}

export function drawElement(
  context: CanvasRenderingContext2D,
  element: WhiteboardElement,
  isSelected: boolean,
  showSelection: boolean,
  theme: "dark" | "light" = "dark",
  { hideText = false, zoom = 1 }: { hideText?: boolean; zoom?: number } = {}
) {
  const effectiveStrokeColor = getContrastStrokeColor(element.strokeColor, theme);
  context.save();

  if (typeof element.opacity === "number") {
    context.globalAlpha = Math.max(0, Math.min(1, element.opacity));
  }

  context.lineWidth = element.strokeWidth;
  context.strokeStyle = effectiveStrokeColor;
  context.lineCap = "round";
  context.lineJoin = "round";

  if (element.strokeStyle === "dashed") {
    context.setLineDash([element.strokeWidth * 4 + 2, element.strokeWidth * 3 + 2]);
  } else if (element.strokeStyle === "dotted") {
    context.setLineDash([element.strokeWidth, element.strokeWidth * 2 + 2]);
  } else {
    context.setLineDash([]);
  }

  const hasFill = element.fillColor && element.fillColor !== "transparent";
  const bounds = getNormalizedBounds(element);

  const strokeOutline = () => {
    if (isRough(element)) {
      context.beginPath();
      traceRough(context, element, bounds);
    }
    context.stroke();
  };

  const applyFill = (pathCallback?: () => void) => {
    if (!hasFill) return;
    context.save();
    if (element.fillStyle === "semi") {
      context.globalAlpha = (context.globalAlpha || 1) * 0.35;
    }
    context.fillStyle = element.fillColor!;
    if (pathCallback) {
      pathCallback();
    } else {
      context.fill();
    }
    context.restore();
  };

  if (element.type === "pencil") {
    context.beginPath();
    tracePencil(context, element.points);
    context.stroke();
  }

  if (element.type === "rectangle") {
    const isRounded = Boolean(element.roundness);
    const radius = isRounded ? Math.min(16, bounds.width / 4, bounds.height / 4) : 0;

    context.beginPath();
    if (radius > 0 && typeof context.roundRect === "function") {
      context.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, radius);
    } else {
      context.rect(bounds.x, bounds.y, bounds.width, bounds.height);
    }

    if (hasFill) {
      applyFill();
    }
    strokeOutline();

    if (!hideText && element.text) {
      drawShapeText(context, element.text, bounds, getLabelColor(element, theme), element.fontSize || 16);
    }
  }

  if (element.type === "diamond") {
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    context.beginPath();
    context.moveTo(cx, bounds.y);
    context.lineTo(bounds.x + bounds.width, cy);
    context.lineTo(cx, bounds.y + bounds.height);
    context.lineTo(bounds.x, cy);
    context.closePath();

    if (hasFill) {
      applyFill();
    }
    strokeOutline();

    if (!hideText && element.text) {
      drawShapeText(context, element.text, bounds, getLabelColor(element, theme), element.fontSize || 16);
    }
  }

  if (element.type === "circle" || element.type === "ellipse") {
    context.beginPath();
    context.ellipse(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
      Math.max(bounds.width / 2, 1),
      Math.max(bounds.height / 2, 1),
      0,
      0,
      Math.PI * 2
    );
    if (hasFill) {
      applyFill();
    }
    strokeOutline();
    if (!hideText && element.text) {
      drawShapeText(context, element.text, bounds, getLabelColor(element, theme), element.fontSize || 16);
    }
  }

  if (element.type === "line" || element.type === "arrow") {
    context.beginPath();
    context.moveTo(element.x, element.y);
    context.lineTo(element.x + element.width, element.y + element.height);
    strokeOutline();

    if (element.type === "arrow") {
      drawArrowHead(
        context,
        { x: element.x, y: element.y },
        { x: element.x + element.width, y: element.y + element.height },
        effectiveStrokeColor,
        element.strokeWidth
      );
    }
  }

  if (element.type === "text" && !hideText) {
    context.font = `${element.fontSize || 24}px ${BOARD_TEXT_FONT}`;
    context.fillStyle = effectiveStrokeColor; // text uses strokeColor for the actual text color
    context.textBaseline = "top";
    
    // Split multiline text if any
    const lines = (element.text || "").split("\n");
    const lineHeight = (element.fontSize || 24) * 1.2;
    lines.forEach((line, index) => {
      context.fillText(line, bounds.x, bounds.y + index * lineHeight);
    });
  }

  if (element.type === "sticky") {
    const radius = 8;
    const noteBg = element.fillColor && element.fillColor !== "transparent" ? element.fillColor : "#fef08a";
    context.save();
    context.shadowColor = "rgba(0, 0, 0, 0.25)";
    context.shadowBlur = 10;
    context.shadowOffsetY = 4;
    context.fillStyle = noteBg;
    context.beginPath();
    context.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, radius);
    context.fill();
    context.restore();

    context.strokeStyle = element.strokeColor || "rgba(0, 0, 0, 0.1)";
    context.lineWidth = 1;
    context.beginPath();
    context.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, radius);
    context.stroke();

    if (!hideText && element.text) {
      context.save();
      context.beginPath();
      context.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, radius);
      context.clip();

      const fontSize = element.fontSize || 18;
      const lineHeight = fontSize * 1.3;
      const padding = 16;
      context.font = `${fontSize}px ${NOTE_FONT}`;
      context.fillStyle = "#1e293b";
      context.textBaseline = "top";
      wrapText(element.text, bounds.width - padding * 2, (line) => context.measureText(line).width)
        .forEach((line, index) => context.fillText(line, bounds.x + padding, bounds.y + padding + index * lineHeight));
      context.restore();
    }
  }

  if (element.type === "image") {
    if (!element.imageUrl) {
      context.save();
      context.fillStyle = theme === "light" ? "rgba(239, 68, 68, 0.05)" : "rgba(239, 68, 68, 0.1)";
      context.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
      context.strokeStyle = "rgba(239, 68, 68, 0.35)";
      context.lineWidth = 1.5;
      context.setLineDash([4, 4]);
      context.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
      context.setLineDash([]);
      context.fillStyle = theme === "light" ? "#dc2626" : "#fca5a5";
      context.font = "12px sans-serif";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText("Image unavailable", bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      context.restore();
    } else {
      const resolvedUrl = resolveImageUrl(element.imageUrl);
      const cached = imageCache.get(resolvedUrl);
      if (cached && cached.complete && cached.naturalWidth > 0 && cached.naturalHeight > 0) {
        try {
          context.drawImage(cached, bounds.x, bounds.y, bounds.width, bounds.height);
        } catch {
          // Fallback gracefully if image enters broken state during rendering
          context.save();
          context.fillStyle = theme === "light" ? "rgba(0, 0, 0, 0.04)" : "rgba(255, 255, 255, 0.04)";
          context.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
          context.strokeStyle = "rgba(239, 68, 68, 0.4)";
          context.lineWidth = 1.5;
          context.setLineDash([4, 4]);
          context.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
          context.setLineDash([]);
          context.restore();
        }
      } else if (cached && cached.complete && (cached.naturalWidth === 0 || cached.naturalHeight === 0)) {
        // Image failed to load or is in broken state
        context.save();
        context.fillStyle = theme === "light" ? "rgba(239, 68, 68, 0.05)" : "rgba(239, 68, 68, 0.1)";
        context.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
        context.strokeStyle = "rgba(239, 68, 68, 0.35)";
        context.lineWidth = 1.5;
        context.setLineDash([4, 4]);
        context.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
        context.setLineDash([]);
        context.fillStyle = theme === "light" ? "#dc2626" : "#fca5a5";
        context.font = "12px sans-serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText("Image unavailable", bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
        context.restore();
      } else if (!cached) {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.src = resolvedUrl;
        imageCache.set(resolvedUrl, img);
        img.onload = () => {
          window.dispatchEvent(new CustomEvent("image-loaded"));
        };
        img.onerror = () => {
          // Retry once without crossOrigin in case CORS headers are absent
          if (img.crossOrigin) {
            const retryImg = new Image();
            retryImg.src = resolvedUrl;
            imageCache.set(resolvedUrl, retryImg);
            retryImg.onload = () => {
              window.dispatchEvent(new CustomEvent("image-loaded"));
            };
            retryImg.onerror = () => {
              window.dispatchEvent(new CustomEvent("image-loaded"));
            };
            return;
          }
          window.dispatchEvent(new CustomEvent("image-loaded"));
        };

        // Loading skeleton
        context.save();
        context.fillStyle = theme === "light" ? "rgba(0, 0, 0, 0.04)" : "rgba(255, 255, 255, 0.04)";
        context.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
        context.strokeStyle = theme === "light" ? "rgba(0, 0, 0, 0.1)" : "rgba(255, 255, 255, 0.1)";
        context.lineWidth = 1;
        context.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
        context.restore();
      } else {
        // Still loading
        context.save();
        context.fillStyle = theme === "light" ? "rgba(0, 0, 0, 0.04)" : "rgba(255, 255, 255, 0.04)";
        context.fillRect(bounds.x, bounds.y, bounds.width, bounds.height);
        context.strokeStyle = theme === "light" ? "rgba(0, 0, 0, 0.1)" : "rgba(255, 255, 255, 0.1)";
        context.lineWidth = 1;
        context.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
        context.restore();
      }
    }
  }

  context.restore();
  if (isSelected && showSelection) drawSelectionOutline(context, bounds, zoom, theme);
}

export function hitTestElement(
  point: Point,
  element: WhiteboardElement
): boolean {
  const bounds = getNormalizedBounds(element);
  const pad = 10;

  if (
    element.type === "rectangle" ||
    element.type === "diamond" ||
    element.type === "circle" ||
    element.type === "ellipse" ||
    element.type === "text" ||
    element.type === "image" ||
    element.type === "sticky"
  ) {
    return (
      point.x >= bounds.x - pad &&
      point.x <= bounds.x + bounds.width + pad &&
      point.y >= bounds.y - pad &&
      point.y <= bounds.y + bounds.height + pad
    );
  }

  if (element.type === "line" || element.type === "arrow") {
    return distanceToSegment(
      point,
      { x: element.x, y: element.y },
      { x: element.x + element.width, y: element.y + element.height }
    ) < 16;
  }

  if (element.type === "pencil") {
    const threshold = 16;
    if (point.x < bounds.x - threshold || point.x > bounds.x + bounds.width + threshold ||
        point.y < bounds.y - threshold || point.y > bounds.y + bounds.height + threshold) return false;
    return element.points.some((p1, i) => {
      const p2 = element.points[i + 1];
      if (!p2) {
        return Math.hypot(p1.x - point.x, p1.y - point.y) < threshold;
      }
      return distanceToSegment(point, p1, p2) < threshold;
    });
  }

  return false;
}

export function getResizeHandleAtPoint(
  point: Point,
  element: WhiteboardElement,
  zoom = 1
): ResizeHandle | null {
  return getBoundingBoxResizeHandleAtPoint(point, getNormalizedBounds(element), zoom);
}

export function translateElement(
  element: WhiteboardElement,
  deltaX: number,
  deltaY: number
): WhiteboardElement {
  return {
    ...element,
    x: element.x + deltaX,
    y: element.y + deltaY,
    points:
      element.type === "pencil"
        ? element.points.map((point) => ({
            x: point.x + deltaX,
            y: point.y + deltaY
          }))
        : element.points
  };
}

/** Moves elements. A line attached to one of them follows with the attached end. */
export function moveElements(
  elements: WhiteboardElement[],
  ids: ReadonlySet<string>,
  deltaX: number,
  deltaY: number
): WhiteboardElement[] {
  return elements.map((element) => {
    if (ids.has(element.id)) return translateElement(element, deltaX, deltaY);
    if (element.type !== "arrow" && element.type !== "line") return element;
    const startMoved = element.startBinding && ids.has(element.startBinding.elementId);
    const endMoved = element.endBinding && ids.has(element.endBinding.elementId);
    if (startMoved && endMoved) return translateElement(element, deltaX, deltaY);
    if (startMoved) {
      return {
        ...element,
        x: element.x + deltaX,
        y: element.y + deltaY,
        width: element.width - deltaX,
        height: element.height - deltaY
      };
    }
    if (endMoved) return { ...element, width: element.width + deltaX, height: element.height + deltaY };
    return element;
  });
}

export function resizeElement(
  element: WhiteboardElement,
  handle: ResizeHandle,
  point: Point
): WhiteboardElement {
  const bounds = getNormalizedBounds(element);
  let nextLeft = bounds.x;
  let nextTop = bounds.y;
  let nextRight = bounds.x + bounds.width;
  let nextBottom = bounds.y + bounds.height;
  // Something already thinner than the minimum, such as a level line, keeps its thickness.
  const minWidth = Math.min(15, bounds.width);
  const minHeight = Math.min(15, bounds.height);

  if (handle.includes("left")) {
    nextLeft = Math.min(point.x, nextRight - minWidth);
  }

  if (handle.includes("right")) {
    nextRight = Math.max(point.x, nextLeft + minWidth);
  }

  if (handle.includes("top")) {
    nextTop = Math.min(point.y, nextBottom - minHeight);
  }

  if (handle.includes("bottom")) {
    nextBottom = Math.max(point.y, nextTop + minHeight);
  }

  const finalWidth = nextRight - nextLeft;
  const finalHeight = nextBottom - nextTop;
  // The sign of a line's width and height is its direction, so an arrow keeps pointing the same way.
  const isLine = element.type === "line" || element.type === "arrow";
  const flipX = isLine && element.width < 0;
  const flipY = isLine && element.height < 0;

  let fontSize = element.fontSize;
  if (element.type === "text") {
    const prevHeight = bounds.height || (element.fontSize || 24);
    const scale = finalHeight / prevHeight;
    fontSize = Math.max(10, Math.min(160, Math.round((element.fontSize || 24) * scale)));
  }

  return {
    ...element,
    x: flipX ? nextRight : nextLeft,
    y: flipY ? nextBottom : nextTop,
    width: flipX ? -finalWidth : finalWidth,
    height: flipY ? -finalHeight : finalHeight,
    ...(element.type === "text" ? { fontSize } : {}),
    points:
      element.type === "pencil"
        ? scalePencilPoints(element.points, bounds, {
            x: nextLeft,
            y: nextTop,
            width: finalWidth,
            height: finalHeight
          })
        : element.points
  };
}

function scalePencilPoints(
  points: Point[],
  previous: { x: number; y: number; width: number; height: number },
  next: { x: number; y: number; width: number; height: number }
) {
  const safeWidth = previous.width || 1;
  const safeHeight = previous.height || 1;

  return points.map((point) => ({
    x: next.x + ((point.x - previous.x) / safeWidth) * (next.width || 1),
    y: next.y + ((point.y - previous.y) / safeHeight) * (next.height || 1)
  }));
}

function distanceToSegment(point: Point, start: Point, end: Point) {
  const lengthSquared =
    (end.x - start.x) * (end.x - start.x) +
    (end.y - start.y) * (end.y - start.y);

  if (lengthSquared === 0) {
    return Math.hypot(point.x - start.x, point.y - start.y);
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point.x - start.x) * (end.x - start.x) +
        (point.y - start.y) * (end.y - start.y)) /
        lengthSquared
    )
  );

  const projection = {
    x: start.x + t * (end.x - start.x),
    y: start.y + t * (end.y - start.y)
  };

  return Math.hypot(point.x - projection.x, point.y - projection.y);
}

function drawArrowHead(
  context: CanvasRenderingContext2D,
  start: Point,
  end: Point,
  color: string,
  strokeWidth: number
) {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const size = Math.max(10, strokeWidth * 4);

  context.save();
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(end.x, end.y);
  context.lineTo(
    end.x - size * Math.cos(angle - Math.PI / 6),
    end.y - size * Math.sin(angle - Math.PI / 6)
  );
  context.lineTo(
    end.x - size * Math.cos(angle + Math.PI / 6),
    end.y - size * Math.sin(angle + Math.PI / 6)
  );
  context.closePath();
  context.fill();
  context.restore();
}

/** The lines of a shape's label, wrapped between words. A label is short, so a split word looks broken. */
export function wrapShapeText(text: string, width: number, fontSize: number) {
  return wrapText(text, Math.max(width - 16, fontSize), textMeasurer(`600 ${fontSize}px ${NOTE_FONT}`, fontSize), false);
}

export function drawShapeText(
  context: CanvasRenderingContext2D,
  text: string,
  bounds: { x: number; y: number; width: number; height: number },
  color: string,
  fontSize: number = 16
) {
  context.save();
  context.font = `600 ${fontSize}px ${NOTE_FONT}`;
  context.fillStyle = color;
  context.textAlign = "center";
  context.textBaseline = "middle";

  const lines = wrapShapeText(text, bounds.width, fontSize);
  const lineHeight = fontSize * 1.3;
  const startY = bounds.y + bounds.height / 2 - ((lines.length - 1) * lineHeight) / 2;

  lines.forEach((line, index) => {
    context.fillText(line, bounds.x + bounds.width / 2, startY + index * lineHeight);
  });
  context.restore();
}

// Browsers return an empty image for a canvas past these sizes.
const MAX_EXPORT_SIDE = 8192;
const MAX_EXPORT_AREA = 32_000_000;

/**
 * Renders elements to a PNG data URL at twice their size, or less for a very large board.
 * An image from a site without CORS headers cannot be exported: it is left out, and reported.
 */
export function exportSelectionToImage(
  elements: WhiteboardElement[],
  theme: "dark" | "light",
  backgroundColor: string
): { dataUrl: string; omittedImages: boolean } | null {
  const bounds = getCombinedBounds(elements);
  if (!bounds) return null;

  const padding = 24;
  const width = bounds.width + padding * 2;
  const height = bounds.height + padding * 2;
  const scale = Math.min(2, MAX_EXPORT_SIDE / width, MAX_EXPORT_SIDE / height, Math.sqrt(MAX_EXPORT_AREA / (width * height)));

  const render = (items: WhiteboardElement[]) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create an image.");
    context.fillStyle = backgroundColor;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.translate(padding - bounds.x, padding - bounds.y);
    for (const element of items) drawElement(context, element, false, false, theme);
    return canvas.toDataURL("image/png");
  };

  try {
    return { dataUrl: render(elements), omittedImages: false };
  } catch {
    try {
      return { dataUrl: render(elements.filter((element) => element.type !== "image")), omittedImages: true };
    } catch {
      return null;
    }
  }
}

/**
 * Exports whiteboard elements as a visible, scaled sketch formatted for AI conditioning.
 * - Paints a #ffffff background
 * - Draws each element with sketchInkColor(el.strokeColor) and theme "light"
 * - Scales drawing so the long edge of the PNG is exactly 768 px, 24 px padding
 * - Keeps strokes at least 3 px wide in the output
 * - Adds white padding on the short axis if bounding box is more extreme than 2:1
 * - Retries without image elements if toDataURL throws (tainted canvas), then returns null
 */
export function exportSketchForAi(
  elements: WhiteboardElement[]
): { dataUrl: string; width: number; height: number } | null {
  if (!elements || elements.length === 0) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const bounds = getNormalizedBounds(el);
    if (el.type === "pencil" && el.points && el.points.length > 0) {
      for (const pt of el.points) {
        minX = Math.min(minX, pt.x);
        minY = Math.min(minY, pt.y);
        maxX = Math.max(maxX, pt.x);
        maxY = Math.max(maxY, pt.y);
      }
    } else {
      minX = Math.min(minX, bounds.x);
      minY = Math.min(minY, bounds.y);
      maxX = Math.max(maxX, bounds.x + bounds.width);
      maxY = Math.max(maxY, bounds.y + bounds.height);
    }
  }

  if (minX === Infinity || maxX === -Infinity) return null;

  let boxW = maxX - minX;
  let boxH = maxY - minY;
  if (boxW <= 0 || boxH <= 0) return null;

  // If the bounding box is more extreme than 2:1, add white padding on the short axis until it is 2:1
  if (boxW / boxH > 2) {
    const targetH = boxW / 2;
    const diff = targetH - boxH;
    minY -= diff / 2;
    maxY += diff / 2;
    boxH = targetH;
  } else if (boxH / boxW > 2) {
    const targetW = boxH / 2;
    const diff = targetW - boxW;
    minX -= diff / 2;
    maxX += diff / 2;
    boxW = targetW;
  }

  const padding = 24;
  let outW = 768;
  let outH = 768;
  let scale = 1;

  if (boxW >= boxH) {
    outW = 768;
    const innerW = outW - padding * 2; // 720
    scale = innerW / boxW;
    outH = Math.round(boxH * scale + padding * 2);
  } else {
    outH = 768;
    const innerH = outH - padding * 2; // 720
    scale = innerH / boxH;
    outW = Math.round(boxW * scale + padding * 2);
  }

  const render = (items: WhiteboardElement[]): string => {
    const offscreen = document.createElement("canvas");
    offscreen.width = outW;
    offscreen.height = outH;
    const ctx = offscreen.getContext("2d");
    if (!ctx) throw new Error("Could not create canvas context");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.translate(padding, padding);
    ctx.scale(scale, scale);
    ctx.translate(-minX, -minY);

    for (const el of items) {
      const rawStrokeWidth = el.strokeWidth || 1;
      const minStrokeInModelCoords = 3 / scale;
      const effectiveStrokeWidth = Math.max(rawStrokeWidth, minStrokeInModelCoords);

      const modifiedEl: WhiteboardElement = {
        ...el,
        strokeColor: sketchInkColor(el.strokeColor),
        strokeWidth: effectiveStrokeWidth
      };

      drawElement(ctx, modifiedEl, false, false, "light");
    }

    ctx.restore();
    return offscreen.toDataURL("image/png");
  };

  try {
    const dataUrl = render(elements);
    return { dataUrl, width: outW, height: outH };
  } catch {
    try {
      const nonImageElements = elements.filter((el) => el.type !== "image");
      const dataUrl = render(nonImageElements);
      return { dataUrl, width: outW, height: outH };
    } catch {
      return null;
    }
  }
}

export function getCombinedBounds(elements: WhiteboardElement[]): { x: number; y: number; width: number; height: number } | null {
  if (elements.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const b = getNormalizedBounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }

  if (minX === Infinity) return null;

  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY)
  };
}

function getBoundingBoxResizeHandles(bounds: { x: number; y: number; width: number; height: number }) {
  return [
    { id: "top-left" as const, x: bounds.x, y: bounds.y },
    { id: "top-right" as const, x: bounds.x + bounds.width, y: bounds.y },
    { id: "bottom-left" as const, x: bounds.x, y: bounds.y + bounds.height },
    { id: "bottom-right" as const, x: bounds.x + bounds.width, y: bounds.y + bounds.height }
  ];
}

export function getBoundingBoxResizeHandleAtPoint(
  point: Point,
  bounds: { x: number; y: number; width: number; height: number },
  zoom = 1
): ResizeHandle | null {
  // On something as small as a dot the handles would cover it, and it could not be moved.
  if (bounds.width * zoom < 8 && bounds.height * zoom < 8) return null;
  const radius = 11 / zoom;
  const handles = getBoundingBoxResizeHandles(bounds)
    .map(({ id, x, y }) => ({ id, distance: Math.hypot(point.x - x, point.y - y) }))
    .filter(({ distance }) => distance <= radius)
    .sort((a, b) => a.distance - b.distance);
  return handles[0]?.id ?? null;
}

export function elementIntersectsBox(
  element: WhiteboardElement,
  box: { x: number; y: number; width: number; height: number }
): boolean {
  const bounds = getNormalizedBounds(element);
  // Inclusive, because a level line or a dot has no height of its own.
  return (
    bounds.x <= box.x + box.width &&
    bounds.x + bounds.width >= box.x &&
    bounds.y <= box.y + box.height &&
    bounds.y + bounds.height >= box.y
  );
}

/** Whether any ink of the element can appear in the box, counting stroke width, arrowhead and shadow. */
export function isElementVisible(element: WhiteboardElement, box: Bounds): boolean {
  const margin = 24 + element.strokeWidth * 4;
  return elementIntersectsBox(element, {
    x: box.x - margin,
    y: box.y - margin,
    width: box.width + margin * 2,
    height: box.height + margin * 2
  });
}

export function resizeElementsGroup(
  initialElements: WhiteboardElement[],
  initialBounds: { x: number; y: number; width: number; height: number },
  handle: ResizeHandle,
  point: Point
): WhiteboardElement[] {
  let nextLeft = initialBounds.x;
  let nextTop = initialBounds.y;
  let nextRight = initialBounds.x + initialBounds.width;
  let nextBottom = initialBounds.y + initialBounds.height;

  if (handle.includes("left")) {
    nextLeft = Math.min(point.x, nextRight - 20);
  }
  if (handle.includes("right")) {
    nextRight = Math.max(point.x, nextLeft + 20);
  }
  if (handle.includes("top")) {
    nextTop = Math.min(point.y, nextBottom - 20);
  }
  if (handle.includes("bottom")) {
    nextBottom = Math.max(point.y, nextTop + 20);
  }

  const newWidth = Math.max(20, nextRight - nextLeft);
  const newHeight = Math.max(20, nextBottom - nextTop);
  const oldWidth = Math.max(1, initialBounds.width);
  const oldHeight = Math.max(1, initialBounds.height);

  const scaleX = newWidth / oldWidth;
  const scaleY = newHeight / oldHeight;

  return initialElements.map((el) => {
    const relX = el.x - initialBounds.x;
    const relY = el.y - initialBounds.y;

    const newX = nextLeft + relX * scaleX;
    const newY = nextTop + relY * scaleY;
    const elWidth = el.width * scaleX;
    const elHeight = el.height * scaleY;

    let fontSize = el.fontSize;
    if (el.type === "text" || el.type === "sticky") {
      fontSize = Math.max(10, Math.min(160, Math.round((el.fontSize || 24) * Math.min(scaleX, scaleY))));
    }

    const points =
      el.type === "pencil"
        ? el.points.map((p) => ({
            x: nextLeft + (p.x - initialBounds.x) * scaleX,
            y: nextTop + (p.y - initialBounds.y) * scaleY
          }))
        : el.points;

    return {
      ...el,
      x: newX,
      y: newY,
      width: elWidth,
      height: elHeight,
      ...(fontSize ? { fontSize } : {}),
      points
    };
  });
}

function drawSelectionOutline(
  context: CanvasRenderingContext2D,
  bounds: { x: number; y: number; width: number; height: number },
  zoom: number,
  theme: "dark" | "light"
) {
  const size = HANDLE_SIZE / zoom;
  context.save();
  context.lineWidth = 1 / zoom;
  context.strokeStyle = theme === "light" ? "#6656c6" : "#a59af2";
  context.fillStyle = theme === "light" ? "#ffffff" : "#161423";
  context.setLineDash([]);
  context.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
  for (const { x, y } of getBoundingBoxResizeHandles(bounds)) {
    context.beginPath();
    context.roundRect(x - size / 2, y - size / 2, size, size, 1.5 / zoom);
    context.fill();
    context.stroke();
  }
  context.restore();
}

export function drawMultiSelectionBox(
  context: CanvasRenderingContext2D,
  elements: WhiteboardElement[],
  zoom = 1,
  theme: "dark" | "light" = "dark"
) {
  const bounds = getCombinedBounds(elements);
  if (elements.length > 1 && bounds) drawSelectionOutline(context, bounds, zoom, theme);
}

export function drawAlignmentGuides(context: CanvasRenderingContext2D, guides: Guide[], zoom = 1, theme: "dark" | "light" = "dark") {
  if (!guides.length) return;
  context.save();
  context.strokeStyle = theme === "dark" ? "#ff8cc3" : "#d6247f";
  context.lineWidth = 1.5 / zoom;
  context.beginPath();
  for (const { x1, y1, x2, y2, isGap } of guides) {
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    if (!isGap) continue;
    // Equal gaps get a small bar at both ends, like a measurement.
    const [barX, barY] = y1 === y2 ? [0, 5 / zoom] : [5 / zoom, 0];
    for (const [x, y] of [[x1, y1], [x2, y2]]) {
      context.moveTo(x - barX, y - barY);
      context.lineTo(x + barX, y + barY);
    }
  }
  context.stroke();
  context.restore();
}

export function drawMarqueeBox(
  context: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number }
) {
  if (box.width < 1 && box.height < 1) return;
  context.save();
  context.fillStyle = "rgba(59, 130, 246, 0.12)";
  context.strokeStyle = "#3b82f6";
  context.lineWidth = 1.5;
  context.setLineDash([5, 3]);
  context.fillRect(box.x, box.y, box.width, box.height);
  context.strokeRect(box.x, box.y, box.width, box.height);
  context.restore();
}



