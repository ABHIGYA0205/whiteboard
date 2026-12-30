"use client";

import {
  canHoldText,
  createElement,
  drawAlignmentGuides,
  drawElement,
  drawMarqueeBox,
  drawMultiSelectionBox,
  elementIntersectsBox,
  getBoundingBoxResizeHandleAtPoint,
  getCombinedBounds,
  getResizeHandleAtPoint,
  hitTestElement,
  isElementVisible,
  moveElements,
  resizeElement,
  resizeElementsGroup,
  BOARD_BACKGROUND,
  topElementAt,
  updateElementDraft,
  getNormalizedBounds
} from "@/components/Canvas/drawingUtils";
import { cloneElements, useBoardStore } from "@/store/boardStore";
import { isOutsideBoard } from "@/lib/boardClipboard";
import { findGuides, snapBox, snapPoint, type Box, type Guide } from "@/lib/snapping";
import { applyWheel, MAX_ZOOM, MIN_ZOOM } from "@/lib/viewport";
import { MAX_ELEMENT_POINTS } from "@shared/validate";
import type {
  CursorPosition,
  Point,
  WhiteboardElement
} from "@shared/types";
import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type RefObject
} from "react";

type CollaborationApi = {
  emitDraw: (element: WhiteboardElement) => void;
  emitDrawProgress?: (progress: {
    elementId: string;
    points: { x: number; y: number }[];
    x: number;
    y: number;
    width: number;
    height: number;
  }) => void;
  emitElementUpdate: (element: WhiteboardElement) => void;
  emitCursor: (cursor: Omit<CursorPosition, "userId">) => void;
  flushPointerUpdates?: () => void;
  emitReplace?: (elements: WhiteboardElement[]) => void;
  emitLaser?: (point: Point, color?: string) => void;
  requestResync?: () => void;
};

type UseCanvasOptions = {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  collaboration: CollaborationApi;
};

type InteractionState =
  | { mode: "idle" }
  | {
      mode: "drawing";
      elementId: string;
      previousElements: WhiteboardElement[];
      isPencil: boolean;
    }
  | {
      mode: "dragging";
      elementIds: string[];
      origin: Point;
      /** Where the drag began. */
      start?: Point;
      /** How far snapping holds the selection away from the pointer. */
      pull?: Point;
      hasMoved?: boolean;
      previousElements: WhiteboardElement[];
    }
  | {
      mode: "resizing";
      elementId: string;
      handle: Corner;
      hasMoved?: boolean;
      previousElements: WhiteboardElement[];
    }
  | {
      mode: "resizing-group";
      elementIds: string[];
      handle: Corner;
      hasMoved?: boolean;
      initialBounds: { x: number; y: number; width: number; height: number };
      initialElements: WhiteboardElement[];
      previousElements: WhiteboardElement[];
    }
  | {
      mode: "box-selecting";
      origin: Point;
      current: Point;
    }
  | { mode: "erasing"; previousElements: WhiteboardElement[] }
  | { mode: "panning"; origin: Point; viewportOrigin: Point }
  | {
      mode: "pinch-pan";
      initialDistance: number;
      initialZoom: number;
      initialCenter: Point;
      viewportOrigin: Point;
    };

type PointerSample = Pick<PointerEvent, "clientX" | "clientY">;
type PointerMove = PointerSample & Pick<PointerEvent, "buttons"> & { snaps: boolean };
type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

const GRID_SIZE = 24;
// Samples closer than this (in screen pixels) add nothing visible to a stroke.
const MIN_SAMPLE_DISTANCE = 0.75;
// A shape smaller than this (in screen pixels) comes from a click, not from drawing.
const MIN_SHAPE_SIZE = 4;
// How close (in screen pixels) something has to be to snap into line.
const SNAP_DISTANCE = 6;

const isLine = (element: WhiteboardElement) => element.type === "line" || element.type === "arrow";

/** The shapes on screen that something can line up with. Lines and pen strokes have no useful edges. */
function snapTargets(elements: WhiteboardElement[], moving: ReadonlySet<string>, area: Box): Box[] {
  return elements
    .filter((element) => !moving.has(element.id) && !isLine(element) && element.type !== "pencil" && elementIntersectsBox(element, area))
    .map(getNormalizedBounds);
}

/** Guides for the two edges that meet in the corner that is being dragged. */
function cornerGuides(box: Box, corner: Corner, targets: Box[]): Guide[] {
  return findGuides(box, targets, {
    x: [corner.includes("left") ? "start" : "end"],
    y: [corner.includes("top") ? "start" : "end"]
  }, false);
}

