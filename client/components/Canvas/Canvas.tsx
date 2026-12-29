"use client";

import { CommentPins } from "@/components/Comments/CommentPins";
import { CursorLayer } from "@/components/Cursor";
import { useCanvas } from "@/hooks/useCanvas";
import { isOutsideBoard, parseElements, serializeElements } from "@/lib/boardClipboard";
import { createImageElement } from "@/lib/insertImage";
import { canvasSize, viewportCenter } from "@/lib/viewport";
import { useBoardStore } from "@/store/boardStore";
import { useCommentStore } from "@/store/commentStore";
import {
  canHoldText, createElement, elementIntersectsBox, getCombinedBounds, getContrastStrokeColor, getLabelColor,
  getNormalizedBounds,
  wrapShapeText
} from "@/components/Canvas/drawingUtils";
import { BOARD_TEXT_FONT, NOTE_FONT } from "@/components/Canvas/textLayout";
import { MAX_TEXT_LENGTH } from "@shared/validate";
import type { CursorPosition, Point, WhiteboardElement } from "@shared/types";
import { useEffect, useRef, useState } from "react";

type CollaborationApi = {
  emitDraw: (element: WhiteboardElement) => void;
  emitElementUpdate: (element: WhiteboardElement) => void;
  emitCursor: (cursor: Omit<CursorPosition, "userId">) => void;
  emitCursorLeave?: () => void;
  flushPointerUpdates?: () => void;
  emitReplace?: (elements: WhiteboardElement[]) => void;
  emitLaser?: (point: { x: number; y: number }, color?: string) => void;
  requestResync?: () => void;
};

type CanvasProps = {
  collaboration: CollaborationApi;
};

function updateElementText(element: WhiteboardElement, text: string): WhiteboardElement {
  if (element.type !== "text") return { ...element, text };
  const { width, height } = getNormalizedBounds({ ...element, text, width: 0, height: 0 });
  return { ...element, text, width, height };
}

