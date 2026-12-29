"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Crosshair, ListChecks, Pencil, Plus, Search, X } from "lucide-react";
import type { WhiteboardElement } from "@shared/types";
import { newId } from "@/lib/id";
import { useBoardStore } from "@/store/boardStore";
import { actionText, readAction, recap, type Action } from "@/lib/actions";
import { getNormalizedBounds } from "../Canvas/drawingUtils";
import { MeetingSummary } from "./MeetingSummary";
import styles from "./BoardOrganizer.module.css";

type Mode = "actions" | "find" | "summary";
type Props = {
  initial: Mode;
  title: string;
  readOnly: boolean;
  onClose: () => void;
  onChange: () => void;
  onJump: (element: WhiteboardElement) => void;
};

function newNote(elements: WhiteboardElement[], text: string): WhiteboardElement {
  const { viewport } = useBoardStore.getState();
  const x = (window.innerWidth / 2 - viewport.x) / viewport.zoom - 132;
  let y = (window.innerHeight / 2 - viewport.y) / viewport.zoom - 80;
  // Stack new items below intersecting content without moving anybody's work.
  const bounds = elements.map(getNormalizedBounds).sort((a, b) => a.y - b.y);
  const note: WhiteboardElement = {
    id: newId(), type: "sticky", text, x, y, width: 264, height: 160,
    strokeColor: "#818cf8", fillColor: "#d8dcff", strokeWidth: 1, fontSize: 17, points: []
  };
  const height = getNormalizedBounds(note).height;
  for (const box of bounds) {
    if (x < box.x + box.width && x + note.width > box.x && y < box.y + box.height && y + height > box.y) {
      y = box.y + box.height + 20;
    }
  }
  return { ...note, y };
}

type Draft = Action & { source?: WhiteboardElement };
const empty: Action = { title: "", owner: "", due: "", done: false };