/** Drops samples that hardly moved. A 1000 Hz mouse sends hundreds of them per second. */
function thinSamples(existing: Point[], samples: Point[], zoom: number): Point[] {
  const minimum = MIN_SAMPLE_DISTANCE / zoom;
  let last = existing[existing.length - 1];
  const kept: Point[] = [];
  for (const sample of samples) {
    if (existing.length + kept.length >= MAX_ELEMENT_POINTS) break;
    if (last && Math.hypot(sample.x - last.x, sample.y - last.y) < minimum) continue;
    kept.push(sample);
    last = sample;
  }
  return kept;
}

export function useCanvas({
  canvasRef,
  containerRef,
  collaboration
}: UseCanvasOptions) {
  const selectedElementIds = useBoardStore((state) => state.selectedElementIds);
  const tool = useBoardStore((state) => state.tool);
  const strokeColor = useBoardStore((state) => state.strokeColor);
  const fillColor = useBoardStore((state) => state.fillColor);
  const strokeWidth = useBoardStore((state) => state.strokeWidth);
  const strokeStyle = useBoardStore((state) => state.strokeStyle);
  const fillStyle = useBoardStore((state) => state.fillStyle);
  const roughness = useBoardStore((state) => state.roughness);
  const roundness = useBoardStore((state) => state.roundness);
  const opacity = useBoardStore((state) => state.opacity);
  const setElements = useBoardStore((state) => state.setElements);
  const commitElements = useBoardStore((state) => state.commitElements);
  const selectElement = useBoardStore((state) => state.selectElement);
  const setViewport = useBoardStore((state) => state.setViewport);
  const isLocked = useBoardStore((state) => state.isLocked);

  const interactionRef = useRef<InteractionState>({ mode: "idle" });
  const lastClickRef = useRef<{ time: number; x: number; y: number; id: string | null }>({
    time: 0,
    x: 0,
    y: 0,
    id: null
  });
  const devicePixelRatioRef = useRef(1);
  const frameRef = useRef<number | null>(null);
  const paintPending = useRef(false);
  const pendingMove = useRef<PointerMove | null>(null);
  const pendingStroke = useRef<PointerSample[]>([]);
  const spaceHeld = useRef(false);
  const guides = useRef<Guide[]>([]);

  function flushPointerMove() {
    const move = pendingMove.current;
    if (!move) return;
    const stroke = pendingStroke.current;
    pendingMove.current = null;
    pendingStroke.current = [];
    applyPointerMove(move, stroke);
    collaboration.flushPointerUpdates?.();
  }

  function scheduleRender() {
    paintPending.current = true;
    scheduleFrame();
  }

  function scheduleFrame() {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      flushPointerMove();
      if (paintPending.current) {
        paintPending.current = false;
        render();
      }
      frameRef.current = null;
      if (useBoardStore.getState().laserPoints.length) {
        useBoardStore.getState().clearExpiredLaserPoints();
        if (useBoardStore.getState().laserPoints.length) scheduleRender();
      }
    });
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;

    if (!canvas || !container) {
      return;
    }

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      devicePixelRatioRef.current = ratio;
      canvas.width = rect.width * ratio;
      canvas.height = rect.height * ratio;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      scheduleRender();
    };

    resizeCanvas();

    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(container);
    canvas.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      observer.disconnect();
      canvas.removeEventListener("wheel", handleWheel);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the callbacks only read refs and the store
  }, [canvasRef, containerRef]);

  const activePointersRef = useRef<Map<number, Point>>(new Map());

  function updateCursor() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { tool, isLocked } = useBoardStore.getState();
    canvas.style.cursor = interactionRef.current.mode === "panning" ? "grabbing"
      : spaceHeld.current || tool === "pan" ? "grab"
      : tool === "select" || isLocked ? "default"
      : tool === "text" ? "text"
      : "crosshair";
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- the callbacks only read refs and the store
  useEffect(updateCursor, [tool, isLocked]);

  // Hold Space to move the board with any tool.
  useEffect(() => {
    const isSpace = (event: KeyboardEvent) => event.code === "Space" && !isOutsideBoard(event.target) &&
      // Space still presses a button that was reached with the keyboard.
      !(event.target instanceof HTMLElement && event.target.closest("button, a") && event.target.matches(":focus-visible"));
    const press = (event: KeyboardEvent) => {
      if (!isSpace(event)) return;
      event.preventDefault();
      spaceHeld.current = true;
      updateCursor();
    };
    const release = (event: KeyboardEvent) => {
      if (event.code !== "Space" || !spaceHeld.current) return;
      event.preventDefault();
      spaceHeld.current = false;
      updateCursor();
    };
    const reset = () => {
      spaceHeld.current = false;
      updateCursor();
    };
    window.addEventListener("keydown", press);
    window.addEventListener("keyup", release);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", press);
      window.removeEventListener("keyup", release);
      window.removeEventListener("blur", reset);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the callbacks only read refs and the store
  }, []);

  useEffect(() => {
    const unsubscribe = useBoardStore.subscribe((state, previous) => {
      if (state.elements !== previous.elements || state.viewport !== previous.viewport ||
          state.selectedElementIds !== previous.selectedElementIds || state.editingElementId !== previous.editingElementId ||
          state.tool !== previous.tool ||
          state.theme !== previous.theme || state.laserPoints !== previous.laserPoints) {
        scheduleRender();
      }
    });
    window.addEventListener("image-loaded", scheduleRender);
    return () => {
      unsubscribe();
      window.removeEventListener("image-loaded", scheduleRender);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the callbacks only read refs and the store
  }, []);

  const render = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");

    if (!canvas || !context) {
      return;
    }

    const { elements: currentElements, viewport: currentViewport, tool, theme, selectedElementId, selectedElementIds, editingElementId } =
      useBoardStore.getState();
    const ratio = devicePixelRatioRef.current;

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = BOARD_BACKGROUND[theme];
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.save();
    context.translate(currentViewport.x, currentViewport.y);
    context.scale(currentViewport.zoom, currentViewport.zoom);
    drawGrid(context, canvas.width / ratio, canvas.height / ratio, currentViewport, theme);

    const isSingleSelection = selectedElementIds.length === 1;
    const isMultiSelection = selectedElementIds.length > 1;
    const visibleArea = {
      x: -currentViewport.x / currentViewport.zoom,
      y: -currentViewport.y / currentViewport.zoom,
      width: canvas.width / ratio / currentViewport.zoom,
      height: canvas.height / ratio / currentViewport.zoom
    };

    for (const element of currentElements) {
      if (!isElementVisible(element, visibleArea)) continue;
      drawElement(
        context,
        element,
        isSingleSelection && element.id === selectedElementId && element.id !== editingElementId,
        tool === "select" && interactionRef.current.mode !== "drawing",
        theme,
        { hideText: element.id === editingElementId, zoom: currentViewport.zoom }
      );
    }

    if (isMultiSelection && tool === "select" && interactionRef.current.mode !== "drawing") {
      const selected = new Set(selectedElementIds);
      const selectedEls = currentElements.filter((el) => selected.has(el.id));
      drawMultiSelectionBox(context, selectedEls, currentViewport.zoom, theme);
    }

    if (interactionRef.current.mode === "box-selecting") {
      const box = {
        x: Math.min(interactionRef.current.origin.x, interactionRef.current.current.x),
        y: Math.min(interactionRef.current.origin.y, interactionRef.current.current.y),
        width: Math.abs(interactionRef.current.current.x - interactionRef.current.origin.x),
        height: Math.abs(interactionRef.current.current.y - interactionRef.current.origin.y)
      };
      drawMarqueeBox(context, box);
    }

    drawAlignmentGuides(context, guides.current, currentViewport.zoom, theme);

    // F2.5: Render glowing laser pointer trail
    const laserPoints = useBoardStore.getState().laserPoints;
    const now = Date.now();
    for (const lp of laserPoints) {
      const age = now - lp.time;
      if (age > 1200) continue;
      const alpha = 1 - age / 1200;
      context.save();
      context.shadowColor = lp.color;
      context.shadowBlur = 12;
      context.fillStyle = lp.color;
      context.globalAlpha = alpha;
      context.beginPath();
      context.arc(lp.x, lp.y, 6 * alpha, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }

    context.restore();
  };

  const getCanvasPoint = (
    event: PointerSample,
    rect = canvasRef.current?.getBoundingClientRect(),
    currentViewport = useBoardStore.getState().viewport
  ) => {

    if (!rect) {
      return { x: 0, y: 0 };
    }

    return {
      x: (event.clientX - rect.left - currentViewport.x) / currentViewport.zoom,
      y: (event.clientY - rect.top - currentViewport.y) / currentViewport.zoom
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    flushPointerMove();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}

    activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    // Multi-touch detection (2 or more touches -> pinch zoom and two-finger pan)
    if (activePointersRef.current.size >= 2) {
      // If we were drawing a draft stroke with the first touch, cancel and discard it!
      if (interactionRef.current.mode === "drawing") {
        const state = useBoardStore.getState();
        const remaining = state.removeElements([interactionRef.current.elementId]);
        if (remaining) collaboration.emitReplace?.(remaining);
      }

      guides.current = [];
      useBoardStore.getState().setActiveElementIds([]);
      const pts = Array.from(activePointersRef.current.values());
      const p1 = pts[0];
      const p2 = pts[1];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const center = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const currentViewport = useBoardStore.getState().viewport;

      interactionRef.current = {
        mode: "pinch-pan",
        initialDistance: Math.max(dist, 1),
        initialZoom: currentViewport.zoom,
        initialCenter: center,
        viewportOrigin: { x: currentViewport.x, y: currentViewport.y }
      };
      return;
    }

    const point = getCanvasPoint(event);
    const currentElements = useBoardStore.getState().elements;
    const currentViewport = useBoardStore.getState().viewport;
    if (event.button === 1 || event.button === 2 || spaceHeld.current || tool === "pan") {
      interactionRef.current = {
        mode: "panning",
        origin: { x: event.clientX, y: event.clientY },
        viewportOrigin: { x: currentViewport.x, y: currentViewport.y }
      };
      updateCursor();
      return;
    }

    if (isLocked || tool === "image" || tool === "comment") {
      return;
    }

    const activeElement = topElementAt(point, currentElements);

    if (tool === "select") {
      // 1. Check resize handle on multi-selection bounding box
      if (selectedElementIds.length > 1) {
        const selectedEls = currentElements.filter((el) => selectedElementIds.includes(el.id));
        const groupBounds = getCombinedBounds(selectedEls);
        if (groupBounds) {
          const groupHandle = getBoundingBoxResizeHandleAtPoint(point, groupBounds, currentViewport.zoom);
          if (groupHandle) {
            useBoardStore.getState().setActiveElementIds(selectedElementIds);
            interactionRef.current = {
              mode: "resizing-group",
              elementIds: [...selectedElementIds],
              handle: groupHandle,
              initialBounds: groupBounds,
              initialElements: selectedEls,
              hasMoved: false,
              previousElements: currentElements
            };
            return;
          }
        }
      }

      // 2. Check resize handle on single selected element
      if (selectedElementIds.length === 1) {
        const currentlySelected = currentElements.find((el) => el.id === selectedElementIds[0]);
        if (currentlySelected) {
          const handle = getResizeHandleAtPoint(point, currentlySelected, currentViewport.zoom);
          if (handle) {
            useBoardStore.getState().setActiveElementIds([currentlySelected.id]);
            interactionRef.current = {
              mode: "resizing",
              elementId: currentlySelected.id,
              handle,
              hasMoved: false,
              previousElements: currentElements
            };
            return;
          }
        }
      }

      // 3. Check active element hit
      if (activeElement) {
        const now = Date.now();
        const isDoubleTap =
          lastClickRef.current.id === activeElement.id &&
          now - lastClickRef.current.time < 380 &&
          Math.hypot(point.x - lastClickRef.current.x, point.y - lastClickRef.current.y) < 20;

        lastClickRef.current = { time: now, x: point.x, y: point.y, id: activeElement.id };

        if (
          isDoubleTap && canHoldText(activeElement)
        ) {
          event.preventDefault();
          useBoardStore.getState().setEditingElementId(activeElement.id);
          selectElement(activeElement.id);
          return;
        }

        // Shift + Click: toggle element in/out of selection
        if (event.shiftKey) {
          const isAlreadySelected = selectedElementIds.includes(activeElement.id);
          const nextIds = isAlreadySelected
            ? selectedElementIds.filter((id) => id !== activeElement.id)
            : [...selectedElementIds, activeElement.id];
          selectElement(nextIds);
          useBoardStore.getState().setActiveElementIds(nextIds);
          interactionRef.current = {
            mode: "dragging",
            elementIds: nextIds,
            origin: point,
            hasMoved: false,
            previousElements: currentElements
          };
          return;
        }

        // Alt+drag: Duplicate selection immediately on drag!
        if (event.altKey) {
          const targetIds = selectedElementIds.includes(activeElement.id) ? selectedElementIds : [activeElement.id];
          const idSet = new Set(targetIds);
          const toClone = currentElements.filter((el) => idSet.has(el.id));
          const clones = cloneElements(toClone, { x: 0, y: 0 });
          const cloneIds = clones.map((c) => c.id);
          const nextElements = [...currentElements, ...clones];
          setElements(nextElements);
          selectElement(cloneIds);
          useBoardStore.getState().setActiveElementIds(cloneIds);
          interactionRef.current = {
            mode: "dragging",
            elementIds: cloneIds,
            origin: point,
            hasMoved: false,
            previousElements: currentElements
          };
          return;
        }

        // Click on element: if already in selection, keep multi-selection for group drag!
        if (selectedElementIds.includes(activeElement.id)) {
          useBoardStore.getState().setActiveElementIds(selectedElementIds);
          interactionRef.current = {
            mode: "dragging",
            elementIds: selectedElementIds,
            origin: point,
            hasMoved: false,
            previousElements: currentElements
          };
          return;
        }

        // Otherwise select only this element
        useBoardStore.getState().setActiveElementIds([activeElement.id]);
        selectElement(activeElement.id);
        interactionRef.current = {
          mode: "dragging",
          elementIds: [activeElement.id],
          origin: point,
          hasMoved: false,
          previousElements: currentElements
        };
        return;
      }

      // 4. Clicked on empty canvas -> Marquee box selection!
      lastClickRef.current = { time: Date.now(), x: point.x, y: point.y, id: null };
      if (!event.shiftKey) {
        selectElement(null);
      }
      interactionRef.current = {
        mode: "box-selecting",
        origin: point,
        current: point
      };
      scheduleRender();
      return;
    }

    if (tool === "eraser") {
      interactionRef.current = {
        mode: "erasing",
        previousElements: currentElements
      };
      eraseAtPoint(point);
      return;
    }

    const shapeOptions = { strokeStyle, fillStyle, roughness, roundness, opacity };

    if (tool === "text") {
      event.preventDefault(); // Prevent mousedown from firing and stealing focus back from the textarea
      const element = createElement(tool, point, strokeColor, strokeWidth, fillColor, shapeOptions);
      element.text = "";
      element.width = 100; // default initial width
      element.height = element.fontSize || 24;
      
      const newElements = [...currentElements, element];
      setElements(newElements);
      collaboration.emitDraw(element);
      useBoardStore.getState().setEditingElementId(element.id);
      selectElement(null);
      useBoardStore.getState().setTool("select");
      return;
    }

    if (tool === "laser") {
      useBoardStore.getState().addLaserPoint(point, strokeColor);
      collaboration.emitLaser?.(point, strokeColor);
      scheduleRender();
      return;
    }

    if (tool === "sticky") {
      const element = createElement("sticky", point, strokeColor, 1, fillColor !== "transparent" ? fillColor : "#fef08a", shapeOptions);
      const newElements = [...currentElements, element];
      setElements(newElements);
      commitElements(newElements);
      collaboration.emitDraw(element);
      useBoardStore.getState().setEditingElementId(element.id);
      selectElement(element.id);
      useBoardStore.getState().setTool("select");
      return;
    }

    const element = createElement(tool, point, strokeColor, strokeWidth, fillColor, shapeOptions);
    if (tool === "arrow" || tool === "line") {
      const nearShape = currentElements.slice().reverse().find((el) => {
        if (el.type === "line" || el.type === "arrow" || el.type === "pencil") return false;
        const b = getNormalizedBounds(el);
        return (
          point.x >= b.x - 20 &&
          point.x <= b.x + b.width + 20 &&
          point.y >= b.y - 20 &&
          point.y <= b.y + b.height + 20
        );
      });
      if (nearShape) {
        element.startBinding = { elementId: nearShape.id };
      }
    }
    useBoardStore.getState().setActiveElementIds([element.id]);
    setElements([...currentElements, element]);
    interactionRef.current = {
      mode: "drawing",
      elementId: element.id,
      previousElements: currentElements,
      isPencil: element.type === "pencil"
    };
    collaboration.emitDraw(element);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(event.pointerId)) {
      activePointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }

    // Holding Ctrl or Cmd places something freely.
    const move = { clientX: event.clientX, clientY: event.clientY, buttons: event.buttons, snaps: !event.ctrlKey && !event.metaKey };
    const interaction = interactionRef.current;
    if (interaction.mode === "erasing") {
      applyPointerMove(move, []);
      return;
    }

    pendingMove.current = move;
    if (interaction.mode === "drawing" && interaction.isPencil) {
      const coalesced = event.nativeEvent.getCoalescedEvents?.();
      for (const { clientX, clientY } of coalesced?.length ? coalesced : [move]) {
        pendingStroke.current.push({ clientX, clientY });
      }
    }
    scheduleFrame();
  };

  function applyPointerMove(event: PointerMove, stroke: PointerSample[]) {
    if (interactionRef.current.mode === "pinch-pan") {
      if (activePointersRef.current.size >= 2) {
        const pts = Array.from(activePointersRef.current.values());
        const p1 = pts[0];
        const p2 = pts[1];
        const currentDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const currentCenter = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        const pinch = interactionRef.current;

        const scale = currentDist / pinch.initialDistance;
        const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinch.initialZoom * scale));

        const worldX = (pinch.initialCenter.x - pinch.viewportOrigin.x) / pinch.initialZoom;
        const worldY = (pinch.initialCenter.y - pinch.viewportOrigin.y) / pinch.initialZoom;

        const newViewportX = currentCenter.x - worldX * newZoom;
        const newViewportY = currentCenter.y - worldY * newZoom;

        setViewport({
          x: newViewportX,
          y: newViewportY,
          zoom: newZoom
        });
      }
      return;
    }

    const { elements: currentElements, viewport: currentViewport, tool, strokeColor } = useBoardStore.getState();
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const point = getCanvasPoint(event, bounds, currentViewport);
    collaboration.emitCursor(point);

    if (tool === "laser" && event.buttons > 0) {
      useBoardStore.getState().addLaserPoint(point, strokeColor);
      collaboration.emitLaser?.(point, strokeColor);
      scheduleRender();
      return;
    }

    const interaction = interactionRef.current;

    if (interaction.mode === "idle") {
      return;
    }

    if (interaction.mode === "panning") {
      setViewport({
        ...currentViewport,
        x:
          interaction.viewportOrigin.x +
          event.clientX - interaction.origin.x,
        y:
          interaction.viewportOrigin.y +
          event.clientY - interaction.origin.y
      });
      return;
    }

    guides.current = [];
    const tolerance = SNAP_DISTANCE / currentViewport.zoom;
    const targetsFor = (moving: ReadonlySet<string>) => event.snaps ? snapTargets(currentElements, moving, {
      x: -currentViewport.x / currentViewport.zoom,
      y: -currentViewport.y / currentViewport.zoom,
      width: bounds.width / currentViewport.zoom,
      height: bounds.height / currentViewport.zoom
    }) : [];

    if (interaction.mode === "drawing") {
      const index = currentElements.findIndex((element) => element.id === interaction.elementId);
      if (index < 0) return;

      const points = thinSamples(
        currentElements[index].points,
        stroke.map((sample) => getCanvasPoint(sample, bounds, currentViewport)),
        currentViewport.zoom
      );
      if (interaction.isPencil && points.length === 0) return;
      const draft = currentElements[index];
      const targets = interaction.isPencil || isLine(draft) ? [] : targetsFor(new Set([draft.id]));
      const snapped = snapPoint(point, targets, tolerance);
      // Close to where it began, a new shape follows the pointer. Snapping there would make it flat.
      const end = {
        x: Math.abs(point.x - draft.x) > tolerance * 2 ? snapped.x : point.x,
        y: Math.abs(point.y - draft.y) > tolerance * 2 ? snapped.y : point.y
      };
      const element = updateElementDraft(draft, end, points);
      if (targets.length) {
        guides.current = cornerGuides(
          getNormalizedBounds(element),
          `${element.height < 0 ? "top" : "bottom"}-${element.width < 0 ? "left" : "right"}`,
          targets
        );
      }
      const nextElements = currentElements.slice();
      nextElements[index] = element;
      setElements(nextElements);

      if (element.type === "pencil" && collaboration.emitDrawProgress) {
        collaboration.emitDrawProgress({
          elementId: element.id,
          points,
          x: element.x,
          y: element.y,
          width: element.width,
          height: element.height
        });
      } else {
        collaboration.emitElementUpdate(element);
      }
      return;
    }

    if (interaction.mode === "box-selecting") {
      interactionRef.current = {
        ...interaction,
        current: point
      };
      const box = {
        x: Math.min(interaction.origin.x, point.x),
        y: Math.min(interaction.origin.y, point.y),
        width: Math.abs(point.x - interaction.origin.x),
        height: Math.abs(point.y - interaction.origin.y)
      };

      if (box.width > 4 || box.height > 4) {
        const matched = currentElements
          .filter((el) => elementIntersectsBox(el, box))
          .map((el) => el.id);
        selectElement(matched);
      }
      scheduleRender();
      return;
    }

    if (interaction.mode === "dragging") {
      const deltaX = point.x - interaction.origin.x;
      const deltaY = point.y - interaction.origin.y;
      if (Math.abs(deltaX) > 1 || Math.abs(deltaY) > 1) {
        interaction.hasMoved = true;
      }
      if (!interaction.hasMoved) {
        return;
      }
      const idSet = new Set(interaction.elementIds);
      const start = interaction.start ?? interaction.origin;
      const lastPull = interaction.pull ?? { x: 0, y: 0 };
      let pull = { x: 0, y: 0 };
      // A click with an unsteady hand is not a drag, so it must not make a shape jump.
      if (interaction.pull || Math.hypot(point.x - start.x, point.y - start.y) > tolerance) {
        const selected = currentElements.filter((element) => idSet.has(element.id));
        const shapes = selected.filter((element) => !isLine(element));
        const box = getCombinedBounds(shapes.length ? shapes : selected);
        if (box) {
          const free = { ...box, x: box.x + deltaX - lastPull.x, y: box.y + deltaY - lastPull.y };
          const snap = snapBox(free, targetsFor(idSet), tolerance);
          pull = { x: snap.dx, y: snap.dy };
          guides.current = snap.guides;
        }
      }
      // Lines attached to a moved shape follow with the attached end.
      const nextElements = moveElements(currentElements, idSet, deltaX - lastPull.x + pull.x, deltaY - lastPull.y + pull.y);
      setElements(nextElements);
      interactionRef.current = {
        ...interaction,
        origin: point,
        start,
        pull
      };
      scheduleRender();
      const updatedElements = nextElements.filter((element, index) => element !== currentElements[index]);
      updatedElements.forEach((el) => collaboration.emitElementUpdate(el));
      return;
    }

    if (interaction.mode === "resizing") {
      interaction.hasMoved = true;
      const current = currentElements.find((element) => element.id === interaction.elementId);
      const targets = current && !isLine(current) ? targetsFor(new Set([current.id])) : [];
      const corner = snapPoint(point, targets, tolerance);
      const nextElements = currentElements.map((element) =>
        element.id === interaction.elementId
          ? resizeElement(element, interaction.handle, corner)
          : element
      );
      setElements(nextElements);
      const element = nextElements.find(
        (candidate) => candidate.id === interaction.elementId
      );
      if (element) {
        guides.current = cornerGuides(getNormalizedBounds(element), interaction.handle, targets);
        collaboration.emitElementUpdate(element);
      }
      return;
    }

    if (interaction.mode === "resizing-group") {
      interaction.hasMoved = true;
      const idSet = new Set(interaction.elementIds);
      const targetInitialEls = interaction.initialElements.filter((el) =>
        idSet.has(el.id)
      );
      const targets = targetsFor(idSet);
      const resizedTargets = resizeElementsGroup(
        targetInitialEls,
        interaction.initialBounds,
        interaction.handle,
        snapPoint(point, targets, tolerance)
      );
      const resizedBounds = getCombinedBounds(resizedTargets);
      if (resizedBounds) guides.current = cornerGuides(resizedBounds, interaction.handle, targets);
      const targetMap = new Map(resizedTargets.map((el) => [el.id, el]));

      const nextElements = currentElements.map((el) =>
        targetMap.get(el.id) || el
      );
      setElements(nextElements);
      resizedTargets.forEach((el) => collaboration.emitElementUpdate(el));
      return;
    }

    if (interaction.mode === "erasing") {
      eraseAtPoint(point);
    }
  }

  const handlePointerUp = (event?: ReactPointerEvent<HTMLCanvasElement>) => {
    flushPointerMove();
    if (event?.pointerId !== undefined) {
      activePointersRef.current.delete(event.pointerId);
    }

    if (event?.currentTarget && event.pointerId !== undefined) {
      try {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
      } catch {}
    }

    if (interactionRef.current.mode === "pinch-pan") {
      if (activePointersRef.current.size < 2) {
        interactionRef.current = { mode: "idle" };
      }
      return;
    }

    const interaction = interactionRef.current;
    if (guides.current.length) {
      guides.current = [];
      scheduleRender();
    }
    useBoardStore.getState().setActiveElementIds([]);
    if (interaction.mode === "drawing") {
      const current = useBoardStore.getState().elements;
      let drawnEl = current.find((element) => element.id === interaction.elementId);
      const minimum = MIN_SHAPE_SIZE / useBoardStore.getState().viewport.zoom;
      if (drawnEl && !interaction.isPencil && Math.abs(drawnEl.width) < minimum && Math.abs(drawnEl.height) < minimum) {
        // A click without a drag would leave a shape that nobody can see. Peers already have the draft.
        const remaining = useBoardStore.getState().removeElements([drawnEl.id]);
        if (remaining) collaboration.emitReplace?.(remaining);
        interactionRef.current = { mode: "idle" };
        return;
      }
      if (drawnEl && (drawnEl.type === "arrow" || drawnEl.type === "line")) {
        const endPoint = { x: drawnEl.x + drawnEl.width, y: drawnEl.y + drawnEl.height };
        const nearShape = current.slice().reverse().find((el) => {
          if (el.id === interaction.elementId || el.type === "line" || el.type === "arrow" || el.type === "pencil") return false;
          const b = getNormalizedBounds(el);
          return (
            endPoint.x >= b.x - 20 &&
            endPoint.x <= b.x + b.width + 20 &&
            endPoint.y >= b.y - 20 &&
            endPoint.y <= b.y + b.height + 20
          );
        });
        if (nearShape) {
          const bound = { ...drawnEl, endBinding: { elementId: nearShape.id } };
          drawnEl = bound;
          const updated = current.map((element) => element.id === bound.id ? bound : element);
          useBoardStore.getState().setElements(updated);
        }
      }
      if (drawnEl) {
        collaboration.emitDraw(drawnEl);
      }
      commitElements(
        useBoardStore.getState().elements,
        interaction.previousElements
      );
      selectElement(null);
    }

    if (
      (interaction.mode === "dragging" ||
        interaction.mode === "resizing" ||
        interaction.mode === "resizing-group") &&
      interaction.hasMoved
    ) {
      commitElements(
        useBoardStore.getState().elements,
        interaction.previousElements
      );
      collaboration.emitReplace?.(useBoardStore.getState().elements);
    }

    if (interaction.mode === "box-selecting") {
      scheduleRender();
    }

    if (interaction.mode === "erasing") {
      const nextElements = useBoardStore.getState().elements;
      commitElements(
        nextElements,
        interaction.previousElements
      );
      collaboration.emitReplace?.(nextElements);
    }

    interactionRef.current = { mode: "idle" };
    if (interaction.mode === "panning") updateCursor();
  };

  function handleWheel(event: WheelEvent) {
    event.preventDefault();

    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    setViewport(applyWheel(useBoardStore.getState().viewport, event, pointer));
  }

  return { handlePointerDown, handlePointerMove, handlePointerUp };

  function eraseAtPoint(point: Point) {
    const nextElements = useBoardStore.getState().eraseAtPoint(point, hitTestElement);
    if (nextElements) {
      collaboration.emitReplace?.(nextElements);
    }
  }
}

function drawGrid(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  viewport: { x: number; y: number; zoom: number },
  theme: "dark" | "light" = "dark"
) {
  // Dots, like on dotted paper. Zoomed out, only every second or fourth one is drawn, so they never crowd.
  let step = GRID_SIZE;
  while (step * viewport.zoom < 22) step *= 2;
  const size = (step * viewport.zoom < 60 ? 1.7 : 2.4) / viewport.zoom;
  const startX = Math.floor(-viewport.x / viewport.zoom / step) * step;
  const startY = Math.floor(-viewport.y / viewport.zoom / step) * step;
  const endX = (width - viewport.x) / viewport.zoom;
  const endY = (height - viewport.y) / viewport.zoom;

  context.beginPath();
  for (let x = startX; x <= endX; x += step) {
    for (let y = startY; y <= endY; y += step) context.rect(x - size / 2, y - size / 2, size, size);
  }
  context.fillStyle = theme === "dark" ? "rgba(196, 181, 253, 0.2)" : "rgba(84, 56, 170, 0.2)";
  context.fill();
}
