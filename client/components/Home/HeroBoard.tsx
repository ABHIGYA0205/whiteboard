"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ArrowRight, Eraser } from "lucide-react";
import { tracePencil } from "@/components/Canvas/strokePath";
import { newId } from "@/lib/id";
import type { Point, WhiteboardElement } from "@shared/types";
import styles from "./HeroBoard.module.css";

// Every stroke takes the next ink.
const INKS = ["#ffe14d", "#ff9fc6", "#7ff0b8", "#8fdcff"];
const STROKE_WIDTH = 5;

type Stroke = { color: string; points: Point[] };

function Pointer({ name, className }: { name: string; className: string }) {
  return (
    <span className={`${styles.pointer} ${className}`}>
      <svg width="22" height="24" viewBox="0 0 18 20" aria-hidden="true"><path d="M1 1 L6 19 L9.5 12 L17 10.5 Z" /></svg>
      <span>{name}</span>
    </span>
  );
}

/** The top of the home page. It is a board: visitors can draw on it, drag its notes, and keep the drawing. */
export function HeroBoard({ children, isBusy, onOpen }: {
  children: ReactNode;
  isBusy: boolean;
  onOpen: (trigger: HTMLElement, elements: WhiteboardElement[]) => void;
}) {
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const drawing = useRef<{ pointerId: number; stroke: Stroke } | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);

  function paint() {
    const context = canvas.current?.getContext("2d");
    if (!canvas.current || !context) return;
    const ratio = window.devicePixelRatio || 1;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, canvas.current.width, canvas.current.height);
    context.lineWidth = STROKE_WIDTH;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const { color, points } of strokes.current) {
      context.strokeStyle = color;
      context.beginPath();
      tracePencil(context, points);
      context.stroke();
    }
  }

  useEffect(() => {
    if (!section.current) return;
    const observer = new ResizeObserver(() => {
      if (!canvas.current || !section.current) return;
      const ratio = window.devicePixelRatio || 1;
      canvas.current.width = section.current.clientWidth * ratio;
      canvas.current.height = section.current.clientHeight * ratio;
      paint();
    });
    observer.observe(section.current);
    return () => observer.disconnect();
  }, []);

  const pointFrom = (event: { clientX: number; clientY: number }): Point => {
    const rect = section.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  function startStroke(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary || isBusy) return;
    if ((event.target as Element).closest("a, button, [data-note]")) return;
    const stroke = { color: INKS[strokes.current.length % INKS.length], points: [pointFrom(event)] };
    drawing.current = { pointerId: event.pointerId, stroke };
    strokes.current.push(stroke);
    event.currentTarget.setPointerCapture(event.pointerId);
    paint();
  }

  function extendStroke(event: ReactPointerEvent<HTMLElement>) {
    const active = drawing.current;
    if (active?.pointerId !== event.pointerId) return;
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const sample of samples.length ? samples : [event]) {
      const point = pointFrom(sample);
      const last = active.stroke.points[active.stroke.points.length - 1];
      if (Math.hypot(point.x - last.x, point.y - last.y) >= 1) active.stroke.points.push(point);
    }
    paint();
  }

  function endStroke(event: ReactPointerEvent<HTMLElement>) {
    const active = drawing.current;
    if (active?.pointerId !== event.pointerId) return;
    drawing.current = null;
    // A plain click, or a touch that turned into scrolling, is not a drawing.
    if (active.stroke.points.length < 3 || event.type === "pointercancel") {
      strokes.current = strokes.current.filter((stroke) => stroke !== active.stroke);
      paint();
    }
    setStrokeCount(strokes.current.length);
  }

  function dragNote(event: ReactPointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    const note = event.currentTarget;
    const startX = event.clientX - Number(note.dataset.x ?? 0);
    const startY = event.clientY - Number(note.dataset.y ?? 0);
    note.setPointerCapture(event.pointerId);
    note.dataset.held = "true";
    const move = (next: PointerEvent) => {
      note.dataset.x = String(next.clientX - startX);
      note.dataset.y = String(next.clientY - startY);
      note.style.translate = `${note.dataset.x}px ${note.dataset.y}px`;
    };
    const release = () => {
      delete note.dataset.held;
      note.removeEventListener("pointermove", move);
      note.removeEventListener("pointerup", release);
      note.removeEventListener("pointercancel", release);
    };
    note.addEventListener("pointermove", move);
    note.addEventListener("pointerup", release);
    note.addEventListener("pointercancel", release);
  }

  function clear() {
    strokes.current = [];
    setStrokeCount(0);
    paint();
  }

  function openAsBoard(trigger: HTMLElement) {
    onOpen(trigger, strokes.current.map(({ color, points }) => ({
      id: newId(),
      type: "pencil",
      x: points[0].x,
      y: points[0].y,
      width: points[points.length - 1].x - points[0].x,
      height: points[points.length - 1].y - points[0].y,
      strokeColor: color,
      strokeWidth: STROKE_WIDTH,
      points
    })));
  }

  return (
    <section ref={section} className={styles.hero} aria-labelledby="home-title"
      onPointerDown={startStroke} onPointerMove={extendStroke} onPointerUp={endStroke} onPointerCancel={endStroke}>
      <div className={styles.inner}>
        <div className={styles.copy}>{children}</div>
        <div className={styles.scene} aria-hidden="true">
          <svg className={styles.links} viewBox="0 0 560 460" preserveAspectRatio="none">
            <path pathLength={1} d="M196 118 C250 92 290 118 336 158" />
            <path pathLength={1} d="M316 148 L337 159 L333 135" />
            <path pathLength={1} d="M356 286 C330 330 288 350 236 346" />
            <path pathLength={1} d="M256 330 L235 346 L257 361" />
          </svg>
          <span data-note className={`${styles.note} ${styles.yellow}`} onPointerDown={dragNote}>What if signup took one click?</span>
          <span data-note className={`${styles.note} ${styles.pink}`} onPointerDown={dragNote}>Yes! Let’s test it on Friday</span>
          <span data-note className={`${styles.note} ${styles.mint}`} onPointerDown={dragNote}>I’ll sketch the screens</span>
          <Pointer name="Maya" className={styles.maya} />
          <Pointer name="Arjun" className={styles.arjun} />
        </div>
      </div>
      <canvas ref={canvas} className={styles.ink} aria-hidden="true" />
      <div className={styles.tray} data-drawn={strokeCount > 0}>
        {strokeCount === 0 ? <p>This is a real board. Draw on it.</p> : (
          <>
            <button type="button" className={styles.keep} disabled={isBusy} onClick={(event) => openAsBoard(event.currentTarget)}>
              Keep drawing on a board <ArrowRight size={18} />
            </button>
            <button type="button" className={styles.clear} disabled={isBusy} onClick={clear} aria-label="Clear the drawing" title="Clear the drawing">
              <Eraser size={18} />
            </button>
          </>
        )}
      </div>
    </section>
  );
}
