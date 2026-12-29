"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check, CloudUpload, LogOut, UserRound, X } from "lucide-react";
import { CanvasFlowLogo } from "./CanvasFlowLogo";
import { GOOGLE_CLIENT_ID, unsavedBoards, useAccountStore } from "@/store/accountStore";
import styles from "./AccountDialog.module.css";

type GoogleIdentity = {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
};
declare global {
  interface Window { google?: { accounts: { id: GoogleIdentity } } }
}

const BUTTON_WIDTH = 320;

/** The same small board on a computer and on a phone. What is drawn on one arrives on the other. */
function DevicesPicture() {
  const board = (
    <>
      <g className={styles.noteA}><rect width="50" height="38" rx="4" /><path d="M9 13H37M9 22H29" /></g>
      <g className={styles.noteB}><rect width="50" height="38" rx="4" /><path d="M9 13H39M9 22H25" /></g>
      <path className={styles.scribble} pathLength={1} d="M66 40C84 26 98 34 108 52" />
      <path className={styles.scribble} pathLength={1} d="M20 98C34 82 44 112 58 96S84 82 96 98S120 108 132 92" />
    </>
  );
  return (
    <svg className={styles.picture} viewBox="0 0 340 300" aria-hidden="true">
      <g className={styles.laptop}>
        <rect x="26" y="42" width="224" height="150" rx="11" />
        <path d="M8 204H268L256 216H20Z" />
      </g>
      <g transform="translate(52 58) scale(1.12)">{board}</g>
      <g className={styles.phone}>
        <rect x="212" y="106" width="104" height="172" rx="17" />
        <path d="M252 118H276" />
      </g>
      <g className={styles.arriving} transform="translate(224 142) scale(0.56)">{board}</g>
      <g transform="translate(150 118)" className={styles.hand}><path d="M0 0L5 18L9 11L16 10Z" /></g>
    </svg>
  );
}

let googleScript: Promise<GoogleIdentity> | undefined;

/** Loaded when somebody opens the dialog, so guests never contact Google for it. */
function loadGoogle(): Promise<GoogleIdentity> {
  googleScript ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => window.google ? resolve(window.google.accounts.id) : reject(new Error());
    script.onerror = () => {
      googleScript = undefined;
      script.remove();
      reject(new Error());
    };
    document.head.append(script);
  });
  return googleScript;
}

function GuestView({ run, isBusy, onClose }: { run: (task: () => Promise<void>) => void; isBusy: boolean; onClose: () => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const signIn = useAccountStore((state) => state.signIn);
  const start = useRef(run);
  start.current = run;

  useEffect(() => {
    let isActive = true;
    loadGoogle().then((google) => {
      if (!isActive || !slot.current) return;
      google.initialize({ client_id: GOOGLE_CLIENT_ID, callback: ({ credential }) => start.current(() => signIn(credential)) });
      slot.current.replaceChildren();
      google.renderButton(slot.current, {
        theme: "outline", size: "large", shape: "pill", text: "continue_with", logo_alignment: "center",
        // Google draws the button itself, so it has to know the width of a small phone.
        width: Math.min(BUTTON_WIDTH, slot.current.clientWidth)
      });
    }, () => { if (isActive) setHasFailed(true); });
    return () => { isActive = false; };
  }, [signIn]);

  return (
    <>
      <CanvasFlowLogo size={38} />
      <h2>Take your boards with you</h2>
      <p>Start on your computer, carry on from your phone. Sign in and your boards are there.</p>
      <div ref={slot} className={styles.google} aria-busy={isBusy} />
      {hasFailed && <p role="alert">Could not load Google sign-in. An ad blocker may be stopping it.</p>}
      <button type="button" className={styles.guest} onClick={onClose}>Continue without an account</button>
      <small>
        Drawing, sharing and joining boards works without an account. If you sign in, we store your name, email address
        and which boards are yours. <Link href="/privacy">Privacy</Link>
      </small>
    </>
  );
}

function SignedInView({ run, isBusy }: { run: (task: () => Promise<void>) => void; isBusy: boolean }) {
  const { account, boards, saveBoards, signOut, deleteAccount } = useAccountStore();
  const unsaved = unsavedBoards(boards).length;
  if (!account) return null;
  const leaveBoard = () => {
    // The board on screen may have been one of the account's.
    if (window.location.pathname.startsWith("/board/")) window.location.assign("/");
  };
  return (
    <>
      <span className={styles.avatar} aria-hidden="true">{account.name[0]?.toUpperCase()}</span>
      <h2>{account.name}</h2>
      <p>{account.email}</p>
      <p className={styles.saved}>
        <Check size={17} /> {boards.length === 1 ? "1 board" : `${boards.length} boards`} in your account. New ones are saved automatically.
      </p>
      {unsaved > 0 && (
        <button type="button" className={styles.save} disabled={isBusy} onClick={() => run(saveBoards)}>
          <CloudUpload size={18} /> Save {unsaved === 1 ? "1 board" : `${unsaved} boards`} from this browser
        </button>
      )}
      <button type="button" className={styles.guest} disabled={isBusy} onClick={() => run(async () => { await signOut(); leaveBoard(); })}>
        <LogOut size={17} /> Sign out
      </button>
      <small>
        Signing out also removes your account’s boards from this browser. They stay in your account.{" "}
        <button type="button" disabled={isBusy} onClick={() => {
          if (window.confirm("Delete your account? Your boards stay on this browser and keep their share links, but other devices lose access.")) run(deleteAccount);
        }}>Delete account</button>
      </small>
    </>
  );
}

/** One dialog for the whole app. It only exists when sign-in is set up. */
export function AccountDialog() {
  const { account, isOpen, setOpen, load } = useAccountStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    dialog.current?.showModal();
  }, [isOpen]);

  if (!GOOGLE_CLIENT_ID || !isOpen) return null;

  const run = (task: () => Promise<void>) => {
    setIsBusy(true);
    setError(null);
    task().catch((failure) => setError(failure instanceof Error && failure.name !== "TimeoutError"
      ? failure.message : "The server did not answer. Please try again."))
      .finally(() => setIsBusy(false));
  };

  return (
    <dialog ref={dialog} className={styles.dialog} aria-label="Account" onClose={() => setOpen(false)}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
      <div className={styles.layout}>
        <div className={styles.side}><DevicesPicture /></div>
        <div className={styles.body}>
          <button type="button" className={styles.close} aria-label="Close" onClick={() => setOpen(false)}><X size={18} /></button>
          {account ? <SignedInView run={run} isBusy={isBusy} /> : <GuestView run={run} isBusy={isBusy} onClose={() => setOpen(false)} />}
          {isBusy && <p role="status">One moment…</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </dialog>
  );
}

/** Opens the dialog. Renders nothing when sign-in is not set up. */
export function AccountButton({ className }: { className?: string }) {
  const account = useAccountStore((state) => state.account);
  const setOpen = useAccountStore((state) => state.setOpen);
  if (!GOOGLE_CLIENT_ID) return null;
  return (
    <button type="button" className={className} onClick={() => setOpen(true)}
      aria-label={account ? `Account of ${account.name}` : "Sign in (optional)"}>
      <UserRound size={18} /><span>{account ? account.name.split(" ")[0] : "Sign in"}</span>
    </button>
  );
}
