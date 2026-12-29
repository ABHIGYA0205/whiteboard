"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { colorOf } from "@/components/Comments/CommentPins";
import styles from "./UserNameModal.module.css";

type Props = {
  isOpen: boolean;
  initialName?: string;
  onSave: (name: string) => void;
  onClose?: () => void;
};

function storedName(): string {
  return sessionStorage.getItem("whiteboard_user_name") || localStorage.getItem("whiteboard_user_name") || "";
}

/** The first thing that somebody with an invite link sees. */
export function UserNameModal({ isOpen, initialName = "", onSave, onClose }: Props) {
  const [name, setName] = useState(initialName);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName(initialName || storedName());
    const timer = window.setTimeout(() => input.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [isOpen, initialName]);

  useEffect(() => {
    if (!isOpen) return;
    // On the first visit there is no name yet, so there is nothing to go back to.
    const onKeyDown = ({ key }: KeyboardEvent) => { if (key === "Escape" && storedName()) onClose?.(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const save = (value: string) => {
    onSave(value);
    onClose?.();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) save(name.trim());
  };

  return (
    <div className={styles.backdrop}>
      <div className={`editor-dialog ${styles.dialog}`} role="dialog" aria-modal="true" aria-label="Choose your display name">
        {/* What the others will see: your cursor, with your name on it. */}
        <div className={styles.preview} aria-hidden="true" style={{ color: colorOf(name.trim() || "You") }}>
          <svg width="34" height="37" viewBox="0 0 18 20"><path d="M1 1L6 19L9.5 12L17 10.5Z" fill="currentColor" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" /></svg>
          <span>{name.trim() || "You"}</span>
        </div>
        <h2>What’s your name?</h2>
        <p>Others on this board see it next to your cursor.</p>
        <form onSubmit={submit}>
          <input ref={input} type="text" value={name} maxLength={30} aria-label="Your name" placeholder="Your name"
            autoComplete="given-name" onChange={(event) => setName(event.target.value)} />
          <button type="submit" className={styles.go} disabled={!name.trim()}>Continue to Board</button>
          <button type="button" onClick={() => save(`Guest-${Math.floor(1000 + Math.random() * 9000)}`)}>Continue as Guest</button>
        </form>
      </div>
    </div>
  );
}
