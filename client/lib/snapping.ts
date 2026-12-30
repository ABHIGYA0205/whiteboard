import type { Point } from "@shared/types";

export type Box = { x: number; y: number; width: number; height: number };
/** A line that shows what something lines up with, or one of a few equal gaps. */
export type Guide = { x1: number; y1: number; x2: number; y2: number; isGap: boolean };

type Axis = "x" | "y";
type Anchor = "start" | "center" | "end";
type Span = { start: number; end: number };

const CLOSE = 0.01;
const ALL: Anchor[] = ["start", "center", "end"];

const spanOf = (box: Box, axis: Axis): Span =>
  axis === "x" ? { start: box.x, end: box.x + box.width } : { start: box.y, end: box.y + box.height };
const across = (axis: Axis): Axis => axis === "x" ? "y" : "x";
const place = ({ start, end }: Span, anchor: Anchor) => anchor === "center" ? (start + end) / 2 : anchor === "start" ? start : end;
const overlaps = (a: Span, b: Span) => a.start < b.end && b.start < a.end;
/** Edges line up with edges, and middles with middles. */
const targetsOf = (span: Span, anchor: Anchor) => anchor === "center" ? [place(span, "center")] : [span.start, span.end];

/** The nearest things before and after, in the same row or column. Something around or under the box does not count. */
function neighbours(box: Box, others: Box[], axis: Axis, slack = 0) {
  const own = spanOf(box, axis);
  const line = others.filter((other) => overlaps(spanOf(box, across(axis)), spanOf(other, across(axis))));
  let before: Box | undefined;
  let after: Box | undefined;
  for (const other of line) {
    const span = spanOf(other, axis);
    if (span.end <= own.start + slack && (!before || span.end > spanOf(before, axis).end)) before = other;
    else if (span.start >= own.end - slack && (!after || span.start < spanOf(after, axis).start)) after = other;
  }
  return { before, after };
}

/** Pairs of gaps that are equal once the box is at the returned place. */
function equalGaps(box: Box, others: Box[], axis: Axis, slack: number) {
  const { start, end } = spanOf(box, axis);
  const { before, after } = neighbours(box, others, axis, slack);
  const found: { shift: number; pairs: [Box | null, Box | null][] }[] = [];
  if (before && after) {
    const from = spanOf(before, axis).end;
    const to = spanOf(after, axis).start;
    if (to - from > end - start) found.push({ shift: (from + to) / 2 - (start + end) / 2, pairs: [[before, null], [null, after]] });
  }
  if (before) {
    const first = neighbours(before, others, axis).before;
    const gap = first && spanOf(before, axis).start - spanOf(first, axis).end;
    if (first && gap) found.push({ shift: spanOf(before, axis).end + gap - start, pairs: [[first, before], [before, null]] });
  }
  if (after) {
    const last = neighbours(after, others, axis).after;
    const gap = last && spanOf(last, axis).start - spanOf(after, axis).end;
    if (last && gap) found.push({ shift: spanOf(after, axis).start - gap - end, pairs: [[null, after], [after, last]] });
  }
  return found;
}

/** Everything the box lines up with where it is now. */
export function findGuides(box: Box, others: Box[], anchors: Record<Axis, Anchor[]> = { x: ALL, y: ALL }, withGaps = true): Guide[] {
  const guides: Guide[] = [];
  const add = (axis: Axis, position: number, from: number, to: number) => guides.push(
    axis === "x" ? { x1: position, x2: position, y1: from, y2: to, isGap: false } : { x1: from, x2: to, y1: position, y2: position, isGap: false }
  );

  for (const axis of ["x", "y"] as const) {
    const own = spanOf(box, axis);
    const seen: number[] = [];
    // With both edges in line, a third line through the middle says nothing new.
    for (const anchor of [...anchors[axis]].sort((a, b) => Number(a === "center") - Number(b === "center"))) {
      if (anchor === "center" && seen.length > 1) continue;
      const position = place(own, anchor);
      const matches = others.filter((other) => targetsOf(spanOf(other, axis), anchor).some((target) => Math.abs(target - position) < CLOSE));
      if (!matches.length || seen.some((other) => Math.abs(other - position) < CLOSE)) continue;
      seen.push(position);
      const spans = [box, ...matches].map((other) => spanOf(other, across(axis)));
      add(axis, position, Math.min(...spans.map(({ start }) => start)), Math.max(...spans.map(({ end }) => end)));
    }

    if (!withGaps) continue;
    const drawn = new Set<string>();
    for (const { shift, pairs } of equalGaps(box, others, axis, CLOSE)) {
      if (Math.abs(shift) > CLOSE) continue;
      for (const [left, right] of pairs) {
        const [a, b] = [left ?? box, right ?? box];
        const from = spanOf(a, axis).end;
        const to = spanOf(b, axis).start;
        const [sideA, sideB] = [spanOf(a, across(axis)), spanOf(b, across(axis))];
        const middle = (Math.max(sideA.start, sideB.start) + Math.min(sideA.end, sideB.end)) / 2;
        const key = `${from} ${to}`;
        if (drawn.has(key)) continue;
        drawn.add(key);
        guides.push(axis === "x" ? { x1: from, x2: to, y1: middle, y2: middle, isGap: true } : { x1: middle, x2: middle, y1: from, y2: to, isGap: true });
      }
    }
  }
  return guides;
}

/** How far a box that is being moved should jump, so that it lines up with something close by. */
export function snapBox(box: Box, others: Box[], tolerance: number): { dx: number; dy: number; guides: Guide[] } {
  const shift = { x: 0, y: 0 };
  for (const axis of ["x", "y"] as const) {
    let best = tolerance + CLOSE;
    const consider = (distance: number) => {
      if (Math.abs(distance) >= Math.abs(best) - CLOSE) return;
      best = distance;
      shift[axis] = distance;
    };
    const own = spanOf(box, axis);
    for (const other of others) {
      for (const anchor of ALL) for (const target of targetsOf(spanOf(other, axis), anchor)) consider(target - place(own, anchor));
    }
    // A line wins from a gap that is just as close, because it is what the eye notices first.
    for (const gap of equalGaps(box, others, axis, tolerance)) consider(gap.shift);
  }
  const moved = { ...box, x: box.x + shift.x, y: box.y + shift.y };
  return { dx: shift.x, dy: shift.y, guides: findGuides(moved, others) };
}

/** Moves a corner that is being dragged onto the edges of what is close by. */
export function snapPoint(point: Point, others: Box[], tolerance: number): Point {
  const snapped = { ...point };
  for (const axis of ["x", "y"] as const) {
    let best = tolerance + CLOSE;
    for (const other of others) {
      const span = spanOf(other, axis);
      for (const target of [span.start, span.end]) {
        if (Math.abs(target - point[axis]) >= best - CLOSE) continue;
        best = Math.abs(target - point[axis]);
        snapped[axis] = target;
      }
    }
  }
  return snapped;
}
