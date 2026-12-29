import { create } from "zustand";
import { getNormalizedBounds, topElementAt } from "@/components/Canvas/drawingUtils";
import { listComments } from "@/lib/api";
import type { BoardComment, Point, WhiteboardElement } from "@shared/types";

export type CommentPlace = Pick<BoardComment, "x" | "y" | "elementId" | "rx" | "ry">;

type CommentState = {
  comments: BoardComment[];
  /** The conversation that is open, or "new" while a comment is being written. */
  open: string | "new" | null;
  draft: CommentPlace | null;
  startDraft: (point: Point, elements: WhiteboardElement[]) => void;
  setOpen: (id: string | null) => void;
  save: (comment: BoardComment) => void;
  remove: (id: string) => void;
  /** Fetches all comments. Changes that arrive in the meantime win. */
  load: (boardId: string) => Promise<void>;
  reset: () => void;
};

// Not part of what is drawn, so it does not have to live in the state.
let loading = 0;
let changedWhileLoading = new Set<string>();

export const useCommentStore = create<CommentState>((set, get) => ({
  comments: [],
  open: null,
  draft: null,

  startDraft: (point, elements) => {
    const element = topElementAt(point, elements);
    const draft: CommentPlace = { x: point.x, y: point.y };
    if (element) {
      const { x, y, width, height } = getNormalizedBounds(element);
      const share = (distance: number, size: number) => size > 0 ? Math.min(1, Math.max(0, distance / size)) : 0;
      Object.assign(draft, { elementId: element.id, rx: share(point.x - x, width), ry: share(point.y - y, height) });
    }
    set({ draft, open: "new" });
  },

  setOpen: (open) => set({ open, draft: null }),

  save: (comment) => {
    changedWhileLoading.add(comment.id);
    set(({ comments }) => {
      const index = comments.findIndex(({ id }) => id === comment.id);
      if (index < 0) return { comments: [...comments, comment] };
      // The answer to a request and the live message about it can arrive in any order.
      if (comments[index].rev >= comment.rev) return {};
      return { comments: comments.map((current) => current.id === comment.id ? comment : current) };
    });
  },

  remove: (id) => {
    changedWhileLoading.add(id);
    set(({ comments, open }) => ({ comments: comments.filter((comment) => comment.id !== id), open: open === id ? null : open }));
  },

  load: async (boardId) => {
    const attempt = ++loading;
    changedWhileLoading = new Set();
    const { comments: loaded } = await listComments(boardId);
    if (attempt !== loading) return;
    const { comments: current, open } = get();
    const comments = [
      ...loaded.filter(({ id }) => !changedWhileLoading.has(id)),
      ...current.filter(({ id }) => changedWhileLoading.has(id))
    ];
    set({ comments, open: open === "new" || comments.some(({ id }) => id === open) ? open : null });
  },

  reset: () => {
    loading++;
    set({ comments: [], open: null, draft: null });
  }
}));

/** Where a comment is on the board now. It moves with the element it was placed on. */
export function placeOf(place: CommentPlace, elements: Map<string, WhiteboardElement>): Point {
  const element = place.elementId ? elements.get(place.elementId) : undefined;
  if (!element) return { x: place.x, y: place.y };
  const { x, y, width, height } = getNormalizedBounds(element);
  return { x: x + width * (place.rx ?? 0), y: y + height * (place.ry ?? 0) };
}
