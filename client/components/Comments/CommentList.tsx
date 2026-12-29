"use client";

import { useEffect, useRef, useState } from "react";
import { MessageCircle, Plus, X } from "lucide-react";
import { canvasSize } from "@/lib/viewport";
import { useBoardStore } from "@/store/boardStore";
import { placeOf, useCommentStore } from "@/store/commentStore";
import type { BoardComment } from "@shared/types";
import { formatTime } from "./CommentWindow";
import styles from "./Comments.module.css";

/** Every comment of the board in one list. Choosing one shows it on the board. */
export function CommentList({ readOnly, onClose }: { readOnly: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { comments, setOpen } = useCommentStore();
  const [showSolved, setShowSolved] = useState(false);
  const solved = comments.filter((comment) => comment.solved);
  const unsolved = comments.filter((comment) => !comment.solved);
  const shown = [...(showSolved ? solved : unsolved)].reverse();

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  function show(comment: BoardComment) {
    const { viewport, elements, setViewport } = useBoardStore.getState();
    const { x, y } = placeOf(comment, new Map(elements.map((element) => [element.id, element])));
    const { width, height } = canvasSize();
    // On a phone the conversation covers the lower half.
    const top = width <= 600 ? 0.28 : 0.42;
    setViewport({ ...viewport, x: width / 2 - x * viewport.zoom, y: height * top - y * viewport.zoom });
    onClose();
    setOpen(comment.id);
  }

  return (
    <dialog ref={dialog} className={styles.list} aria-label="Comments" onCancel={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div>
        <header>
          <h2>Comments</h2>
          <button type="button" className={styles.icon} aria-label="Close comments" onClick={onClose}><X size={18} /></button>
        </header>
        <div className={styles.tabs}>
          <button type="button" aria-pressed={!showSolved} onClick={() => setShowSolved(false)}>Open ({unsolved.length})</button>
          <button type="button" aria-pressed={showSolved} onClick={() => setShowSolved(true)}>Solved ({solved.length})</button>
        </div>
        {shown.length ? (
          <ul>
            {shown.map((comment) => {
              const [first, ...replies] = comment.messages;
              return (
                <li key={comment.id}>
                  <button type="button" onClick={() => show(comment)}>
                    <span className={styles.preview}>{first.text}</span>
                    <small>{first.name}, {formatTime(first.at)}{replies.length > 0 &&
                      `, ${replies.length} ${replies.length === 1 ? "reply" : "replies"}`}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.empty}>
            <MessageCircle size={26} />
            {showSolved ? "Nothing has been marked as solved yet." : readOnly
              ? "There are no open comments on this board."
              : "Click anywhere on the board to ask a question or leave a remark there."}
          </p>
        )}
        {!readOnly && (
          <button type="button" className={styles.add} onClick={() => { useBoardStore.getState().setTool("comment"); onClose(); }}>
            <Plus size={17} /> Add a comment
          </button>
        )}
      </div>
    </dialog>
  );
}
