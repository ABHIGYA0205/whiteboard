"use client";

import { useMemo, type CSSProperties } from "react";
import { Check, Plus } from "lucide-react";
import { useBoardStore } from "@/store/boardStore";
import { placeOf, useCommentStore, type CommentPlace } from "@/store/commentStore";
import styles from "./Comments.module.css";

const COLORS = ["#6431f5", "#c8283f", "#0b7a75", "#b4470b", "#2563c9", "#a3258c", "#4d6b12"];

/** The same person has the same color in every conversation. */
export function colorOf(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (31 * hash + name.charCodeAt(i)) | 0;
  return COLORS[Math.abs(hash) % COLORS.length];
}

export const initialOf = (name: string) => (Array.from(name.trim())[0] ?? "?").toUpperCase();

/** Turns a place on the board into a position on the screen. */
export function useScreenPosition() {
  const elements = useBoardStore((state) => state.elements);
  const viewport = useBoardStore((state) => state.viewport);
  const byId = useMemo(() => new Map(elements.map((element) => [element.id, element])), [elements]);
  return (place: CommentPlace) => {
    const { x, y } = placeOf(place, byId);
    return { x: x * viewport.zoom + viewport.x, y: y * viewport.zoom + viewport.y };
  };
}

export function CommentPins() {
  const { comments, open, draft, setOpen } = useCommentStore();
  const positionOf = useScreenPosition();
  const at = (place: CommentPlace): CSSProperties => {
    const { x, y } = positionOf(place);
    return { transform: `translate(${x}px, ${y}px)` };
  };

  return (
    <div className={styles.pins}>
      {comments.map((comment) => {
        if (comment.solved && comment.id !== open) return null;
        const [first, ...replies] = comment.messages;
        const count = replies.length ? `, ${replies.length} ${replies.length === 1 ? "reply" : "replies"}` : "";
        return (
          <button key={comment.id} type="button" className={styles.pin} data-open={comment.id === open}
            style={{ ...at(comment), "--pin": comment.solved ? "#1b8a56" : colorOf(first.name) } as CSSProperties}
            aria-label={`Comment by ${first.name}${count}`} aria-expanded={comment.id === open}
            onClick={() => setOpen(comment.id === open ? null : comment.id)}>
            <span>{comment.solved ? <Check size={16} strokeWidth={3} /> : initialOf(first.name)}</span>
            {replies.length > 0 && !comment.solved && <small>{replies.length + 1}</small>}
          </button>
        );
      })}
      {draft && (
        <span className={styles.pin} data-open="true" style={{ ...at(draft), "--pin": "#6431f5" } as CSSProperties}>
          <span><Plus size={17} strokeWidth={3} /></span>
        </span>
      )}
    </div>
  );
}
