"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowDownToLine, ArrowUpToLine, ChevronDown, ChevronUp, Copy, MoveDown, MoveUp, SlidersHorizontal, Trash2, X
} from "lucide-react";
import { getContrastStrokeColor } from "@/components/Canvas/drawingUtils";
import { useBoardStore } from "@/store/boardStore";
import { useShallow } from "zustand/react/shallow";
import type { WhiteboardElement } from "@shared/types";
import styles from "./StyleTray.module.css";

const INKS = [
  { name: "Red", color: "#f0443a" },
  { name: "Orange", color: "#f5841f" },
  { name: "Yellow", color: "#f5c211" },
  { name: "Green", color: "#22b573" },
  { name: "Blue", color: "#2f80ff" },
  { name: "Violet", color: "#8b5cf6" },
  { name: "Pink", color: "#ec4fa0" }
];

const DEFAULT_NOTE = "#fef08a";
const FILLS = [
  { name: "Yellow", color: DEFAULT_NOTE },
  { name: "Peach", color: "#ffcfa3" },
  { name: "Pink", color: "#ffb3cf" },
  { name: "Lilac", color: "#d3c6ff" },
  { name: "Blue", color: "#a9ddff" },
  { name: "Mint", color: "#a6ecc4" }
];

const WAVE = "M4 13C10 3 15 21 21 12S31 5 36 11";
const HANDS = [
  { value: 0, name: "Neat", paths: ["M4 12H36"] },
  { value: 1, name: "Loose", paths: ["M4 13C13 10 25 14 36 11", "M5 11C15 14 26 9 35 13"] },
  { value: 2, name: "Wild", paths: ["M4 14C10 7 15 18 21 10S30 16 36 8", "M5 9C13 16 18 6 25 14S32 9 35 13"] }
];

const SHAPES = new Set(["rectangle", "diamond", "circle", "ellipse"]);
const LINES = new Set([...SHAPES, "line", "arrow", "pencil"]);
const DRAWING_TOOLS = new Set([...LINES, "text", "sticky"]);

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A stroke as it will look on the board: in the chosen ink, width and style. */
function Sample({ paths = [WAVE], width = 2.5, dash }: { paths?: string[]; width?: number; dash?: string }) {
  return (
    <svg viewBox="0 0 40 24" width="34" height="22" aria-hidden="true">
      {paths.map((d) => (
        <path key={d} d={d} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeDasharray={dash} />
      ))}
    </svg>
  );
}

function Group({ label, showLabel = false, children }: { label: string; showLabel?: boolean; children: ReactNode }) {
  return (
    <div className={styles.group} role="group" aria-label={label}>
      {showLabel && <span className={styles.label} aria-hidden="true">{label}</span>}
      {children}
    </div>
  );
}

function Colors({ label, options, value, square = false, onPick }: {
  label: string;
  options: { name: string; color: string; shown?: string }[];
  value: string;
  square?: boolean;
  onPick: (color: string) => void;
}) {
  const isCustom = !options.some(({ color }) => same(color, value));
  return (
    <Group label={label} showLabel>
      {options.map(({ name, color, shown = color }) => (
        <button key={name} type="button" className={styles.color} data-square={square} data-none={color === "transparent"}
          title={name} aria-label={`${label}: ${name}`} aria-pressed={same(color, value)}
          style={{ "--c": shown } as CSSProperties} onClick={() => onPick(color)}>
          <span />
        </button>
      ))}
      <label className={styles.color} data-square={square} data-custom={!isCustom} data-active={isCustom} title="Any color"
        style={{ "--c": isCustom ? value : "transparent" } as CSSProperties}>
        <span />
        <input type="color" aria-label={`${label}: any color`} value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#8b5cf6"}
          onChange={(event) => onPick(event.target.value)} />
      </label>
    </Group>
  );
}

/**
 * Colors and lines for the tool in hand, or for what is selected. It sits right next to the toolbar,
 * and only its own button or key opens it: a selection never does.
 */
