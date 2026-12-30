"use client";

import { useMemo } from "react";
import { BOARD_BACKGROUND } from "@/components/Canvas/drawingUtils";
import { exportToSvg } from "@/components/Canvas/svgExport";
import { Window } from "@/components/Common/Window";
import ui from "@/components/Common/Window.module.css";
import { addToBoard } from "@/lib/addToBoard";
import { BOARD_TEMPLATES, type BoardTemplate } from "@/lib/templates";
import { useBoardStore } from "@/store/boardStore";
import type { WhiteboardElement } from "@shared/types";
import styles from "./TemplatesModal.module.css";

type Props = {
  onClose: () => void;
  onInsert: (all: WhiteboardElement[], added: WhiteboardElement[]) => void;
};

/** The pictures are the templates themselves, so they always show what you get. */
export function TemplatesModal({ onClose, onInsert }: Props) {
  const theme = useBoardStore((state) => state.theme);
  const isLocked = useBoardStore((state) => state.isLocked);
  const pictures = useMemo(() => BOARD_TEMPLATES.map((template) =>
    `data:image/svg+xml,${encodeURIComponent(exportToSvg(template.generate(0, 0), theme, BOARD_BACKGROUND[theme]))}`), [theme]);

  function insert(template: BoardTemplate) {
    const { all, added } = addToBoard(template.generate);
    onInsert(all, added);
    onClose();
  }

  return (
    <Window title="Start from a template" width={960} onClose={onClose}>
      {isLocked && <p role="status" className={`${ui.hint} ${styles.locked}`}>Unlock the board to add a template.</p>}
      <ul className={styles.templates}>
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
    </Window>
  );
}
