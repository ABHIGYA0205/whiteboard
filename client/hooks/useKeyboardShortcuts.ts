"use client";

import { canHoldText, moveElements } from "@/components/Canvas/drawingUtils";
import { isOutsideBoard } from "@/lib/boardClipboard";
import { useBoardStore } from "@/store/boardStore";
import type { ToolType, WhiteboardElement } from "@shared/types";
import { useEffect } from "react";

type UseKeyboardShortcutsOptions = {
  onFind: () => void;
  onFit: () => void;
  onClear: () => void;
  onReplace: (elements: WhiteboardElement[]) => void;
  onShowShortcuts?: () => void;
};

const SHORTCUT_TO_TOOL: Record<string, ToolType> = {
  v: "select",
  h: "pan",
  p: "pencil",
  r: "rectangle",
  d: "diamond",
  o: "circle",
  l: "line",
  a: "arrow",
  t: "text",
  e: "eraser",
  n: "sticky",
  k: "laser",
  c: "comment"
};

const NUDGES: Record<string, [number, number]> = {
  arrowleft: [-1, 0],
  arrowright: [1, 0],
  arrowup: [0, -1],
  arrowdown: [0, 1]
};

export function useKeyboardShortcuts({
  onFind,
  onFit,
  onClear,
  onReplace,
  onShowShortcuts
}: UseKeyboardShortcutsOptions) {
  const tool = useBoardStore((state) => state.tool);
  const selectedElementId = useBoardStore((state) => state.selectedElementId);
  const setTool = useBoardStore((state) => state.setTool);
  const undo = useBoardStore((state) => state.undo);
  const redo = useBoardStore((state) => state.redo);
  const deleteSelected = useBoardStore((state) => state.deleteSelected);
  const duplicateSelected = useBoardStore((state) => state.duplicateSelected);
  const bringForward = useBoardStore((state) => state.bringForward);
  const sendBackward = useBoardStore((state) => state.sendBackward);
  const bringToFront = useBoardStore((state) => state.bringToFront);
  const sendToBack = useBoardStore((state) => state.sendToBack);
  const resetViewport = useBoardStore((state) => state.resetViewport);
  const selectElement = useBoardStore((state) => state.selectElement);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isOutsideBoard(event.target) || useBoardStore.getState().editingElementId) {
        return;
      }

      const key = event.key.toLowerCase();
      const isMeta = event.metaKey || event.ctrlKey;

      if (isMeta && key === "f") {
        event.preventDefault();
        onFind();
        return;
      }

      // Select all elements on canvas (Cmd+A / Ctrl+A)
      if (isMeta && key === "a") {
        event.preventDefault();
        const allElements = useBoardStore.getState().elements;
        selectElement(allElements.map((el) => el.id));
        setTool("select");
        return;
      }

      const { isLocked } = useBoardStore.getState();

      if (isMeta && !isLocked && (key === "z" || key === "y")) {
        event.preventDefault();
        const next = key === "y" || event.shiftKey ? redo() : undo();
        if (next) onReplace(next);
        return;
      }

      // F1.2: Duplicate
      if (isMeta && !isLocked && key === "d") {
        event.preventDefault();
        const next = duplicateSelected();
        if (next) onReplace(next);
        return;
      }

      // Every other combination belongs to the browser: reload, new tab, print, its own zoom. Copy,
      // cut and paste arrive as clipboard events (see Canvas.tsx).
      if (isMeta || event.altKey) return;

      if (key === "s") {
        event.preventDefault();
        useBoardStore.getState().togglePropertiesOpen();
        return;
      }

      if (key === "0") {
        event.preventDefault();
        resetViewport();
        return;
      }

      if (event.shiftKey && event.code === "Digit1") {
        event.preventDefault();
        onFit();
        return;
      }

      if (key === "+" || key === "=" || key === "-") {
        event.preventDefault();
        const { viewport, setZoom } = useBoardStore.getState();
        setZoom(viewport.zoom * (key === "-" ? 0.9 : 1.1));
        return;
      }

      if (key === "escape") {
        event.preventDefault();
        setTool("select");
        selectElement(null);
        return;
      }

      // F1.13: Help dialog shortcut
      if (event.key === "?" || (key === "/" && event.shiftKey)) {
        event.preventDefault();
        onShowShortcuts?.();
        return;
      }

      if (isLocked) {
        if (key === "h" || key === "v") {
          event.preventDefault();
          setTool(SHORTCUT_TO_TOOL[key]);
        }
        return;
      }

      // F1.6: Z-order controls. Go by the physical key: Shift turns "]" into "}".
      if (event.code === "BracketRight" || event.code === "BracketLeft") {
        event.preventDefault();
        const isForward = event.code === "BracketRight";
        const next = event.shiftKey
          ? (isForward ? bringToFront() : sendToBack())
          : (isForward ? bringForward() : sendBackward());
        if (next) onReplace(next);
        return;
      }

      const nudge = NUDGES[key];
      if (nudge && useBoardStore.getState().selectedElementIds.length > 0) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const next = useBoardStore.getState().nudgeSelected((elements, ids) =>
          moveElements(elements, ids, nudge[0] * step, nudge[1] * step));
        if (next) onReplace(next);
        return;
      }

      const currentSelectedIds = useBoardStore.getState().selectedElementIds;
      const currentSelectedId = useBoardStore.getState().selectedElementId;
      if ((key === "backspace" || key === "delete") && (currentSelectedIds.length > 0 || currentSelectedId)) {
        event.preventDefault();
        const nextElements = deleteSelected();
        if (nextElements) {
          onReplace(nextElements);
        }
        return;
      }

      if (key === "enter" && selectedElementId) {
        const el = useBoardStore.getState().elements.find((e) => e.id === selectedElementId);
        if (el && canHoldText(el)) {
          event.preventDefault();
          useBoardStore.getState().setEditingElementId(el.id);
          return;
        }
      }

      if (key === "x") {
        event.preventDefault();
        onClear();
        return;
      }

      if (key === "i") {
        event.preventDefault();
        document.getElementById("board-image-input")?.click();
        return;
      }

      const nextTool = SHORTCUT_TO_TOOL[key];
      if (nextTool && nextTool !== tool) {
        event.preventDefault();
        setTool(nextTool);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    bringForward,
    bringToFront,
    deleteSelected,
    duplicateSelected,
    onFind,
    onFit,
    onClear,
    onReplace,
    onShowShortcuts,
    redo,
    resetViewport,
    selectElement,
    selectedElementId,
    sendBackward,
    sendToBack,
    setTool,
    tool,
    undo
  ]);
}
