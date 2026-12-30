"use client";

import { Window } from "@/components/Common/Window";
import styles from "./ShortcutsModal.module.css";

const SECTIONS: { title: string; items: [label: string, ...keys: string[]][] }[] = [
  {
    title: "Tools",
    items: [
      ["Select", "V"], ["Move board", "H"], ["Pencil", "P"], ["Eraser", "E"], ["Text", "T"], ["Note", "N"], ["Rectangle", "R"],
      ["Diamond", "D"], ["Ellipse", "O"], ["Arrow", "A"], ["Line", "L"], ["Image", "I"], ["Comment", "C"], ["Laser pointer", "K"],
      ["Color and style", "S"]
    ]
  },
  {
    title: "Edit",
    items: [
      ["Undo", "Mod", "Z"], ["Redo", "Mod", "Shift", "Z"], ["Copy", "Mod", "C"], ["Cut", "Mod", "X"],
      ["Paste elements, text or an image", "Mod", "V"], ["Duplicate", "Mod", "D"], ["Select all", "Mod", "A"], ["Edit text", "Enter"],
      ["Move by 1", "Arrows"], ["Move by 10", "Shift", "Arrows"], ["Move without snapping", "Mod", "Drag"], ["Delete", "Del"], ["Deselect", "Esc"], ["Clear board", "X"]
    ]
  },
  {
    title: "View",
    items: [
      ["Find on board", "Mod", "F"], ["Zoom in", "+"], ["Zoom out", "-"], ["Zoom at the pointer", "Mod", "Scroll"],
      ["Move the board", "Space", "Drag"], ["Fit board to screen", "Shift", "1"], ["Zoom to 100%", "0"], ["Download as PNG", "Mod", "Shift", "E"],
      ["Show shortcuts", "?"]
    ]
  },
  {
    title: "Layers",
    items: [["Bring forward", "]"], ["Send backward", "["], ["Bring to front", "Shift", "]"], ["Send to back", "Shift", "["]]
  }
];

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  const isMac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
  const names: Record<string, string> = isMac ? { Mod: "⌘", Shift: "⇧", Del: "⌫" } : { Mod: "Ctrl" };

  return (
    <Window title="Keyboard shortcuts" width={860} onClose={onClose}>
      <div className={styles.sections}>
        {SECTIONS.map(({ title, items }) => (
          <section key={title}>
            <h3>{title}</h3>
            <dl>
              {items.map(([label, ...keys]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{keys.map((key) => <kbd key={key}>{names[key] ?? key}</kbd>)}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Window>
  );
}
