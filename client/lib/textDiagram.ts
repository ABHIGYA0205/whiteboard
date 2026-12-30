import { wrapShapeText } from "@/components/Canvas/drawingUtils";
import type { WhiteboardElement } from "@shared/types";
import { newId } from "./id";

export type DiagramLayout = "across" | "down" | "loop";

export type Step = {
  text: string;
  /** Ends with a question mark, so it is drawn as a decision. */
  isQuestion: boolean;
  /** What stands at the arrow that leads here, such as "yes". */
  label?: string;
  /** The other ways out of a decision. The first one goes on in the main line. */
  sides: Step[][];
};

const MAX_STEPS = 40;
const ARROW = /\s*(?:-+>|=+>|→)\s*/;
const INK = { start: "#8b5cf6", step: "#2f80ff", question: "#f5841f", side: "#ec4fa0", end: "#22b573", arrow: "#8d84a8" };

/**
 * Reads steps from plain text. Each line is a step, and arrows separate steps within a line. Directly under a question,
 * lines like "yes: Ship it" and "no: Fix it" are the ways out of it.
 */
export function parseSteps(input: string): Step[] {
  const lines = input.split("\n").map((line) => line.replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, "").trim()).filter(Boolean);
  // A list in a sentence: "cart, payment, delivery".
  const separator = lines.length === 1 && !ARROW.test(lines[0]) ? /\s*,\s*(?:and\s+|then\s+)?|\s+then\s+/i : ARROW;
  const steps: Step[] = [];
  let question: Step | null = null;
  let isMainTaken = false;
  let count = 0;

  for (const line of lines) {
    const way = question && /^([^:]{1,24}):\s*(.+)$/.exec(line);
    const made: Step[] = (way ? way[2] : line).split(separator).map((part) => part.trim()).filter(Boolean)
      .slice(0, Math.max(0, MAX_STEPS - count))
      .map((text) => ({ text: text.slice(0, 90), isQuestion: text.endsWith("?"), sides: [] }));
    if (!made.length) continue;
    count += made.length;

    if (way && question) {
      made[0].label = way[1].trim();
      if (isMainTaken) question.sides.push(made);
      else steps.push(...made);
      isMainTaken = true;
    } else {
      steps.push(...made);
      const last = made[made.length - 1];
      question = last.isQuestion ? last : null;
      isMainTaken = false;
    }
  }
  return steps;
}

type Box = { element: WhiteboardElement; x: number; y: number };

function drawStep(step: Step, x: number, y: number, ink: string): Box {
  const width = step.isQuestion ? 220 : 190;
  const lines = wrapShapeText(step.text, step.isQuestion ? width * 0.62 : width, 16).length;
  const height = step.isQuestion ? Math.max(126, lines * 21 + 84) : Math.max(76, lines * 21 + 34);
  return {
    x, y,
    element: {
      id: newId(), type: step.isQuestion ? "diamond" : "rectangle", x: x - width / 2, y: y - height / 2, width, height,
      text: step.text, fontSize: 16, strokeColor: ink, fillColor: `${ink}38`, strokeWidth: 2, roundness: !step.isQuestion, points: []
    }
  };
}

/** Where the line from the middle of a shape to another point leaves the shape. */
function edgeOf({ element, x, y }: Box, towards: { x: number; y: number }) {
  const dx = towards.x - x;
  const dy = towards.y - y;
  const across = Math.abs(dx) / (element.width / 2);
  const down = Math.abs(dy) / (element.height / 2);
  const share = 1 / (element.type === "diamond" ? across + down : Math.max(across, down));
  return { x: x + dx * share, y: y + dy * share };
}

function link(from: Box, to: Box, label?: string): WhiteboardElement[] {
  const start = edgeOf(from, to);
  const end = edgeOf(to, from);
  const arrow: WhiteboardElement = {
    id: newId(), type: "arrow", x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y,
    strokeColor: INK.arrow, strokeWidth: 2, points: [],
    startBinding: { elementId: from.element.id }, endBinding: { elementId: to.element.id }
  };
  if (!label) return [arrow];
  const width = label.length * 8.6;
  const isLevel = Math.abs(end.x - start.x) > Math.abs(end.y - start.y);
  return [arrow, {
    id: newId(), type: "text", text: label, fontSize: 15, width, height: 18, strokeColor: INK.arrow, strokeWidth: 1, points: [],
    x: (start.x + end.x) / 2 + (isLevel ? -width / 2 : 9),
    y: (start.y + end.y) / 2 - (isLevel ? 25 : 9)
  }];
}

/** Draws the steps as shapes and arrows that can be edited like everything else on the board. */
export function drawDiagram(input: string, layout: DiagramLayout, originX = 0, originY = 0): WhiteboardElement[] {
  const steps = parseSteps(input);
  const isLoop = layout === "loop" && steps.length > 2;
  const radius = isLoop ? Math.max(180, 270 / (2 * Math.sin(Math.PI / steps.length))) : 0;
  // A long row without decisions goes back and forth, so it stays readable.
  const perRow = layout === "across" && steps.length > 6 && steps.every(({ sides }) => !sides.length) ? 5 : Infinity;
  const elements: WhiteboardElement[] = [];

  const boxes = steps.map((step, index) => {
    const turn = -Math.PI / 2 + (index / steps.length) * Math.PI * 2;
    const row = Math.floor(index / perRow) || 0;
    const column = index - (row && row * perRow);
    const [x, y] = isLoop ? [radius * 1.25 * Math.cos(turn), radius * Math.sin(turn)]
      : layout === "down" ? [0, index * 165]
      : [(row % 2 ? perRow - 1 - column : column) * 270, row * 180];
    const isLast = index === steps.length - 1 && !isLoop;
    const box = drawStep(step, x, y, step.isQuestion ? INK.question : index === 0 ? INK.start : isLast ? INK.end : INK.step);

    step.sides.forEach((side, sideIndex) => {
      const direction = sideIndex % 2 ? -1 : 1;
      const shift = Math.floor(sideIndex / 2) * 200;
      let previous = box;
      side.forEach((sideStep, position) => {
        const distance = position + 1;
        const next = isLoop
          ? drawStep(sideStep, x + Math.cos(turn) * 280 * distance + sideIndex * 90, y + Math.sin(turn) * 190 * distance + sideIndex * 90, INK.side)
          : layout === "down"
            ? drawStep(sideStep, x + direction * 290 * distance, y + shift, INK.side)
            : drawStep(sideStep, x + shift, y + direction * 170 * distance, INK.side);
        elements.push(next.element, ...link(previous, next, sideStep.label));
        previous = next;
      });
    });
    return box;
  });

  boxes.forEach((box, index) => {
    elements.push(box.element);
    if (index > 0) elements.push(...link(boxes[index - 1], box, steps[index].label));
  });
  if (isLoop) elements.push(...link(boxes[boxes.length - 1], boxes[0]));

  const left = Math.min(...boxes.map(({ element }) => element.x), ...elements.map(({ x, width }) => Math.min(x, x + width)));
  const top = Math.min(...elements.map(({ y, height }) => Math.min(y, y + height)));
  return elements.map((element) => ({ ...element, x: element.x - left + originX, y: element.y - top + originY }));
}