export function StyleTray({ emitReplace }: { emitReplace: (elements: WhiteboardElement[]) => void }) {
  const [showMore, setShowMore] = useState(false);
  // Only what is shown here. The board itself changes with every point that somebody draws.
  const state = useBoardStore(useShallow(({
    tool, theme, isPropertiesOpen, strokeColor, fillColor, strokeWidth, strokeStyle, fillStyle, roughness, roundness, opacity,
    setStrokeColor, setFill, setStrokeWidth, setStrokeStyle, setFillStyle, setRoughness, setRoundness, setOpacity,
    duplicateSelected, deleteSelected, bringToFront, bringForward, sendBackward, sendToBack, setIsPropertiesOpen
  }) => ({
    tool, theme, isPropertiesOpen, strokeColor, fillColor, strokeWidth, strokeStyle, fillStyle, roughness, roundness, opacity,
    setStrokeColor, setFill, setStrokeWidth, setStrokeStyle, setFillStyle, setRoughness, setRoundness, setOpacity,
    duplicateSelected, deleteSelected, bringToFront, bringForward, sendBackward, sendToBack, setIsPropertiesOpen
  })));
  const { tool, theme, isPropertiesOpen } = state;
  const isSelecting = tool === "select";
  const selection = useBoardStore(useShallow(({ elements, selectedElementId, selectedElementIds }) => {
    if (!isPropertiesOpen || !isSelecting) return [];
    const ids = selectedElementIds.length ? selectedElementIds : selectedElementId ? [selectedElementId] : [];
    return ids.length ? elements.filter(({ id }) => ids.includes(id)) : [];
  }));
  if (!isPropertiesOpen) return null;

  // With nothing to style, these are the choices for the next shape.
  const kinds: string[] = selection.length ? selection.map(({ type }) => type) : [DRAWING_TOOLS.has(tool) ? tool : "rectangle"];
  const some = (set: Set<string>) => kinds.some((kind) => set.has(kind));
  const isNote = kinds.every((kind) => kind === "sticky");
  const hasInk = some(LINES) || kinds.includes("text");
  const hasLines = some(LINES);
  const hasFill = some(SHAPES);
  const hasCorners = kinds.some((kind) => kind === "rectangle" || kind === "diamond");

  // The selection shows its own style. Without one, this is the style of the next thing that is drawn.
  const shown: Partial<WhiteboardElement> = selection[0] ?? state;
  const ink = shown.strokeColor ?? state.strokeColor;
  const fill = shown.fillColor ?? "transparent";
  const plainInk = theme === "light" ? "#1e293b" : "#ececf1";
  // A new note only has a color.
  const hasMore = hasInk || selection.length > 0;
  const lineWidth = shown.strokeWidth ?? 2;
  const fillStyle = shown.fillStyle === "semi" ? "semi" : "solid";
  const opacity = Math.round((shown.opacity ?? 1) * 100);

  const apply = (change: () => void) => {
    change();
    if (selection.length) emitReplace(useBoardStore.getState().elements);
  };
  const act = (action: () => WhiteboardElement[] | null) => () => {
    const next = action();
    if (next) emitReplace(next);
  };

  const choice = <T,>(value: T, current: T, name: string, pick: (value: T) => void, content: ReactNode) => (
    <button key={name} type="button" className={styles.option} title={name} aria-label={name} aria-pressed={value === current}
      onClick={() => apply(() => pick(value))}>{content}</button>
  );

  return (
    <section className={`style-tray ${styles.tray}`} aria-label="Color and style" data-more={showMore}
      style={{ "--ink": getContrastStrokeColor(ink, theme) } as CSSProperties}>
      <div className={styles.row}>
        {hasInk && (
          <Colors label="Line" value={getContrastStrokeColor(ink, theme)} onPick={(color) => apply(() => state.setStrokeColor(color))}
            options={[{ name: theme === "light" ? "Black" : "White", color: plainInk }, ...INKS]} />
        )}
        {(hasFill || isNote) && (
          <Colors label={isNote ? "Note" : "Fill"} square value={isNote && fill === "transparent" ? DEFAULT_NOTE : fill}
            onPick={(color) => apply(() => state.setFill(color))}
            options={isNote ? FILLS : [{ name: "None", color: "transparent" }, ...FILLS]} />
        )}
        <div className={styles.end}>
          {hasLines && (
            <Group label="Line width">
              {choice(1, lineWidth, "Thin line", state.setStrokeWidth, <Sample width={1.6} />)}
              {choice(2, lineWidth, "Medium line", state.setStrokeWidth, <Sample width={3.2} />)}
              {choice(4, lineWidth, "Thick line", state.setStrokeWidth, <Sample width={6} />)}
            </Group>
          )}
          {selection.length > 0 && (
            <Group label="Selection">
              <button type="button" className={styles.option} title="Duplicate (Cmd/Ctrl+D)" aria-label="Duplicate" onClick={act(state.duplicateSelected)}><Copy size={17} /></button>
              <button type="button" className={`${styles.option} ${styles.delete}`} title="Delete" aria-label="Delete" onClick={act(state.deleteSelected)}><Trash2 size={17} /></button>
            </Group>
          )}
          {hasMore && (
            <button type="button" className={styles.more} aria-expanded={showMore} onClick={() => setShowMore(!showMore)}
              aria-label="More style options">
              <SlidersHorizontal size={16} /> More {showMore ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          )}
          <button type="button" className={`${styles.option} ${styles.close}`} title="Close (S)" aria-label="Close color and style"
            onClick={() => state.setIsPropertiesOpen(false)}><X size={17} /></button>
        </div>
      </div>

      {showMore && hasMore && (
        <div className={styles.details}>
          {hasLines && (
            <Group label="Pattern" showLabel>
              {choice("solid" as const, shown.strokeStyle ?? "solid", "Solid line", state.setStrokeStyle, <Sample />)}
              {choice("dashed" as const, shown.strokeStyle ?? "solid", "Dashed line", state.setStrokeStyle, <Sample dash="7 6" />)}
              {choice("dotted" as const, shown.strokeStyle ?? "solid", "Dotted line", state.setStrokeStyle, <Sample dash="0.1 6" width={3.4} />)}
            </Group>
          )}
          {hasLines && (
            <Group label="Hand" showLabel>
              {HANDS.map(({ value, name, paths }) =>
                choice(value, shown.roughness ?? 0, name, state.setRoughness, <Sample paths={paths} width={1.9} />))}
            </Group>
          )}
          {hasFill && fill !== "transparent" && (
            <Group label="Fill" showLabel>
              {choice<typeof fillStyle>("solid", fillStyle, "Solid fill", state.setFillStyle, <span className={styles.swatch} style={{ background: fill }} />)}
              {choice<typeof fillStyle>("semi", fillStyle, "See-through fill", state.setFillStyle, <span className={styles.swatch} style={{ background: fill, opacity: 0.35 }} />)}
            </Group>
          )}
          {hasCorners && (
            <Group label="Corners" showLabel>
              {choice(false, Boolean(shown.roundness), "Sharp corners", state.setRoundness, <span className={styles.corner} />)}
              {choice(true, Boolean(shown.roundness), "Round corners", state.setRoundness, <span className={styles.corner} data-round="true" />)}
            </Group>
          )}
          {selection.length > 0 && (
            <Group label="Layer" showLabel>
              <button type="button" className={styles.option} title="Bring to front" aria-label="Bring to front" onClick={act(state.bringToFront)}><ArrowUpToLine size={17} /></button>
              <button type="button" className={styles.option} title="Bring forward" aria-label="Bring forward" onClick={act(state.bringForward)}><MoveUp size={17} /></button>
              <button type="button" className={styles.option} title="Send backward" aria-label="Send backward" onClick={act(state.sendBackward)}><MoveDown size={17} /></button>
              <button type="button" className={styles.option} title="Send to back" aria-label="Send to back" onClick={act(state.sendToBack)}><ArrowDownToLine size={17} /></button>
            </Group>
          )}
          <label className={`${styles.group} ${styles.opacity}`}>
            <span className={styles.label}>Opacity</span>
            <input type="range" min="5" max="100" step="5" value={opacity} style={{ "--at": `${opacity}%` } as CSSProperties}
              onChange={(event) => apply(() => state.setOpacity(Number(event.target.value) / 100))} />
            <output>{opacity}%</output>
          </label>
        </div>
      )}
    </section>
  );
}
