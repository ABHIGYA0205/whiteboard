import type { Point, WhiteboardElement } from "@shared/types";

/** The path commands that a canvas context, a Path2D and the SVG path builder have in common. */
export type PathSink = {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
};

/** Builds the `d` attribute of an SVG path. */
export class SvgPath implements PathSink {
  private parts: string[] = [];
  private add(command: string, ...values: number[]) {
    this.parts.push(command + values.map((value) => Math.round(value * 100) / 100).join(" "));
  }
  moveTo(x: number, y: number) { this.add("M", x, y); }
  lineTo(x: number, y: number) { this.add("L", x, y); }
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number) { this.add("Q", cpx, cpy, x, y); }
  toString() { return this.parts.join(" "); }
}

/** A freehand stroke, curved through the midpoints of its samples. A single tap is a dot. */
export function tracePencil(path: PathSink, points: Point[] = []) {
  const first = points[0];
  if (!first) return;
  path.moveTo(first.x, first.y);
  if (points.length === 1) {
    path.lineTo(first.x + 0.01, first.y);
    return;
  }
  for (let i = 1; i < points.length - 1; i++) {
    const point = points[i];
    const next = points[i + 1];
    path.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
  }
  const last = points[points.length - 1];
  path.lineTo(last.x, last.y);
}

/** Repeatable random numbers in [-1, 1], so a shape looks the same on every frame and every screen. */
function jitterFrom(id: string) {
  let state = 2166136261;
  for (let i = 0; i < id.length; i++) state = Math.imul(state ^ id.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return (((value ^ (value >>> 14)) >>> 0) / 2147483648) - 1;
  };
}

type Bounds = { x: number; y: number; width: number; height: number };

export function isRough(element: WhiteboardElement) {
  return (element.roughness ?? 0) > 0 && element.type !== "pencil" && element.type !== "text" &&
    element.type !== "image" && element.type !== "sticky";
}

/** The hand-drawn outline of a shape: every edge drawn twice, slightly off. */
export function traceRough(path: PathSink, element: WhiteboardElement, bounds: Bounds) {
  const jitter = jitterFrom(element.id);
  const { x, y, width, height } = bounds;
  const isLine = element.type === "line" || element.type === "arrow";
  const size = isLine ? Math.hypot(width, height) : Math.min(width, height);
  const offset = Math.min((element.roughness ?? 0) * 1.6, size * 0.08);

  if (element.type === "circle" || element.type === "ellipse") {
    const steps = 14;
    for (let pass = 0; pass < 2; pass++) {
      const ring = Array.from({ length: steps }, (_, step) => {
        const angle = (step / steps) * Math.PI * 2 + pass * 0.2;
        return {
          x: x + width / 2 + Math.cos(angle) * (width / 2 + jitter() * offset),
          y: y + height / 2 + Math.sin(angle) * (height / 2 + jitter() * offset)
        };
      });
      const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const start = middle(ring[steps - 1], ring[0]);
      path.moveTo(start.x, start.y);
      ring.forEach((point, step) => {
        const end = middle(point, ring[(step + 1) % steps]);
        path.quadraticCurveTo(point.x, point.y, end.x, end.y);
      });
    }
    return;
  }

  const corners: Point[] = isLine
    ? [{ x: element.x, y: element.y }, { x: element.x + element.width, y: element.y + element.height }]
    : element.type === "diamond"
      ? [{ x: x + width / 2, y }, { x: x + width, y: y + height / 2 }, { x: x + width / 2, y: y + height }, { x, y: y + height / 2 }]
      : [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
  const edges = isLine ? 1 : corners.length;
  for (let pass = 0; pass < 2; pass++) {
    for (let edge = 0; edge < edges; edge++) {
      const from = corners[edge];
      const to = corners[(edge + 1) % corners.length];
      // An arrow keeps its exact tip, so the head stays attached.
      const end = isLine ? to : { x: to.x + jitter() * offset, y: to.y + jitter() * offset };
      path.moveTo(from.x + jitter() * offset, from.y + jitter() * offset);
      path.quadraticCurveTo(
        (from.x + to.x) / 2 + jitter() * offset * 1.5,
        (from.y + to.y) / 2 + jitter() * offset * 1.5,
        end.x, end.y
      );
    }
  }
}
