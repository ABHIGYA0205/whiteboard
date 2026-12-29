import type { ElementType, Point, WhiteboardElement } from "./types";

// Limits shared by the client, which stops at them, and the API, which rejects anything past them.
export const MAX_ELEMENT_POINTS = 100_000;
export const MAX_TEXT_LENGTH = 100_000;

const elementTypes = new Set<ElementType>([
  "pencil", "rectangle", "diamond", "circle", "ellipse", "line", "arrow", "text", "image", "sticky"
]);

export function isElementId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256;
}

export function isPoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const { x, y } = value as Point;
  return Number.isFinite(x) && Number.isFinite(y);
}

function isOptionalString(value: unknown, maxLength: number) {
  return value === undefined || (typeof value === "string" && value.length <= maxLength);
}

function isOptionalBinding(value: unknown) {
  return value === undefined || value === null ||
    (typeof value === "object" && isElementId((value as { elementId?: unknown }).elementId));
}

export function isBoardElement(value: unknown): value is WhiteboardElement {
  if (!isPoint(value)) return false;
  const element = value as WhiteboardElement;
  return isElementId(element.id) && elementTypes.has(element.type) &&
    [element.width, element.height, element.strokeWidth].every(Number.isFinite) &&
    typeof element.strokeColor === "string" && element.strokeColor.length > 0 && element.strokeColor.length <= 128 &&
    (element.points === undefined || (Array.isArray(element.points) &&
      element.points.length <= MAX_ELEMENT_POINTS && element.points.every(isPoint))) &&
    [element.strokeStyle, element.fillColor, element.fillStyle].every((field) => isOptionalString(field, 128)) &&
    isOptionalString(element.text, MAX_TEXT_LENGTH) &&
    // An image can be an inline data URL until the API moves it to storage. The body limit covers its size.
    (element.imageUrl === undefined || typeof element.imageUrl === "string") &&
    isOptionalBinding(element.startBinding) && isOptionalBinding(element.endBinding) &&
    [element.roughness, element.opacity, element.fontSize, element.z]
      .every((field) => field === undefined || Number.isFinite(field));
}
