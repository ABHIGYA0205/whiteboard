"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Check, RotateCcw, SendHorizontal, Trash2, X } from "lucide-react";
import { addComment, deleteCommentMessage, replyToComment, setCommentSolved } from "@/lib/api";
import { useBoardStore } from "@/store/boardStore";
import { useCommentStore, type CommentPlace } from "@/store/commentStore";
import { MAX_COMMENT_LENGTH, type BoardComment } from "@shared/types";
import { colorOf, initialOf, useScreenPosition } from "./CommentPins";
import styles from "./Comments.module.css";

const GAP = 14;

export function formatTime(at: string): string {
  const date = new Date(at);
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { day: "numeric", month: "short" });
}

type Props = { boardId: string; userName: string; readOnly: boolean };

/** The conversation that is open, or the box for a new comment. */
export function CommentWindow(props: Props) {
  const { comments, open, draft } = useCommentStore();
  const comment = comments.find(({ id }) => id === open);
  if (open === "new" && draft && !props.readOnly) return <Conversation key="new" {...props} place={draft} />;
  return comment ? <Conversation key={comment.id} {...props} place={comment} comment={comment} /> : null;
}

function Conversation({ boardId, userName, readOnly, place, comment }: Props & { place: CommentPlace; comment?: BoardComment }) {
  const { setOpen, save, remove } = useCommentStore();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [height, setHeight] = useState(0);
  const pin = useScreenPosition()(place);
  const messageCount = comment?.messages.length ?? 0;

  // A phone would open its keyboard, which hides the conversation. There, only a new comment does that.
  useEffect(() => {
    if (!comment || window.matchMedia("(pointer: fine)").matches) input.current?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the window opens
  }, []);

  useLayoutEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(([entry]) => setHeight(entry.borderBoxSize[0].blockSize));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messageCount]);

  // A click on the board closes the window, unless that would throw away what was typed.
  const hasText = text.trim() !== "";
  useEffect(() => {
    const onPointerDown = ({ target }: PointerEvent) => {
      if (!hasText && target instanceof Element && target.matches(".board-canvas")) setOpen(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [hasText, setOpen]);

  // Escape works wherever the focus is.
  useEffect(() => {
    const onKeyDown = ({ key }: KeyboardEvent) => { if (key === "Escape") setOpen(null); };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [setOpen]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (reason) {
      const { status, message } = reason as { status?: number; message?: string };
      setError(status && status !== 500 && message ? message : "Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const send = () => hasText && run(async () => {
    if (comment) {
      save((await replyToComment(boardId, comment.id, userName, text)).comment);
      setText("");
      input.current?.focus({ preventScroll: true });
      return;
    }
    const created = (await addComment(boardId, place, userName, text)).comment;
    save(created);
    setOpen(created.id);
    useBoardStore.getState().setTool("select");
  });

  const deleteMessage = (id: string, isFirst: boolean) => {
    if (!comment || !window.confirm(isFirst ? "Delete this comment and all replies?" : "Delete this reply?")) return;
    void run(async () => {
      const result = await deleteCommentMessage(boardId, comment.id, id);
      if (result.comment) save(result.comment);
      else remove(comment.id);
    });
  };

  // Beside the pin where there is room. On a small screen the window sits at the bottom, see the styles.
  const width = 312;
  const fitsRight = pin.x + 44 + width + GAP <= window.innerWidth;
  const position = {
    "--left": `${Math.max(GAP, Math.min(window.innerWidth - width - GAP, fitsRight ? pin.x + 44 : pin.x - width - GAP))}px`,
    "--top": `${Math.max(66, Math.min(window.innerHeight - height - 66, pin.y - 36))}px`
  } as CSSProperties;

  return (
    <div ref={box} className={styles.window} style={position} role="dialog" aria-label={comment ? "Comment" : "New comment"}>
      <header>
        <strong>{!comment ? "New comment" : comment.solved ? "Solved" : "Comment"}</strong>
        {comment && !readOnly && (
          <button type="button" className={styles.solve} disabled={busy}
            onClick={() => run(async () => save((await setCommentSolved(boardId, comment.id, !comment.solved)).comment))}>
            {comment.solved ? <><RotateCcw size={15} /> Reopen</> : <><Check size={16} /> Mark solved</>}
          </button>
        )}
        <button type="button" className={styles.icon} aria-label="Close comment" onClick={() => setOpen(null)}><X size={18} /></button>
      </header>

      {comment && (
        <ol ref={list} className={styles.messages}>
          {comment.messages.map((message, index) => (
            <li key={message.id}>
              <span className={styles.avatar} style={{ background: colorOf(message.name) }} aria-hidden="true">{initialOf(message.name)}</span>
              <div>
                <p className={styles.by}><strong>{message.name}</strong> <time dateTime={message.at}>{formatTime(message.at)}</time></p>
                <p className={styles.text}>{message.text}</p>
              </div>
              {!readOnly && (
                <button type="button" className={styles.icon} disabled={busy}
                  aria-label={index === 0 ? "Delete comment" : "Delete reply"} onClick={() => deleteMessage(message.id, index === 0)}>
                  <Trash2 size={15} />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}

      {!readOnly && !comment?.solved && (
        <form onSubmit={(event) => { event.preventDefault(); void send(); }}>
          <textarea ref={input} rows={comment ? 1 : 3} value={text} maxLength={MAX_COMMENT_LENGTH}
            aria-label={comment ? "Reply" : "Comment"} placeholder={comment ? "Reply…" : "Ask a question or leave a remark…"}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              // Enter sends with a keyboard. On a phone it starts a new line, and the button sends.
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing ||
                  !window.matchMedia("(pointer: fine)").matches) return;
              event.preventDefault();
              void send();
            }} />
          <button type="submit" className={styles.send} disabled={busy || !hasText} aria-label={comment ? "Send reply" : "Post comment"}>
            <SendHorizontal size={17} />
          </button>
        </form>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
