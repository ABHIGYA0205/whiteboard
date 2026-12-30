import { getCombinedBounds } from "@/components/Canvas/drawingUtils";
import { useBoardStore } from "@/store/boardStore";
import type { WhiteboardElement } from "@shared/types";
import { viewportCenter } from "./viewport";

/** Adds something ready-made next to what is on the board already, never on top of it. On an empty board it goes in the middle. */
export function addToBoard(generate: (x: number, y: number) => WhiteboardElement[]) {
  const { elements, viewport, commitElements } = useBoardStore.getState();
  const board = getCombinedBounds(elements);
  const size = getCombinedBounds(generate(0, 0)) ?? { width: 0, height: 0 };
  const center = viewportCenter(viewport);
  const added = board
    ? generate(board.x + board.width + 120, board.y)
    : generate(center.x - size.width / 2, center.y - size.height / 2);
  const all = [...elements, ...added];
  commitElements(all);
  return { all, added };
}
