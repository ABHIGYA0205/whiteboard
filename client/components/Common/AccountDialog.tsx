"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CloudUpload, LogOut, UserRound, X } from "lucide-react";
import { GOOGLE_CLIENT_ID, unsavedBoards, useAccountStore } from "@/store/accountStore";
import { useBoardStore } from "@/store/boardStore";
import styles from "./AccountDialog.module.css";

type GoogleIdentity = {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, string | number>): void;
};
declare global {
  interface Window { google?: { accounts: { id: GoogleIdentity } } }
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
  const theme = useBoardStore((state) => state.theme);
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
        theme: theme === "dark" ? "filled_black" : "outline", size: "large", shape: "pill", text: "continue_with", width: 280
      });
    }, () => { if (isActive) setHasFailed(true); });
    return () => { isActive = false; };
  }, [signIn, theme]);

  return (
    <>
      <h2>Open your boards anywhere</h2>
      <p>Sign in to find your boards on your phone, another computer, or after clearing this browser.</p>
      <div ref={slot} className={styles.google} aria-busy={isBusy} />
      {hasFailed && <p role="alert">Could not load Google sign-in. An ad blocker may be stopping it.</p>}
      <button type="button" className={styles.guest} onClick={onClose}>Continue without an account</button>
      <small>
        You never need an account to draw, share or join a board. If you sign in, we store your name, email address and
        which boards are yours. <Link href="/privacy">Privacy</Link>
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
      <h2>{account.name}</h2>
      <p>{account.email}<br />{boards.length === 1 ? "1 board" : `${boards.length} boards`} in your account. New boards are saved here automatically.</p>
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
      <div className={styles.body}>
        <button type="button" className={styles.close} aria-label="Close" onClick={() => setOpen(false)}><X size={18} /></button>
        {account ? <SignedInView run={run} isBusy={isBusy} /> : <GuestView run={run} isBusy={isBusy} onClose={() => setOpen(false)} />}
        {isBusy && <p role="status">One moment…</p>}
        {error && <p role="alert">{error}</p>}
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
