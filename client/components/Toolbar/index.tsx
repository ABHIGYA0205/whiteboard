"use client";

import { TOOL_OPTIONS } from "@/components/Canvas/tools";
import { exportSketchForAi, getContrastStrokeColor, getNormalizedBounds } from "@/components/Canvas/drawingUtils";
import { resolveImageUrl } from "@/lib/api";
import { createImageElement } from "@/lib/insertImage";
import { newId } from "@/lib/id";
import { viewportCenter } from "@/lib/viewport";
import { pickSketchElements } from "@/lib/sketchSelection";
import { useBoardStore } from "@/store/boardStore";
import { useState, useEffect, useRef } from "react";
import type { ToolType, WhiteboardElement } from "@shared/types";
import { AiImageModal } from "@/components/Modals/AiImageModal";
import {
  MousePointer2,
  Hand,
  Pencil,
  Square,
  Circle,
  Minus,
  MoveUpRight,
  Type,
  Eraser,
  Lock,
  Image as ImageIcon,
  StickyNote,
  Crosshair,
  LayoutTemplate,
  Workflow,
  Wand2,
  Diamond,
  MessageCircle,
  MoreHorizontal,
  X
} from "lucide-react";

const TOOL_ICONS: Record<string, React.ReactNode> = {
  select: <MousePointer2 size={18} />,
  pan: <Hand size={18} />,
  pencil: <Pencil size={18} />,
  rectangle: <Square size={18} />,
  diamond: <Diamond size={18} />,
  circle: <Circle size={18} />,
  line: <Minus size={18} />,
  arrow: <MoveUpRight size={18} />,
  text: <Type size={18} />,
  sticky: <StickyNote size={18} />,
  image: <ImageIcon size={18} />,
  eraser: <Eraser size={18} />,
  laser: <Crosshair size={18} />,
  comment: <MessageCircle size={18} />
};

type Tool = { id: ToolType; label: string; shortcut: string };
const option = (id: ToolType): Tool => TOOL_OPTIONS.find((candidate) => candidate.id === id)!;

// What you reach for together stands together.
const TOOL_GROUPS: Tool[][] = [
  [option("select"), option("pan")],
  [option("pencil"), option("eraser"), option("text"), option("sticky")],
  [option("rectangle"), option("diamond"), option("circle"), option("arrow"), option("line")],
  [option("image"), option("comment"), option("laser")]
];
// A phone shows the first ones, and the rest behind a button.
const PRIMARY_TOOLS = [option("select"), option("pan"), option("pencil"), option("rectangle"), option("text")];
const SECONDARY_TOOLS = TOOL_GROUPS.flat().filter((candidate) => !PRIMARY_TOOLS.includes(candidate));

type ToolbarProps = {
  collaboration?: {
    emitDraw: (element: WhiteboardElement) => void;
    emitReplace: (elements: WhiteboardElement[]) => void;
    emitElementUpdate: (element: WhiteboardElement) => void;
  };
  onOpenTemplates?: () => void;
  onOpenAiDiagram?: () => void;
  isViewer?: boolean;
};

