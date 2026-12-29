"use client";

import { useRef, type CSSProperties, type ReactNode } from "react";
import { useScrollProgress } from "@/hooks/useScrollProgress";
import styles from "./BoardStory.module.css";

const STEPS = [
  { title: "Start with a rough sketch", detail: "Draw freehand, add shapes, or paste a screenshot to think on top of." },
  { title: "Bring everyone in", detail: "Send one link. Cursors and notes show up live, with no account needed." },
  { title: "Turn notes into a flow", detail: "Drag them into order. Arrows stay attached when you move things around." },
  { title: "Leave with a to-do list", detail: "Tick notes off together, then copy the recap into your team chat." }
];
// Where each step begins, in scroll progress. The keyframes in the stylesheet use the same points.
const STEP_STARTS = [0, 0.24, 0.5, 0.76];

/** A line that is drawn between two points of the scroll. */
function Ink({ d, from, to, className }: { d: string; from: number; to: number; className?: string }) {
  return (
    <path d={d} pathLength={1} className={`${styles.ink} ${className ?? ""}`}
      style={{ "--from": from, "--span": to - from } as CSSProperties} />
  );
}

function Pointer({ name, className }: { name: string; className: string }) {
  return (
    <g className={className}>
      <path d="M0 0 L5 19 L9.5 12 L17.5 10.5 Z" />
      <rect x="13" y="17" width={name.length * 9 + 17} height="25" rx="7" />
      <text x="21" y="34">{name}</text>
    </g>
  );
}

function Note({ className, color, lines, tickFrom, children }: {
  className: string; color: string; lines: string[]; tickFrom: number; children?: ReactNode;
}) {
  return (
    <g className={className}>
      <rect className={styles.paper} width="190" height="122" rx="8" style={{ fill: color }} />
      {lines.map((line, index) => <text key={line} className={styles.noteText} x="18" y={37 + index * 27}>{line}</text>)}
      <g className={styles.task}>
        <rect x="18" y="83" width="22" height="22" rx="5" />
        <Ink d="M23 94 L28 99.500 L36 88" from={tickFrom} to={tickFrom + 0.035} className={styles.tick} />
      </g>
      {children}
    </g>
  );
}

function LiveBoard() {
  return (
    <svg className={styles.board} viewBox="0 0 720 540" role="img"
      aria-label="A board where a sketch becomes three notes, then a connected flow of finished tasks with a recap">
      <defs>
        <pattern id="story-grid" width="36" height="36" patternUnits="userSpaceOnUse">
          <path d="M36 0H0V36" className={styles.grid} />
        </pattern>
      </defs>
      <rect width="720" height="540" fill="url(#story-grid)" />

      {/* The sketch: a rough page with a picture, two lines of text and a circled button. */}
      <Ink d="M52 44 C130 38 220 42 296 40 C300 110 297 200 299 268 C220 272 130 267 50 271 C53 200 48 120 52 44" from={0.01} to={0.07} />
      <Ink d="M51 76 C130 72 220 78 298 74" from={0.07} to={0.09} />
      <Ink d="M74 98 C120 95 160 99 190 97 C192 125 189 150 191 172 C150 175 110 171 73 173 C75 150 72 120 74 98" from={0.09} to={0.125} />
      <Ink d="M76 170 C100 146 112 132 124 134 C138 138 142 156 152 154 C164 150 172 134 188 124" from={0.125} to={0.145} />
      <Ink d="M212 110 C232 106 252 113 276 108" from={0.145} to={0.155} />
      <Ink d="M212 136 C230 133 244 139 262 135" from={0.155} to={0.165} />
      <Ink d="M112 208 C150 205 200 209 236 206 C240 218 238 230 237 240 C200 243 150 239 111 242 C109 230 113 220 112 208" from={0.165} to={0.19} />
      <Ink d="M176 188 C250 184 268 204 262 228 C254 258 180 262 128 256 C82 250 80 214 104 200 C130 186 190 184 232 194" from={0.195} to={0.23} className={styles.accentInk} />

      <Ink d="M226 412 C238 407 246 407 258 411 M248 402 L259 411 L248 420" from={0.66} to={0.69} />
      <Ink d="M457 412 C469 407 477 407 489 411 M479 402 L490 411 L479 420" from={0.7} to={0.73} />

      <Note className={styles.noteOne} color="var(--blue)" lines={["Rewrite the", "signup page"]} tickFrom={0.81}>
        <Pointer name="Maya" className={styles.maya} />
      </Note>
      <Note className={styles.noteTwo} color="var(--pink)" lines={["Test it with", "5 customers"]} tickFrom={0.855}>
        <Pointer name="Arjun" className={styles.arjun} />
      </Note>
      <Note className={styles.noteThree} color="var(--yellow)" lines={["Ship it", "on Friday"]} tickFrom={0.9} />
      <g className={styles.recap}>
        <rect className={styles.recapPaper} x="352" y="50" width="326" height="212" rx="12" />
        <text className={styles.recapTitle} x="376" y="90">Launch plan</text>
        <text className={styles.recapCount} x="654" y="90" textAnchor="end">3 of 3 done</text>
        {["Rewrite the signup page", "Test it with 5 customers", "Ship it on Friday"].map((task, index) => (
          <g key={task} transform={`translate(376 ${122 + index * 43})`}>
            <path className={styles.recapTick} d="M1 9 L7 15 L17 2" />
            <text className={styles.recapTask} x="31" y="15">{task}</text>
          </g>
        ))}
      </g>
      <Pointer name="You" className={styles.you} />
    </svg>
  );
}

/** A board that is drawn while the visitor scrolls. */
export function BoardStory({ action }: { action: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const list = useRef<HTMLOListElement>(null);
  useScrollProgress(
    section,
    (rect, viewportHeight) => -rect.top / Math.max(1, rect.height - viewportHeight),
    (progress) => {
      const active = STEP_STARTS.filter((start) => progress >= start).length - 1;
      if (list.current && list.current.dataset.step !== String(active)) list.current.dataset.step = String(active);
    }
  );

  return (
    <section id="how-it-works" ref={section} className={styles.story} aria-labelledby="story-title">
      <div className={styles.stage}>
        <div className={styles.copy}>
          <h2 id="story-title">
            From first <span className={styles.marked}>scribble
              <svg viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
                <Ink d="M3 11C22 2 32 18 50 9S80 17 98 9S128 17 146 9S176 16 197 7" from={0} to={0.1} />
              </svg></span> to <span className={styles.marked}>finished plan
              <svg viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true">
                <Ink d="M3 10C60 5 130 5 197 8" from={0.93} to={0.97} /><Ink d="M190 14C130 11 70 12 14 16" from={0.97} to={1} />
              </svg></span>
          </h2>
          <ol ref={list} className={styles.steps}>
            {STEPS.map(({ title, detail }) => (
              <li key={title}>
                <strong><span>{title}</span></strong>
                <p>{detail.split(" ").map((word, index) => (
                  <span key={index} style={{ "--word": index } as CSSProperties}>{word} </span>
                ))}</p>
              </li>
            ))}
          </ol>
          {action}
        </div>
        <LiveBoard />
      </div>
    </section>
  );
}
