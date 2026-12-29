"use client";

import { useEffect, useMemo, useRef } from "react";
import { X } from "lucide-react";
import { BOARD_BACKGROUND, getCombinedBounds } from "@/components/Canvas/drawingUtils";
import { exportToSvg } from "@/components/Canvas/svgExport";
import { BOARD_TEMPLATES, type BoardTemplate } from "@/lib/templates";
import { viewportCenter } from "@/lib/viewport";
import { useBoardStore } from "@/store/boardStore";
import type { WhiteboardElement } from "@shared/types";
import styles from "./TemplatesModal.module.css";

type Props = {
  onClose: () => void;
  onInsert: (all: WhiteboardElement[], added: WhiteboardElement[]) => void;
};

/** The pictures are the templates themselves, so they always show what you get. */
export function TemplatesModal({ onClose, onInsert }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const theme = useBoardStore((state) => state.theme);
  const isLocked = useBoardStore((state) => state.isLocked);
  const pictures = useMemo(() => BOARD_TEMPLATES.map((template) =>
    `data:image/svg+xml,${encodeURIComponent(exportToSvg(template.generate(0, 0), theme, BOARD_BACKGROUND[theme]))}`), [theme]);

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  function insert(template: BoardTemplate) {
    const { elements, viewport, commitElements } = useBoardStore.getState();
    const board = getCombinedBounds(elements);
    const { width, height } = getCombinedBounds(template.generate(0, 0))!;
    const center = viewportCenter(viewport);
    // Next to what is there already, never on top of it.
    const added = board
      ? template.generate(board.x + board.width + 120, board.y)
      : template.generate(center.x - width / 2, center.y - height / 2);
    const all = [...elements, ...added];
    commitElements(all);
    onInsert(all, added);
    onClose();
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-label="Templates" onCancel={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className={styles.body}>
        <header>
          <h2>Start from a template</h2>
          <button type="button" className={styles.close} aria-label="Close templates" onClick={onClose}><X size={20} /></button>
        </header>
        {isLocked && <p role="status">Unlock the board to add a template.</p>}
        <ul>
          {BOARD_TEMPLATES.map((template, index) => (
            <li key={template.id}>
              <button type="button" disabled={isLocked} onClick={() => insert(template)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- drawn in the browser, nothing to optimize */}
                <img src={pictures[index]} alt="" />
                <strong>{template.title}</strong>
                <span>{template.description}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}