export function Toolbar({ collaboration, onOpenTemplates, onOpenAiDiagram, isViewer = false }: ToolbarProps) {
  const [imageError, setImageError] = useState<string | null>(null);
  const [isAiImageModalOpen, setIsAiImageModalOpen] = useState(false);
  const [modalPrompt, setModalPrompt] = useState("");
  const [modalSketchBase64, setModalSketchBase64] = useState<string | undefined>(undefined);
  const [modalIsClusterUsed, setModalIsClusterUsed] = useState(false);
  const [modalBounds, setModalBounds] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  const [isMoreOpen, setIsMoreOpen] = useState(false);

  const moreDropdownRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (moreDropdownRef.current && !moreDropdownRef.current.contains(event.target as Node)) {
        setIsMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, []);

  const strokeColor = useBoardStore((state) => state.strokeColor);
  const selectedElementId = useBoardStore((state) => state.selectedElementId);
  const selectedElementIds = useBoardStore((state) => state.selectedElementIds);
  const tool = useBoardStore((state) => state.tool);
  const setTool = useBoardStore((state) => state.setTool);
  const commitElements = useBoardStore((state) => state.commitElements);
  const selectElement = useBoardStore((state) => state.selectElement);
  const isLocked = useBoardStore((state) => state.isLocked);
  const setIsLocked = useBoardStore((state) => state.setIsLocked);
  const isPropertiesOpen = useBoardStore((state) => state.isPropertiesOpen);
  const togglePropertiesOpen = useBoardStore((state) => state.togglePropertiesOpen);

  useEffect(() => {
    if (isViewer && tool !== "select" && tool !== "pan") {
      setTool("select");
    }
  }, [isViewer, tool, setTool]);

  const isToolDisabled = (toolId: string) => isViewer && toolId !== "select" && toolId !== "pan";

  const handleImageFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || isViewer || isLocked) return;

    setImageError(null);
    try {
      const element = await createImageElement(file, viewportCenter(useBoardStore.getState().viewport));
      const state = useBoardStore.getState();
      if (state.isLocked) return;
      commitElements([...state.elements, element]);
      collaboration?.emitDraw(element);
      setTool("select");
      selectElement(element.id);
    } catch (error) {
      setImageError(error instanceof Error ? error.message : "Could not add the image.");
    }
  };

  const handleEnhance = () => {
    const { elements } = useBoardStore.getState();
    const activeSelectedIds = selectedElementIds.length > 0
      ? selectedElementIds
      : (selectedElementId ? [selectedElementId] : []);

    const selection = pickSketchElements(elements, activeSelectedIds);
    const targetElements = selection.some((el) => el.type !== "text" && el.type !== "sticky") ? selection : [];
    // The cluster rule was used when the sketch is not (part of) the selection, for example because
    // only a picture was selected.
    const selectedIdSet = new Set(activeSelectedIds);
    const isClusterUsed = targetElements.length > 0 && !targetElements.some((el) => selectedIdSet.has(el.id));

    let detectedPrompt = selection.find((el) => activeSelectedIds.includes(el.id) && el.text?.trim())?.text?.trim() ?? "";
    let sketchBase64: string | undefined = undefined;
    let bounds: { x: number; y: number; width: number; height: number } | null = null;

    if (targetElements.length > 0) {
      const sketchResult = exportSketchForAi(targetElements);
      sketchBase64 = sketchResult?.dataUrl || undefined;

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const el of targetElements) {
        const b = getNormalizedBounds(el);
        if (el.type === "pencil" && el.points && el.points.length > 0) {
          for (const pt of el.points) {
            minX = Math.min(minX, pt.x);
            minY = Math.min(minY, pt.y);
            maxX = Math.max(maxX, pt.x);
            maxY = Math.max(maxY, pt.y);
          }
        } else {
          minX = Math.min(minX, b.x);
          minY = Math.min(minY, b.y);
          maxX = Math.max(maxX, b.x + b.width);
          maxY = Math.max(maxY, b.y + b.height);
        }
      }

      if (minX !== Infinity && maxX !== -Infinity) {
        bounds = {
          x: minX,
          y: minY,
          width: maxX - minX,
          height: maxY - minY
        };
      }

      // Check for nearby text to suggest prompt
      const textElements = elements.filter(
        (el) =>
          (el.type === "text" || el.type === "sticky" || el.type === "rectangle") &&
          el.text?.trim()
      );

      if (!detectedPrompt && textElements.length > 0 && bounds) {
        const clusterCenter = {
          x: bounds.x + bounds.width / 2,
          y: bounds.y + bounds.height / 2
        };

        let minDistance = Infinity;
        for (const textEl of textElements) {
          const textBox = getNormalizedBounds(textEl);
          const textCenter = {
            x: textBox.x + textBox.width / 2,
            y: textBox.y + textBox.height / 2
          };
          const distance = Math.hypot(
            clusterCenter.x - textCenter.x,
            clusterCenter.y - textCenter.y
          );

          if (distance < minDistance && textEl.text) {
            minDistance = distance;
            detectedPrompt = textEl.text.trim();
          }
        }
      }
    }

    setModalPrompt(detectedPrompt);
    setModalSketchBase64(sketchBase64);
    setModalIsClusterUsed(isClusterUsed);
    setModalBounds(bounds);
    setIsAiImageModalOpen(true);
  };

  const handleImageGenerated = (imageUrl: string, naturalWidth: number, naturalHeight: number) => {
    const { viewport } = useBoardStore.getState();
    // 2.4: Size: Height = clamp(sketch bounding-box height, 240, 600), or 400 without sketch.
    // Width = height * naturalWidth / naturalHeight. Never stretch.
    const targetHeight = modalBounds
      ? Math.min(600, Math.max(240, modalBounds.height))
      : 400;
    const aspect = naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : 1;
    const targetWidth = targetHeight * aspect;

    // Position: 40 px to the right of the sketch bounding box, top-aligned. Without a sketch, keep viewport position.
    const originX = modalBounds
      ? modalBounds.x + modalBounds.width + 40
      : -viewport.x / viewport.zoom + 220;
    const originY = modalBounds
      ? modalBounds.y
      : -viewport.y / viewport.zoom + 160;

    const finalImageUrl = resolveImageUrl(imageUrl);

    const imgEl: WhiteboardElement = {
      id: newId(),
      type: "image",
      x: originX,
      y: originY,
      width: targetWidth,
      height: targetHeight,
      strokeColor: "#ffffff",
      strokeWidth: 1,
      imageUrl: finalImageUrl,
      points: []
    };

    // Never remove or replace elements. Append one image element with commitElements, emitDraw, select it.
    const nextElements = [...useBoardStore.getState().elements, imgEl];
    commitElements(nextElements);
    collaboration?.emitDraw(imgEl);
    setTool("select");
    selectElement(imgEl.id);
  };

  const theme = useBoardStore((state) => state.theme);
  const ink = getContrastStrokeColor(strokeColor, theme);

  const choose = (id: ToolType) => {
    if (isToolDisabled(id)) return;
    setIsMoreOpen(false);
    if (id === "image") imageInputRef.current?.click();
    else setTool(id);
  };

  const toolButton = ({ id, label, shortcut }: Tool) => (
    <button key={id} type="button" className={`tool-button ${tool === id ? "active" : ""}`} disabled={isToolDisabled(id)}
      onClick={() => choose(id)} title={`${label} (${shortcut})`} aria-label={`${label} tool, shortcut ${shortcut}`}>
      {TOOL_ICONS[id]}
    </button>
  );

  const styleButton = !isViewer && (
    <button type="button" className="tool-button tool-ink" data-open={isPropertiesOpen} onClick={() => togglePropertiesOpen()}
      title="Color and style (S)" aria-label="Color and style" aria-expanded={isPropertiesOpen}>
      <span style={{ background: ink }} />
    </button>
  );

  const lockLabel = isLocked ? "Unlock board" : "Lock board";
  const helpers = [
    { label: "Templates", icon: <LayoutTemplate size={18} />, run: () => onOpenTemplates?.(), name: "Open Whiteboard Templates" },
    { label: "Create diagram", icon: <Workflow size={18} />, run: () => onOpenAiDiagram?.(), name: "Generate editable diagram from text prompt" },
    { label: "Generate image", icon: <Wand2 size={18} />, run: handleEnhance, name: "Generate image", disabled: isViewer }
  ];

  return (
    <>
      <input type="file" id="board-image-input" ref={imageInputRef} style={{ display: "none" }} accept="image/*" onChange={handleImageFileChange} />

      <nav className="top-toolbar" aria-label="Drawing tools">
        <div className="toolbar-full">
          {TOOL_GROUPS.map((group, index) => (
            <div className="tool-group" key={index}>
              {group.map(toolButton)}
              {index === 1 && styleButton}
            </div>
          ))}
          <div className="tool-group">
            {helpers.map(({ label, icon, run, name, disabled }) => (
              <button key={label} type="button" className="tool-button" onClick={run} disabled={disabled} title={label} aria-label={name}>{icon}</button>
            ))}
            <button type="button" className={`tool-button ${isLocked ? "active" : ""}`} title={lockLabel} aria-label={lockLabel}
              onClick={() => setIsLocked(!isLocked)}>
              <Lock size={17} />
            </button>
          </div>
        </div>

        <div className="toolbar-compact">
          {PRIMARY_TOOLS.map(toolButton)}
          {styleButton}
          <div className="more-menu-wrapper" ref={moreDropdownRef}>
            <button type="button" className={`tool-button tool-more-btn ${SECONDARY_TOOLS.some(({ id }) => id === tool) ? "active" : ""}`}
              onClick={() => setIsMoreOpen(!isMoreOpen)} title="More tools" aria-label="More tools and actions" aria-expanded={isMoreOpen}>
              {/* The tool in hand stays visible, also when it came from the menu. */}
              {SECONDARY_TOOLS.some(({ id }) => id === tool) ? TOOL_ICONS[tool] : <MoreHorizontal size={20} />}
            </button>

            {isMoreOpen && (
              <div className="more-tools-popover" role="menu" aria-label="More tools">
                <div className="more-tools-grid">
                  {SECONDARY_TOOLS.map(({ id, label, shortcut }) => (
                    <button key={id} type="button" className={`more-tool-item ${tool === id ? "active" : ""}`} disabled={isToolDisabled(id)}
                      onClick={() => choose(id)} aria-label={`${label} tool, shortcut ${shortcut}`}>
                      {TOOL_ICONS[id]}<span>{label}</span>
                    </button>
                  ))}
                </div>
                <div className="more-tools-actions">
                  {helpers.map(({ label, icon, run, name, disabled }) => (
                    <button key={label} type="button" onClick={() => { setIsMoreOpen(false); run(); }} disabled={disabled} aria-label={name}>
                      {icon}<span>{label}</span>
                    </button>
                  ))}
                  <button type="button" onClick={() => { setIsLocked(!isLocked); setIsMoreOpen(false); }} aria-label={lockLabel}>
                    <Lock size={18} /><span>{lockLabel}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </nav>

      {/* Floating error notification below toolbar */}
      {imageError && (
        <div
          style={{
            position: "fixed",
            top: "68px",
            left: "50%",
            transform: "translateX(-50%)",
            background: "rgba(38, 18, 22, 0.95)",
            backdropFilter: "blur(14px)",
            WebkitBackdropFilter: "blur(14px)",
            border: "1px solid rgba(239, 68, 68, 0.5)",
            color: "#fca5a5",
            padding: "8px 16px",
            borderRadius: "10px",
            fontSize: "12px",
            fontWeight: 500,
            zIndex: 120,
            boxShadow: "0 10px 30px rgba(0, 0, 0, 0.5)",
            display: "flex",
            alignItems: "center",
            gap: "8px"
          }}
          role="alert"
        >
          <span>{imageError}</span>
          <button type="button" aria-label="Dismiss image error" onClick={() => setImageError(null)}><X size={16} /></button>
        </div>
      )}

      {/* Modern AI Image Generation & Enhancement Modal */}
      <AiImageModal
        isOpen={isAiImageModalOpen}
        onClose={() => setIsAiImageModalOpen(false)}
        initialPrompt={modalPrompt}
        sketchBase64={modalSketchBase64}
        isClusterUsed={modalIsClusterUsed}
        onGenerate={handleImageGenerated}
      />
    </>
  );
}
