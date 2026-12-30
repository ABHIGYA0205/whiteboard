"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Eye, PencilLine, RotateCcw, Send } from "lucide-react";
import { Window } from "@/components/Common/Window";
import ui from "@/components/Common/Window.module.css";
import { createShareLink, resetShareLinks } from "@/lib/api";
import { decodeRole, getToken } from "@/lib/boardAuth";
import styles from "./ShareModal.module.css";

type Role = "editor" | "viewer";
type Links = Record<Role, string>;

const ROLES = [
  { role: "editor", title: "Can edit", detail: "Draw, write and comment with you", icon: <PencilLine size={20} />, field: "Editor invite link" },
  { role: "viewer", title: "Can view", detail: "Watch live, without changing anything", icon: <Eye size={20} />, field: "Viewer invite link" }
] as const;

async function createLinks(boardId: string): Promise<Links> {
  const [viewer, editor] = await Promise.all([createShareLink(boardId, "viewer"), createShareLink(boardId, "editor")]);
  return { viewer: viewer.url, editor: editor.url };
}

type Props = { onClose: () => void; boardId: string; isViewer?: boolean };

export function ShareModal({ onClose, boardId, isViewer = false }: Props) {
  const canShare = !isViewer && decodeRole(getToken(boardId)) === "owner";
  const [links, setLinks] = useState<Links | null>(null);
  const [copied, setCopied] = useState<Role | null>(null);
  // Set when the browser does not let us copy. Then the link itself is shown.
  const [manual, setManual] = useState<Role | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetStep, setResetStep] = useState<"idle" | "confirm" | "working" | "done">("idle");
  const isOpen = useRef(true);
  // The share menu of a phone knows WhatsApp and all the others.
  const canSend = typeof navigator.share === "function" && window.matchMedia("(pointer: coarse)").matches;

  async function load(message: string) {
    try {
      const made = await createLinks(boardId);
      if (isOpen.current) setLinks(made);
    } catch {
      if (isOpen.current) setError(message);
    }
  }

  useEffect(() => {
    isOpen.current = true;
    if (canShare) void load("Could not create the links. Close this window and try again.");
    return () => { isOpen.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [boardId, canShare]);

  async function copy(role: Role) {
    if (!links) return;
    try {
      await navigator.clipboard.writeText(links[role]);
      setCopied(role);
      setManual(null);
    } catch {
      setManual(role);
    }
  }

  async function reset() {
    setResetStep("working");
    setError(null);
    setCopied(null);
    setManual(null);
    try {
      await resetShareLinks(boardId);
    } catch {
      setResetStep("idle");
      setError("Could not reset the links. The current links still work. Try again.");
      return;
    }
    // The old links are dead from here on, so they go even if new ones cannot be made right now.
    setLinks(null);
    setResetStep("done");
    await load("The old links no longer work, but new ones could not be made. Close this window and try again.");
  }

  return (
    <Window title="Share this board" width={500} busy={resetStep === "working"} onClose={onClose}>
      {!canShare ? <p className={ui.hint}>Only the owner of this board can create invite links. Ask them for one.</p> : (
        <>
          <p className={ui.hint}>Anyone with a link can join, without an account. Links work for 7 days.</p>
          {error && <p role="alert" className={`${ui.notice} ${styles.error}`}>{error}</p>}
          <ul className={styles.roles}>
            {ROLES.map(({ role, title, detail, icon, field }) => (
              <li key={role}>
                <span className={styles.icon}>{icon}</span>
                <div><strong>{title}</strong><span>{detail}</span></div>
                {canSend && (
                  <button type="button" className={`${ui.secondary} ${styles.send}`} disabled={!links} aria-label={`Send the link: ${title.toLowerCase()}`}
                    onClick={() => navigator.share({ url: links![role] }).catch(() => {})}><Send size={17} /></button>
                )}
                <button type="button" className={role === "editor" ? ui.primary : ui.secondary} data-copied={copied === role} disabled={!links}
                  aria-label={copied === role ? "Copied" : `Copy the link: ${title.toLowerCase()}`} onClick={() => void copy(role)}>
                  {copied === role ? <><Check size={17} /> Copied</> : <><Copy size={16} /> Copy link</>}
                </button>
                {manual === role && links && (
                  <label className={styles.manual}>
                    Your browser does not allow copying. Copy the link yourself:
                    <input className={ui.input} readOnly aria-label={field} value={links[role]} ref={(input) => input?.select()}
                      onFocus={(event) => event.currentTarget.select()} />
                  </label>
                )}
              </li>
            ))}
          </ul>

          <div className={styles.reset} role="status">
            {resetStep === "confirm" || resetStep === "working" ? (
              <>
                <p><strong>Reset both links?</strong> All links you have shared stop working, and everyone who joined with
                  one leaves the board now. The board itself does not change.</p>
                <div>
                  <button type="button" className={`${ui.primary} ${styles.confirm}`} disabled={resetStep === "working"} onClick={() => void reset()}>
                    {resetStep === "working" ? "Resetting…" : "Reset links"}
                  </button>
                  <button type="button" className={ui.secondary} autoFocus disabled={resetStep === "working"} onClick={() => setResetStep("idle")}>Keep links</button>
                </div>
              </>
            ) : resetStep === "done" ? (
              <p className={styles.done}><Check size={17} /> The old links no longer work. Copy a new one above.</p>
            ) : (
              <>
                <p>Shared a link with the wrong person?</p>
                <button type="button" className={styles.start} disabled={!links} onClick={() => setResetStep("confirm")}><RotateCcw size={15} /> Reset links…</button>
              </>
            )}
          </div>
        </>
      )}
    </Window>
  );
}
