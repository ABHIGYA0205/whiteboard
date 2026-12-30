"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { getCombinedBounds } from "@/components/Canvas/drawingUtils";
import { exportToSvg } from "@/components/Canvas/svgExport";
import { Window } from "@/components/Common/Window";
import ui from "@/components/Common/Window.module.css";
import { addToBoard } from "@/lib/addToBoard";
import { drawDiagram, type DiagramLayout } from "@/lib/textDiagram";
import { useBoardStore } from "@/store/boardStore";
import type { WhiteboardElement } from "@shared/types";
import styles from "./DiagramModal.module.css";

const EXAMPLES: { name: string; layout: DiagramLayout; text: string }[] = [
  { name: "Order", layout: "across", text: "Fill the cart\nPayment OK?\nyes: Ship the order\nno: Ask for another card" },
  { name: "Release", layout: "down", text: "Push the code\nTests pass?\nyes: Build\nno: Fix it\nDeploy\nTell the team" },
  { name: "Weekly loop", layout: "loop", text: "Plan\nBuild\nTest with users\nLook back" }
];
const LAYOUTS: { id: DiagramLayout; name: string }[] = [
  { id: "across", name: "Across" }, { id: "down", name: "Down" }, { id: "loop", name: "Loop" }
];

type Props = {
  onClose: () => void;
  onInsert: (all: WhiteboardElement[], added: WhiteboardElement[]) => void;
};

/** Steps on one side, the finished diagram on the other. What you see is what lands on the board. */
export function DiagramModal({ onClose, onInsert }: Props) {
  const theme = useBoardStore((state) => state.theme);
  const isLocked = useBoardStore((state) => state.isLocked);
  const input = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(EXAMPLES[0].text);
  const [layout, setLayout] = useState<DiagramLayout>(EXAMPLES[0].layout);
  const shownText = useDeferredValue(text);
  const picture = useMemo(() => {
    const elements = drawDiagram(shownText, layout);
    const bounds = getCombinedBounds(elements);
    if (!bounds) return null;
    return {
      src: `data:image/svg+xml,${encodeURIComponent(exportToSvg(elements, theme, "transparent"))}`,
      // Large enough to read. The picture has a margin of 40 on each side.
      width: Math.round((bounds.width + 80) * 0.62)
    };
  }, [shownText, layout, theme]);

  // The example is selected, so the first letter you type replaces it. A phone would open its keyboard over the picture.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) input.current?.select();
  }, []);

  function insert() {
    const { all, added } = addToBoard((x, y) => drawDiagram(text, layout, x, y));
    useBoardStore.getState().setTool("select");
    onInsert(all, added);
    onClose();
  }

  return (
    <Window title="Create a diagram" width={940} onClose={onClose}>
      <div className={styles.layout}>
        <div className={styles.side}>
          <div>
            <label className={ui.label} htmlFor="diagram-steps">One step per line</label>
            <textarea id="diagram-steps" ref={input} className={ui.input} rows={7} maxLength={2000} value={text}
              spellCheck={false} onChange={(event) => setText(event.target.value)} />
          </div>
          <p className={ui.hint}>
            End a line with <b>?</b> to make it a decision. Under it, write <b>yes: …</b> and <b>no: …</b>
          </p>
          <div className={ui.chips} role="group" aria-label="Direction">
            {LAYOUTS.map(({ id, name }) => (
              <button key={id} type="button" aria-pressed={layout === id} onClick={() => setLayout(id)}>{name}</button>
            ))}
          </div>
          <p className={`${ui.hint} ${styles.examples}`}>
            Examples: {EXAMPLES.map((example) => (
              <button key={example.name} type="button" onClick={() => { setText(example.text); setLayout(example.layout); }}>{example.name}</button>
            ))}
          </p>
        </div>
        <div className={`${ui.paper} ${styles.preview}`}>
          {picture
            // eslint-disable-next-line @next/next/no-img-element -- drawn in the browser, nothing to optimize
            ? <img src={picture.src} width={picture.width} alt="Preview of the diagram" />
            : <p className={ui.hint}>Write the first step, and your diagram appears here.</p>}
        </div>
      </div>
      <div className={`${ui.actions} ${styles.actions}`}>
        {isLocked && <p role="status" className={ui.hint}>Unlock the board to add a diagram.</p>}
        <button type="button" className={ui.primary} disabled={!picture || isLocked} onClick={insert}>Add to board</button>
      </div>
    </Window>
  );
}
