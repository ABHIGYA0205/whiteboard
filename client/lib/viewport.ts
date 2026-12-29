import type { CanvasViewport, Point } from "@shared/types";

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 5;

/** Changes the zoom while the board point under `anchor` (in canvas pixels) stays where it is. */
export function zoomAround(viewport: CanvasViewport, zoom: number, anchor: Point): CanvasViewport {
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  const ratio = next / viewport.zoom;
  return {
    zoom: next,
    x: anchor.x - (anchor.x - viewport.x) * ratio,
    y: anchor.y - (anchor.y - viewport.y) * ratio
  };
}

type WheelInput = Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey" | "metaKey" | "shiftKey">;

/**
 * Scrolling moves the board and Ctrl/Cmd + scroll zooms it. Browsers report a trackpad pinch as
 * Ctrl + scroll. The zoom follows the scroll distance, so a pinch is smooth and a wheel notch steps.
 */
export function applyWheel(viewport: CanvasViewport, event: WheelInput, pointer: Point): CanvasViewport {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
  const deltaX = event.deltaX * unit;
  const deltaY = event.deltaY * unit;
  if (event.ctrlKey || event.metaKey) {
    const step = Math.max(-15, Math.min(15, deltaY));
    return zoomAround(viewport, viewport.zoom * Math.exp(-step / 100), pointer);
  }
  const sideways = event.shiftKey && deltaX === 0;
  return {
    ...viewport,
    x: viewport.x - (sideways ? deltaY : deltaX),
    y: viewport.y - (sideways ? 0 : deltaY)
  };
}

/** The size of the drawing area, for actions that are not tied to a pointer event. */
export function canvasSize() {
  const rect = typeof document === "undefined" ? undefined : document.querySelector(".board-canvas")?.getBoundingClientRect();
  return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
}

export function viewportCenter(viewport: CanvasViewport): Point {
  const { width, height } = canvasSize();
  return { x: (width / 2 - viewport.x) / viewport.zoom, y: (height / 2 - viewport.y) / viewport.zoom };
}
