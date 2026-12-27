"use client";
import { useEffect, useRef, useState } from "react";
import type { Workshop, WorkshopCommand } from "@shared/workshop";
import { Timer, X } from "lucide-react";
import styles from "./BoardOrganizer.module.css";

export type LiveWorkshop = { boardId: string; state: Workshop; offset: number };
type Props = {
  data: LiveWorkshop | null; owner: boolean; viewer: boolean; open: boolean;
  setOpen: (open: boolean) => void; send: (command: WorkshopCommand) => void;
};

export function WorkshopPanel({ data, owner, viewer, open, setOpen, send }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { timer, poll } = data?.state ?? {};
  const [now, setNow] = useState(Date.now);
  const [minutes, setMinutes] = useState("5");
  const [question, setQuestion] = useState("");
  const [choices, setChoices] = useState("");
  const options = choices.split("\n").map(text => text.trim()).filter(Boolean);
  const valid = options.length >= 2 && options.length <= 8 && new Set(options).size === options.length &&
    options.every(x => x.length <= 100) && question.trim();
  useEffect(() => {
    if (!timer?.endsAt) return;
    setNow(Date.now());
    const interval = setInterval(() => {
      setNow(Date.now());
      if (Date.now() + (data?.offset ?? 0) >= timer.endsAt) clearInterval(interval);
    }, 250);
    return () => clearInterval(interval);
  }, [timer?.endsAt, data?.offset]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  const seconds = Math.max(0, Math.ceil((timer?.remaining || (timer?.endsAt ?? 0) - now - (data?.offset ?? 0)) / 1000));
  const clock = seconds ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0") : "Time’s up";
  const total = poll?.counts.reduce((sum, count) => sum + count, 0) ?? 0;
  return <>
    {!open && (timer || poll) && <button className={styles.live} onClick={() => setOpen(true)}>
      <Timer size={15} /> {timer && clock} {poll && (poll.closed ? "Results" : "Live vote")}
    </button>}
    {open && <dialog ref={dialog} aria-label="Workshop" className={styles.dialog} onCancel={() => setOpen(false)}>
      <div className={styles.body}>
        <header><h2>Workshop</h2><button aria-label="Close workshop" onClick={() => setOpen(false)}><X size={18} /></button></header>
        {!data ? <p role="status">Connecting to the live session…</p> : <>
          <strong>Shared timer</strong>
          {timer ? <footer>
            <strong role="timer">{clock}{timer.remaining > 0 && " paused"}</strong>
            {owner && <>
              {seconds > 0 && <button onClick={() => send({ type: timer.endsAt ? "pause" : "resume" })}>{timer.endsAt ? "Pause" : "Resume"}</button>}
              <button onClick={() => send({ type: "reset" })}>Reset</button>
            </>}
          </footer> : owner ? <form onSubmit={e => { e.preventDefault(); send({ type: "start", seconds: Number(minutes) * 60 }); }}>
            <div className={styles.fields}>
              <label>Minutes<input type="number" required min={1} max={120} value={minutes} onChange={e => setMinutes(e.target.value)} /></label>
              <button className={styles.primary}>Start timer</button>
            </div>
          </form> : <small>Waiting for the host to start a timer.</small>}
          {poll ? <>
            <strong style={{ overflowWrap: "anywhere" }}>{poll.question}</strong>
            <small>{total} {total === 1 ? "vote" : "votes"} · {poll.closed ? "Voting closed" : viewer ? "View only" : "Choose one option. You can change your vote."}</small>
            {poll.options.map((option, index) => <button key={option} className={styles.option} disabled={poll.closed || viewer}
              aria-label={"Vote for " + option} onClick={() => send({ type: "vote", id: poll.id, index })}>
              <span>{option}</span><strong>{poll.counts[index]}</strong>
              <progress max={total || 1} value={poll.counts[index]} />
            </button>)}
            {owner && <button onClick={() => send({ type: poll.closed ? "clear" : "close" })}>
              {poll.closed ? "Clear results" : "Close voting"}
            </button>}
          </> : owner ? <form onSubmit={e => { e.preventDefault(); if (valid) send({ type: "poll", question, options }); }}>
            <label>Poll question<input required maxLength={160} placeholder="What should we prioritize?" value={question} onChange={e => setQuestion(e.target.value)} /></label>
            <label>Choices · 2–8 unique lines, up to 100 characters each<textarea rows={3} maxLength={808} value={choices} onChange={e => setChoices(e.target.value)} /></label>
            <button className={styles.primary} disabled={!valid}>Start vote</button>
          </form> : <small>No active vote.</small>}
        </>}
      </div>
    </dialog>}
  </>;
}
