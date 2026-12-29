"use client";

import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import styles from "./BoardExtras.module.css";

const POLL = [{ label: "Friday", votes: 5 }, { label: "Monday", votes: 3 }, { label: "Next month", votes: 1 }];
const TIMER_SECONDS = 180;
const DEFAULT_STEPS = "Idea, Sketch, Test, Launch";

function PollTile() {
  const [vote, setVote] = useState<number | null>(null);
  const counts = POLL.map(({ votes }, index) => votes + (vote === index ? 1 : 0));
  const total = counts.reduce((sum, count) => sum + count, 0);
  return (
    <article className={`${styles.tile} ${styles.poll}`}>
      <h3>Settle it with a poll</h3>
      <div role="group" aria-label="When do we launch?">
        <p>When do we launch?</p>
        {POLL.map(({ label }, index) => (
          <button key={label} type="button" aria-pressed={vote === index} onClick={() => setVote(vote === index ? null : index)}>
            <span className={styles.bar} style={{ transform: `scaleX(${counts[index] / total})` }} />
            <span>{label}</span><span>{counts[index]}</span>
          </button>
        ))}
      </div>
    </article>
  );
}

function TimerTile() {
  const [left, setLeft] = useState(TIMER_SECONDS);
  const [isRunning, setIsRunning] = useState(false);
  useEffect(() => {
    if (!isRunning) return;
    const timeout = window.setTimeout(() => {
      setLeft(left - 1);
      if (left <= 1) setIsRunning(false);
    }, 1000);
    return () => window.clearTimeout(timeout);
  }, [isRunning, left]);
  const toggle = () => {
    if (left === 0) setLeft(TIMER_SECONDS);
    setIsRunning(!isRunning);
  };
  return (
    <article className={`${styles.tile} ${styles.timer}`}>
      <h3>Keep everyone on time</h3>
      <div className={styles.dial}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r="52" />
          <circle cx="60" cy="60" r="52" pathLength={1} strokeDasharray="1" strokeDashoffset={1 - left / TIMER_SECONDS} />
        </svg>
        <span role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
      </div>
      <button type="button" onClick={toggle}>
        {isRunning ? <Pause size={17} /> : <Play size={17} />} {isRunning ? "Pause" : "Start"} the timer
      </button>
    </article>
  );
}

function DiagramTile() {
  const [text, setText] = useState(DEFAULT_STEPS);
  const steps = text.split(",").map((step) => step.trim()).filter(Boolean).slice(0, 5);
  return (
    <article className={`${styles.tile} ${styles.diagram}`}>
      <h3>Type the steps, get the diagram</h3>
      <label>
        <span>Steps, separated by commas</span>
        <input value={text} maxLength={90} spellCheck={false} onChange={(event) => setText(event.target.value)} />
      </label>
      <ol>{(steps.length ? steps : ["Your first step"]).map((step, index) => <li key={index}><span>{step}</span></li>)}</ol>
    </article>
  );
}

/** Three board features that can be tried without opening a board. */
export function BoardExtras() {
  return (
    <section className={styles.extras} aria-labelledby="extras-title">
      <h2 id="extras-title">More than a place to draw</h2>
      <div className={styles.tiles}>
        <PollTile />
        <TimerTile />
        <DiagramTile />
      </div>
    </section>
  );
}
