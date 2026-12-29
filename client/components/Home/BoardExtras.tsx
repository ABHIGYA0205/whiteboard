"use client";

import { useEffect, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import styles from "./BoardExtras.module.css";

const POLL = [
  { label: "Friday 16 January", voters: ["Maya", "Arjun", "Sofia", "Ben", "Lin"] },
  { label: "Monday 19 January", voters: ["Tom", "Aisha", "Noor"] },
  { label: "After the holidays", voters: ["Eli"] }
];
const MINUTES = [1, 3, 5];
const TICKS = 60;

function Diagram({ steps, isVertical }: { steps: string[]; isVertical: boolean }) {
  // Sideways the steps rise and fall a little, so that the line between them can curve.
  const nodes = steps.map((label, index) => {
    const width = isVertical ? 200 : Math.min(150, Math.max(92, label.length * 8.6 + 36));
    return { label, width, index };
  });
  const gap = 58;
  const total = nodes.reduce((sum, { width }) => sum + width, 0) + gap * (nodes.length - 1);
  const placed = nodes.map((node, index) => {
    const before = nodes.slice(0, index).reduce((sum, { width }) => sum + width + gap, 0);
    return isVertical
      ? { ...node, x: 20, y: 8 + index * 88 }
      : { ...node, x: (840 - total) / 2 + before, y: 88 + (nodes.length > 1 ? (index % 2 ? 36 : -36) : 0) };
  });
  return (
    <svg className={isVertical ? styles.vertical : styles.horizontal}
      viewBox={isVertical ? `0 0 240 ${nodes.length * 88 - 26}` : "0 22 840 180"} aria-hidden="true">
      {placed.slice(1).map((to, index) => {
        const from = placed[index];
        const [x1, y1, x2, y2] = isVertical
          ? [120, from.y + 46, 120, to.y - 7]
          : [from.x + from.width, from.y + 23, to.x - 7, to.y + 23];
        const bend = isVertical ? 0 : 30;
        return (
          <g key={index} className={styles.link}>
            <path pathLength={1} d={`M${x1} ${y1} C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`} />
            <path d={isVertical ? `M${x2 - 4} ${y2 - 4} L${x2} ${y2 + 1} L${x2 + 4} ${y2 - 4}` : `M${x2 - 4} ${y2 - 4} L${x2 + 1} ${y2} L${x2 - 4} ${y2 + 4}`} />
          </g>
        );
      })}
      {placed.map(({ label, width, x, y, index }) => (
        <g key={index} className={styles.step} data-last={index === placed.length - 1}>
          <rect x={x} y={y} width={width} height="46" rx="9" />
          <text x={x + width / 2} y={y + 28} textAnchor="middle">{label}</text>
        </g>
      ))}
    </svg>
  );
}

function DiagramDemo() {
  const [text, setText] = useState("Research, Sketch, Prototype, Test, Launch");
  const typed = text.split(",").map((step) => step.trim()).filter(Boolean).slice(0, 5)
    .map((step) => step.length > 14 ? step.slice(0, 13).trimEnd() + "…" : step);
  const steps = typed.length ? typed : ["First step"];
  return (
    <div className={styles.diagram}>
      <div className={styles.sheet} role="img" aria-label={"Diagram: " + steps.join(", then ")}>
        <Diagram steps={steps} isVertical={false} />
        <Diagram steps={steps} isVertical />
      </div>
      <div className={styles.caption}>
        <div>
          <h3>Diagrams from a sentence</h3>
          <p>List the steps and get shapes you can move, edit and restyle.</p>
        </div>
        <label>
          <span>Steps, separated by commas</span>
          <input value={text} maxLength={90} spellCheck={false} onChange={(event) => setText(event.target.value)} />
        </label>
      </div>
    </div>
  );
}

function PollDemo() {
  const [vote, setVote] = useState<number | null>(null);
  const options = POLL.map(({ label, voters }, index) => ({ label, voters: vote === index ? ["You", ...voters] : voters }));
  const total = options.reduce((sum, { voters }) => sum + voters.length, 0);
  const most = Math.max(...options.map(({ voters }) => voters.length));
  return (
    <div className={styles.poll}>
      <h3>Polls</h3>
      <p>Everyone sees the result as votes come in.</p>
      <div role="group" aria-label="When do we launch?">
        <strong>When do we launch?</strong>
        {options.map(({ label, voters }, index) => (
          <button key={label} type="button" aria-pressed={vote === index} data-leads={voters.length === most}
            aria-label={`${label}, ${voters.length} votes`} onClick={() => setVote(vote === index ? null : index)}>
            <span className={styles.option}>
              <span className={styles.mark} />{label}
              <span className={styles.voters}>{voters.slice(0, 4).map((name) => <i key={name} data-you={name === "You"}>{name[0]}</i>)}</span>
              <b>{Math.round((voters.length / total) * 100)}%</b>
            </span>
            <span className={styles.track}><span style={{ transform: `scaleX(${voters.length / total})` }} /></span>
          </button>
        ))}
      </div>
    </div>
  );
}

function TimerDemo() {
  const [minutes, setMinutes] = useState(3);
  const [left, setLeft] = useState(180);
  const [isRunning, setIsRunning] = useState(false);
  useEffect(() => {
    if (!isRunning) return;
    const timeout = window.setTimeout(() => {
      setLeft(left - 1);
      if (left <= 1) setIsRunning(false);
    }, 1000);
    return () => window.clearTimeout(timeout);
  }, [isRunning, left]);
  const reset = (next = minutes) => {
    setMinutes(next);
    setLeft(next * 60);
    setIsRunning(false);
  };
  const elapsed = Math.floor((1 - left / (minutes * 60)) * TICKS);
  return (
    <div className={styles.timer}>
      <h3>Shared timer</h3>
      <p>One countdown on every screen.</p>
      <div className={styles.dial}>
        <svg viewBox="-60 -60 120 120" aria-hidden="true">
          {Array.from({ length: TICKS }, (_, tick) => (
            <line key={tick} y1={tick % 5 ? -52 : -49} y2={-57} transform={`rotate(${tick * (360 / TICKS)})`} data-past={tick < elapsed} />
          ))}
        </svg>
        <span role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      </div>
      <div className={styles.controls}>
        <button type="button" className={styles.play} aria-label={isRunning ? "Pause the timer" : "Start the timer"}
          onClick={() => { if (left === 0) setLeft(minutes * 60); setIsRunning(!isRunning); }}>
          {isRunning ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <div role="group" aria-label="Length">
          {MINUTES.map((length) => (
            <button key={length} type="button" aria-pressed={minutes === length} onClick={() => reset(length)}>{length} min</button>
          ))}
        </div>
        <button type="button" aria-label="Reset the timer" onClick={() => reset()}><RotateCcw size={16} /></button>
      </div>
    </div>
  );
}

/** Three tools of the board, small but working. */
export function BoardExtras() {
  return (
    <section className={styles.extras} aria-labelledby="extras-title">
      <div className={styles.intro}>
        <h2 id="extras-title">Run the whole meeting on it</h2>
        <p>Decide, keep time and map out what comes next without leaving the board. These work, so try them.</p>
      </div>
      <div className={styles.frame}>
        <DiagramDemo />
        <PollDemo />
        <TimerDemo />
      </div>
    </section>
  );
}
