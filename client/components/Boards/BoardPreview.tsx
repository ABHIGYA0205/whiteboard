"use client";

import { useEffect, useRef, useState } from "react";
import { Link2Off } from "lucide-react";
import { drawElement, getCombinedBounds } from "@/components/Canvas/drawingUtils";
import { getBoardPreviews } from "@/lib/api";
import { useBoardStore } from "@/store/boardStore";
import { sortByLayer } from "@shared/layers";
import { MAX_PREVIEWS_PER_REQUEST, type WhiteboardElement } from "@shared/types";
import styles from "./Boards.module.css";

type Content = WhiteboardElement[] | null;

// Kept while the app is open, so going back to this page draws at once. A change to the board gives a new key.
const known = new Map<string, Promise<Content>>();
let waiting: { id: string; done: (content: Content) => void }[] = [];

/** Cards that scroll into view together share one request. */
function loadPreview(id: string, editedAt: number | null): Promise<Content> {
  const key = `${id} ${editedAt}`;
  let content = known.get(key);
  if (!content) {
    content = new Promise((done) => {
      if (!waiting.length) window.setTimeout(sendWaiting, 40);
      waiting.push({ id, done });
    });
    known.set(key, content);
    void content.then((result) => { if (!result) known.delete(key); });
  }
  return content;
}

function sendWaiting() {
  const all = waiting;
  waiting = [];
  for (let start = 0; start < all.length; start += MAX_PREVIEWS_PER_REQUEST) {
    const group = all.slice(start, start + MAX_PREVIEWS_PER_REQUEST);
    getBoardPreviews(group.map(({ id }) => id)).then(
      ({ previews }) => group.forEach(({ id, done }) => done(previews[id] ?? null)),
      () => group.forEach(({ done }) => done(null))
    );
  }
}

function draw(canvas: HTMLCanvasElement, elements: WhiteboardElement[], theme: "dark" | "light") {
  const context = canvas.getContext("2d");
  const bounds = getCombinedBounds(elements);
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!context || !bounds || !width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const margin = Math.min(width, height) * 0.11;
  const zoom = Math.min(0.75, (width - margin * 2) / bounds.width, (height - margin * 2) / bounds.height);
  context.scale(ratio, ratio);
  context.translate((width - bounds.width * zoom) / 2 - bounds.x * zoom, (height - bounds.height * zoom) / 2 - bounds.y * zoom);
  context.scale(zoom, zoom);
  for (const element of elements) {
    // Lines of a large board would be too thin to see.
    drawElement(context, { ...element, strokeWidth: Math.max(element.strokeWidth, 1 / zoom) }, false, false, theme, { zoom });
  }
}

/** A small drawing of what is on the board. It loads when the card comes close to the screen. */
export function BoardPreview({ id, editedAt, hasAccess }: { id: string; editedAt: number | null; hasAccess: boolean }) {
  const frame = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const theme = useBoardStore((state) => state.theme);
  const [elements, setElements] = useState<Content | undefined>(undefined);

  useEffect(() => {
    if (!hasAccess || editedAt === null) return;
    let isActive = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      void loadPreview(id, editedAt).then((content) => { if (isActive) setElements(content && sortByLayer(content)); });
    }, { rootMargin: "300px" });
    observer.observe(frame.current!);
    return () => {
      isActive = false;
      observer.disconnect();
    };
  }, [id, editedAt, hasAccess]);

  useEffect(() => {
    if (!elements?.length || !canvas.current) return;
    const target = canvas.current;
    const redraw = () => draw(target, elements, theme);
    const observer = new ResizeObserver(redraw);
    observer.observe(target);
    // Pictures and fonts can arrive after the first drawing.
    window.addEventListener("image-loaded", redraw);
    void document.fonts?.ready.then(redraw);
    return () => {
      observer.disconnect();
      window.removeEventListener("image-loaded", redraw);
    };
  }, [elements, theme]);

  return (
    <span ref={frame} className={styles.preview} data-state={!hasAccess ? "closed" : elements ? "ready" : elements === null ? "failed" : "loading"}
      aria-hidden="true">
      {elements && elements.length > 0 && <canvas ref={canvas} />}
      {elements?.length === 0 && <span className={styles.blank}>Nothing on it yet</span>}
      {!hasAccess && <span className={styles.blank}><Link2Off size={20} /> The link has stopped working</span>}
    </span>
  );
}