export function Canvas({ collaboration }: CanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const canvas = useCanvas({
    canvasRef,
    containerRef,
    collaboration
  });

  const editingElementId = useBoardStore((state) => state.editingElementId);
  const editingElement = useBoardStore((state) => state.editingElementId
    ? state.elements.find((element) => element.id === state.editingElementId)
    : undefined);
  const viewport = useBoardStore((state) => state.viewport);
  const theme = useBoardStore((state) => state.theme);
  const setEditingElementId = useBoardStore((state) => state.setEditingElementId);
  const setElements = useBoardStore((state) => state.setElements);
  const commitElements = useBoardStore((state) => state.commitElements);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (editingElementId) textareaRef.current?.focus({ preventScroll: true });
  }, [editingElementId]);

  const handleTextBlur = (text: string) => {
    setEditingElementId(null);
    if (!editingElement) return;

    const currentElements = useBoardStore.getState().elements;

    // For pure text elements, delete if empty. For sticky notes, retain.
    // The delete must be a real one (with a tombstone): every keystroke was already sent to the
    // other users, so just dropping the element here would leave an invisible empty box on their
    // screens and in storage, from where it would also come back to this screen.
    if (!text.trim() && editingElement.type === "text") {
      const nextElements = useBoardStore.getState().removeElements([editingElement.id]);
      if (nextElements) collaboration.emitReplace?.(nextElements);
      return;
    }

    const nextElements = currentElements.map((el) =>
      el.id === editingElementId ? updateElementText(el, text) : el
    );

    setElements(nextElements);
    commitElements(nextElements);
    const updatedElement = nextElements.find((e) => e.id === editingElementId);
    if (updatedElement) {
      collaboration.emitElementUpdate(updatedElement);
    }
  };

  const handleDoubleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (useBoardStore.getState().isLocked) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;

    const x = (event.clientX - rect.left - viewport.x) / viewport.zoom;
    const y = (event.clientY - rect.top - viewport.y) / viewport.zoom;

    // Double click to edit text on any shape, sticky note, or text element
    const clickedElement = [...useBoardStore.getState().elements].reverse().find((el) => {
      const b = getNormalizedBounds(el);
      return x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
    });

    if (clickedElement && canHoldText(clickedElement)) {
      setEditingElementId(clickedElement.id);
    }
  };

  // A comment goes where a click ends. Moving the board with the space bar or two fingers is not a click.
  const pressedAt = useRef<Point | null>(null);
  const handleClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const start = pressedAt.current;
    const { tool, elements } = useBoardStore.getState();
    if (tool !== "comment" || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 6) return;
    const rect = event.currentTarget.getBoundingClientRect();
    useCommentStore.getState().startDraft({
      x: (event.clientX - rect.left - viewport.x) / viewport.zoom,
      y: (event.clientY - rect.top - viewport.y) / viewport.zoom
    }, elements);
  };

  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const insertElement = (element: WhiteboardElement) => {
    const state = useBoardStore.getState();
    if (state.isLocked) return;
    commitElements([...state.elements, element]);
    collaboration.emitDraw(element);
    state.setTool("select");
    state.selectElement(element.id);
  };

  const insertImage = async (file: File, center: Point) => {
    setNotice(null);
    try {
      insertElement(await createImageElement(file, center));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not add the image.");
    }
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (useBoardStore.getState().isLocked) return;
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice("Only images can be dropped on the board. To open a board file, use the menu.");
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    void insertImage(file, {
      x: (event.clientX - rect.left - viewport.x) / viewport.zoom,
      y: (event.clientY - rect.top - viewport.y) / viewport.zoom
    });
  };

  // Copy, cut and paste use the browser's own clipboard events. They also work from the browser's
  // Edit menu, and they are the only way to receive an image or elements from another board.
  const lastPaste = useRef({ text: "", count: 0 });
  const clipboardHandlers = useRef<{ copy: (event: ClipboardEvent) => void; paste: (event: ClipboardEvent) => void } | null>(null);
  clipboardHandlers.current = {
    copy(event) {
      const state = useBoardStore.getState();
      const isCut = event.type === "cut";
      if (isOutsideBoard(event.target) || state.selectedElementIds.length === 0 || (isCut && state.isLocked)) return;
      // The user selected text on the page: leave the browser to copy it.
      if (window.getSelection()?.toString()) return;
      state.copySelected();
      event.preventDefault();
      event.clipboardData?.setData("text/plain", serializeElements(useBoardStore.getState().clipboard));
      lastPaste.current = { text: "", count: 0 };
      if (isCut) {
        const remaining = state.deleteSelected();
        if (remaining) collaboration.emitReplace?.(remaining);
      }
    },
    paste(event) {
      const state = useBoardStore.getState();
      if (isOutsideBoard(event.target) || state.isLocked || !event.clipboardData) return;
      const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith("image/"));
      if (image) {
        event.preventDefault();
        void insertImage(image, viewportCenter(state.viewport));
        return;
      }

      const text = event.clipboardData.getData("text/plain");
      const elements = parseElements(text) ?? (text.trim() ? null : state.clipboard);
      if (elements) {
        const bounds = getCombinedBounds(elements);
        if (!bounds) return;
        event.preventDefault();
        const count = lastPaste.current.text === text ? lastPaste.current.count + 1 : 1;
        lastPaste.current = { text, count };
        const offset = { x: 20 * count, y: 20 * count };
        const { width, height } = canvasSize();
        const { x, y, zoom } = state.viewport;
        const isInView = elements.some((element) => elementIntersectsBox(element, {
          x: -x / zoom - offset.x, y: -y / zoom - offset.y, width: width / zoom, height: height / zoom
        }));
        if (!isInView) {
          const center = viewportCenter(state.viewport);
          offset.x = center.x - bounds.x - bounds.width / 2;
          offset.y = center.y - bounds.y - bounds.height / 2;
        }
        const next = state.paste(offset, elements);
        state.setTool("select");
        if (next) collaboration.emitReplace?.(next);
        return;
      }

      event.preventDefault();
      const center = viewportCenter(state.viewport);
      const element = updateElementText(
        createElement("text", center, state.strokeColor, state.strokeWidth),
        text.replace(/\r\n?/g, "\n").trimEnd().slice(0, MAX_TEXT_LENGTH)
      );
      insertElement({ ...element, x: center.x - element.width / 2, y: center.y - element.height / 2 });
    }
  };

  useEffect(() => {
    const copy = (event: ClipboardEvent) => clipboardHandlers.current?.copy(event);
    const paste = (event: ClipboardEvent) => clipboardHandlers.current?.paste(event);
    window.addEventListener("copy", copy);
    window.addEventListener("cut", copy);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("copy", copy);
      window.removeEventListener("cut", copy);
      window.removeEventListener("paste", paste);
    };
  }, []);

  let editorStyle: React.CSSProperties | undefined;
  if (editingElement) {
    const bounds = getNormalizedBounds(editingElement);
    const isText = editingElement.type === "text";
    const isSticky = editingElement.type === "sticky";
    const centered = !isText && !isSticky;
    const fontSize = (editingElement.fontSize || (isSticky ? 18 : isText ? 24 : 16)) * viewport.zoom;
    const lineHeight = fontSize * (isText ? 1.2 : 1.3);
    const lineCount = centered
      ? wrapShapeText(editingElement.text || "", bounds.width, editingElement.fontSize || 16).length
      : (editingElement.text || "").split("\n").length;
    const inset = (isSticky ? 16 : centered ? 8 : 0) * viewport.zoom;
    const height = isSticky ? Math.max(lineHeight, bounds.height * viewport.zoom - inset * 2) : lineCount * lineHeight;
    editorStyle = {
      left: bounds.x * viewport.zoom + viewport.x + inset,
      top: bounds.y * viewport.zoom + viewport.y + (centered ? (bounds.height * viewport.zoom - height) / 2 : inset),
      width: Math.max(12, bounds.width * viewport.zoom - inset * 2 + (isText ? fontSize : 0)),
      height: Math.max(12, height),
      fontFamily: isText ? BOARD_TEXT_FONT : NOTE_FONT,
      fontWeight: centered ? 600 : 400,
      fontSize,
      lineHeight: `${lineHeight}px`,
      textAlign: centered ? "center" : "left",
      color: isSticky ? "#1e293b" : isText ? getContrastStrokeColor(editingElement.strokeColor, theme) : getLabelColor(editingElement, theme)
    };
  }

  return (
    <section
      className="canvas-shell"
      ref={containerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <canvas
        className="board-canvas"
        style={{ touchAction: "none" }}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          pressedAt.current = event.isPrimary && event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
          canvas.handlePointerDown(event);
        }}
        onClick={handleClick}
        onPointerMove={canvas.handlePointerMove}
        onPointerUp={canvas.handlePointerUp}
        onPointerCancel={canvas.handlePointerUp}
        onPointerLeave={(event) => {
          collaboration.emitCursorLeave?.();
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) canvas.handlePointerUp(event);
        }}
        onDoubleClick={handleDoubleClick}
        ref={canvasRef}
        aria-label="Interactive drawing canvas"
        role="region"
      />
      <CommentPins />
      <CursorLayer />
      {notice && <div className="status-banner" role="alert">{notice}</div>}

      {editingElement && (
        <textarea
          key={editingElement.id}
          ref={textareaRef}
          className="canvas-text-editor"
          aria-label="Edit canvas text"
          wrap={editingElement.type === "text" ? "off" : "soft"}
          onBlur={(event) => handleTextBlur(event.currentTarget.value)}
          onChange={(event) => {
            const text = event.currentTarget.value;
            const nextElements = useBoardStore.getState().elements.map((el) =>
              el.id === editingElement.id ? updateElementText(el, text) : el
            );
            setElements(nextElements);
            const target = nextElements.find((el) => el.id === editingElement.id);
            if (target) collaboration.emitElementUpdate(target);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          maxLength={MAX_TEXT_LENGTH}
          defaultValue={editingElement.text}
          style={editorStyle}
        />
      )}
    </section>
  );
}
