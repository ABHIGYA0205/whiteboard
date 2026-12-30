"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Copy, Ellipsis, Pencil, Trash2, X } from "lucide-react";
import { timeAgo, type ListedBoard } from "@/lib/boardList";
import { BoardPreview } from "./BoardPreview";
import styles from "./Boards.module.css";

export type BoardAction = "rename" | "copy" | "delete" | "remove";

const ACTIONS = {
  rename: { label: "Rename", icon: Pencil },
  copy: { label: "Make a copy", icon: Copy },
  delete: { label: "Delete", icon: Trash2 },
  remove: { label: "Remove from this list", icon: X }
};

function actionsFor({ role }: ListedBoard): BoardAction[] {
  // Until the server has said whose board it is, no action is safe to offer.
  if (role === undefined) return [];
  if (role === "owner") return ["rename", "copy", "delete"];
  return role ? ["copy", "remove"] : ["remove"];
}

function CardMenu({ board, isBusy, onAction }: { board: ListedBoard; isBusy: boolean; onAction: (action: BoardAction) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const items = () => [...root.current!.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
    items()[0]?.focus();
    const press = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setIsOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") {
        setIsOpen(false);
        trigger.current?.focus();
      }
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      const list = items();
      list[(list.indexOf(document.activeElement as HTMLButtonElement) + step + list.length) % list.length]?.focus();
    };
    document.addEventListener("pointerdown", press);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("keydown", key);
    };
  }, [isOpen]);

  return (
    <div ref={root} className={styles.menuRoot}>
      <button ref={trigger} type="button" className={styles.menuButton} disabled={isBusy} aria-haspopup="menu" aria-expanded={isOpen}
        aria-label={`Options for ${board.title}`} title="Options" onClick={() => setIsOpen(!isOpen)}>
        <Ellipsis size={19} />
      </button>
      {isOpen && (
        <div className={styles.menu} role="menu" aria-label={`Options for ${board.title}`}>
          {actionsFor(board).map((action) => {
            const { label, icon: Icon } = ACTIONS[action];
            return (
              <button key={action} type="button" role="menuitem" data-danger={action === "delete"}
                onClick={() => { setIsOpen(false); trigger.current?.focus(); onAction(action); }}>
                <Icon size={16} /> {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function detail({ role, editedAt }: ListedBoard, isLocalOnly: boolean) {
  if (role === null) return "Ask the owner for a new link";
  const edited = editedAt ? `Edited ${timeAgo(editedAt)}` : "";
  const note = role === "editor" ? "shared with you" : role === "viewer" ? "view only" : isLocalOnly ? "only on this browser" : "";
  return [edited, note].filter(Boolean).join(", ");
}

/** `isLocalOnly` is for a signed-in person whose account does not have this board. */
export function BoardCard({ board, isLocalOnly, isBusy, onAction }: {
  board: ListedBoard; isLocalOnly: boolean; isBusy: boolean; onAction: (action: BoardAction) => void;
}) {
  const hasAccess = board.role !== null;
  const content = (
    <>
      <BoardPreview id={board.id} editedAt={board.editedAt} hasAccess={hasAccess} />
      <strong title={board.title}>{board.title}</strong>
      <small suppressHydrationWarning>{detail(board, isLocalOnly)}</small>
    </>
  );
  return (
    <li className={styles.card} data-busy={isBusy}>
      {hasAccess
        ? <Link href={`/board/${encodeURIComponent(board.id)}`} prefetch={false} className={styles.open}>{content}</Link>
        : <div className={styles.open}>{content}</div>}
      {board.role !== undefined && <CardMenu board={board} isBusy={isBusy} onAction={onAction} />}
    </li>
  );
}
