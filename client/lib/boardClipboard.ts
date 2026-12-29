import type { WhiteboardElement } from "@shared/types";
import { isBoardElement } from "@shared/validate";

// Copied elements travel as text on the system clipboard, so they paste into other boards and tabs.
const KIND = "canvasflow/elements";

export function serializeElements(elements: WhiteboardElement[]): string {
  return JSON.stringify({ kind: KIND, elements });
}

/** The elements in the clipboard text, or null when it is any other text. */
export function parseElements(text: string): WhiteboardElement[] | null {
  if (!text.startsWith("{") || !text.includes(KIND)) return null;
  try {
    const data = JSON.parse(text);
    if (data?.kind !== KIND || !Array.isArray(data.elements)) return null;
    const elements = data.elements.filter(isBoardElement)
      .map((element: WhiteboardElement) => ({ ...element, points: element.points ?? [] }));
    return elements.length ? elements : null;
  } catch {
    return null;
  }
}

/** Whether a key press or clipboard event belongs to a text field or a dialog instead of the board. */
export function isOutsideBoard(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null;
  const isField = (node: Element | null) => node instanceof HTMLElement &&
    (/^(INPUT|TEXTAREA|SELECT)$/.test(node.tagName) || node.isContentEditable);
  return isField(element) || isField(document.activeElement) || Boolean(element?.closest('dialog, [role="dialog"]'));
}