export function BoardOrganizer({ initial, title, readOnly, onClose, onChange, onJump }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const elements = useBoardStore((s) => s.elements);
  const people = useBoardStore((s) => s.presenceUsers);
  const [mode, setMode] = useState(initial);
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState("");
  const [showRecap, setShowRecap] = useState(false);
  const [limit, setLimit] = useState(60);
  const [onlyOpen, setOnlyOpen] = useState(false);

  useEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    return () => panel.close();
  }, []);

  const notes = useMemo(() => elements.filter(el => el.text?.trim()).map(el => ({
    el, action: readAction(el)
  })), [elements]);
  const actions = notes.flatMap(note => note.action ? [note.action] : []);
  const done = actions.filter(action => action.done).length;
  const find = mode === "find";
  const filter = query.trim().toLowerCase();
  const matches = notes.filter(({ el, action }) =>
    (find || (action && (!onlyOpen || !action.done))) &&
    el.text!.toLowerCase().includes(filter)
  );

  function switchMode(next: Mode) {
    setShowRecap(false);
    setMode(next);
    setMessage("");
    setQuery("");
    setOnlyOpen(false);
    setLimit(60);
  }

  function save({ source, ...action }: Draft) {
    const state = useBoardStore.getState();
    if (state.isLocked || readOnly || !action.title.trim()) return;
    const current = source && state.elements.find(el => el.id === source.id);
    if (source && (!current || current.isLocked || current.text !== source.text)) {
      setMessage("This note changed while you were editing. Cancel and reopen it to see the latest version.");
      return;
    }
    const text = actionText(action);
    setShowRecap(false);
    const next = current ? { ...current, text } : newNote(state.elements, text);
    state.commitElements(current
      ? state.elements.map(el => el.id === current.id ? next : el)
      : [...state.elements, next]);
    onChange();
    if (draft) {
      switchMode("actions");
      setDraft(null);
      if (!current) onJump(next);
    }
    setMessage("");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(recap(title, actions));
      setShowRecap(false);
      setMessage("All action items copied.");
    } catch {
      setShowRecap(true);
      setMessage("Clipboard unavailable. Select the recap below to copy it.");
    }
  }

  return (
    <dialog ref={dialog} aria-label="Board organizer" className={styles.dialog}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      onCancel={onClose} onPaste={e => e.stopPropagation()}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={styles.body}>
        <header>
          <h2>{draft ? draft.source ? "Edit action" : "New action" : title}</h2>
          <button type="button" aria-label="Close organizer" onClick={onClose}><X size={18} /></button>
        </header>
        {draft ? (
          <form onSubmit={event => { event.preventDefault(); save(draft); }}>
            <label>Action
              <textarea autoFocus required rows={3} maxLength={500} value={draft.title}
                placeholder="What needs to happen next?"
                onChange={e => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <div className={styles.fields}>
              <label>Owner
                <input list="board-members" maxLength={80} value={draft.owner} placeholder="Unassigned"
                  onChange={e => setDraft({ ...draft, owner: e.target.value })} />
                <datalist id="board-members">{people.map(p => <option key={p.userId} value={p.name} />)}</datalist>
              </label>
              <label>Due date
                <input type="date" max="9999-12-31" value={draft.due} onChange={e => setDraft({ ...draft, due: e.target.value })} />
              </label>
            </div>
            <footer>
              <button type="button" onClick={() => { setDraft(null); setMessage(""); }}>Cancel</button>
              <button className={styles.primary} disabled={!draft.title.trim()}>{draft.source ? "Save changes" : "Add action"}</button>
            </footer>
          </form>
        ) : (
          <>
            <nav aria-label="Organizer views">
              <button aria-pressed={mode === "actions"} onClick={() => switchMode("actions")}><ListChecks size={17} /> Action items</button>
              <button aria-pressed={find} onClick={() => switchMode("find")}><Search size={15} /> Find on board</button>
              <button aria-pressed={mode === "summary"} onClick={() => switchMode("summary")}>AI summary</button>
            </nav>
            {mode === "summary" ? <MeetingSummary title={title} /> : <>
            {!find && <section className={styles.summary}>
              <strong>{done} of {actions.length} done</strong>
              <progress aria-label="Action progress" value={done} max={actions.length || 1} />
              <label><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} /> Open only</label>
            </section>}
            <input key={mode} type="search" autoFocus aria-label="Search board text" value={query}
              placeholder={find ? "Search notes, shapes and text…" : "Filter by action, owner or date…"}
              onChange={e => { setQuery(e.target.value); setLimit(60); }} />
            <div className={styles.results}>
              {!matches.length && <div className={styles.empty}>
                <strong>{query ? "No matches" : find ? "No board text yet" : actions.length ? "All caught up" : "No action items yet"}</strong>
                {!find && !query && !actions.length && !readOnly && <p>Add an action or find an existing sticky note to assign it.</p>}
              </div>}
              {matches.slice(0, limit).map(({ el, action }) => {
                const editable = !readOnly && !el.isLocked;
                return <div className={styles.row} key={el.id}>
                  {action && <input type="checkbox" checked={action.done} disabled={!editable}
                    aria-label={"Complete " + action.title}
                    onChange={() => save({ ...action, source: el, done: !action.done })} />}
                  <button className={styles.jump} title="Show on canvas"
                    onClick={() => { onJump(el); onClose(); }}>
                    <span>
                      <strong data-done={action?.done}>{action?.title ?? el.text}</strong>
                      <small>{action ? [action.owner || "Unassigned", action.due && "Due " + action.due].filter(Boolean).join(" · ") : el.type}</small>
                    </span>
                    <Crosshair size={15} />
                  </button>
                  {editable && el.type === "sticky" && <button aria-label={action ? "Edit action" : "Make action"}
                    title={action ? "Edit action" : "Turn note into action"}
                    onClick={() => { setMessage(""); setDraft({ ...(action ?? { ...empty, title: el.text! }), source: el }); }}>
                    {action ? <Pencil size={15} /> : <ListChecks size={17} />}
                  </button>}
                </div>;
              })}
              {matches.length > limit && <button onClick={() => setLimit(limit + 60)}>Show more</button>}
            </div>
            {!find && <footer>
              <button disabled={!actions.length} onClick={copy}><Copy size={15} /> Copy recap</button>
              {!readOnly && <button className={styles.primary} onClick={() => { setMessage(""); setDraft(empty); }}>
                <Plus size={16} /> New action
              </button>}
            </footer>}
            </>}
          </>
        )}
        {message && <small role="status">{message}</small>}
        {showRecap && !draft && <textarea readOnly aria-label="Recap" value={recap(title, actions)} onFocus={e => e.target.select()} />}
      </div>
    </dialog>
  );
}
