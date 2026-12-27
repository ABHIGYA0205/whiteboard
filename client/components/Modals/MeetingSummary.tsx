"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Sparkles } from "lucide-react";
import { useBoardStore } from "@/store/boardStore";
import { meetingSource, summarizeMeeting } from "@/lib/meeting";
import styles from "./BoardOrganizer.module.css";

export function MeetingSummary({ title }: { title: string }) {
  const [notes, setNotes] = useState("");
  const [result, setResult] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function generate() {
    const source = meetingSource(useBoardStore.getState().elements, notes);
    if (!source.lines.length && !source.actions.length) {
      setStatus("Add board text or paste meeting notes first.");
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    setStatus("Preparing your summary on this device…");
    try {
      const output = await summarizeMeeting(title, source, request.signal);
      setResult(output.content);
      setStatus((output.generated ? "On-device AI draft. Review before sharing." :
        "Local outline from your notes and actions. No AI generated text.") +
        (output.partial ? " Only part of the source fit." : ""));
    } catch {
      setStatus("Summary stopped. You can try again.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <small>Summarize board text and optional meeting notes on this device. Your browser may download an AI model. Unsupported browsers get a local outline.</small>
    <textarea rows={4} maxLength={12000} value={notes} aria-label="Meeting notes" disabled={busy}
      placeholder="Paste a transcript or add notes…" onChange={e => setNotes(e.target.value)} />
    {status && <small role="status">{status}</small>}
    {result && <textarea aria-label="Meeting summary" rows={8} value={result} onChange={e => setResult(e.target.value)} />}
    <footer>
      {result && <button onClick={async () => {
        try { await navigator.clipboard.writeText(result); setStatus("Summary copied."); }
        catch { setStatus("Select the summary above to copy it manually."); }
      }}><Copy size={15} /> Copy summary</button>}
      {busy ? <button onClick={() => pending.current?.abort()}>Cancel</button> :
        <button className={styles.primary} onClick={generate}><Sparkles size={15} /> Generate summary</button>}
    </footer>
  </>;
}
