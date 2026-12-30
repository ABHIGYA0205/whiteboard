"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import styles from "./Window.module.css";

type Props = {
  title: string;
  /** Largest width in pixels. On a small screen the window uses the room there is. */
  width?: number;
  /** While something is running, the window cannot be closed by accident. */
  busy?: boolean;
  /** "corner" puts it under the people at the top right, instead of in the middle. */
  place?: "center" | "corner";
  onClose: () => void;
  children: ReactNode;
};

/** The frame of every window on the board: title, close button, Escape, and a click beside it. */
export function Window({ title, width = 480, busy = false, place = "center", onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  return (
    <dialog ref={dialog} className={styles.window} data-place={place} aria-label={title} style={{ maxWidth: width }}
      onCancel={(event) => {
        // A file picker inside the window also sends "cancel".
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        if (!busy) onClose();
      }}
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div className={styles.content}>
        <header className={styles.header}>
          <h2>{title}</h2>
          <button type="button" className={styles.close} disabled={busy} aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
