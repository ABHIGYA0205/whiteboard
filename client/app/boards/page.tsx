"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { CloudUpload, LayoutGrid, Plus, Search } from "lucide-react";
import { BoardCard, type BoardAction } from "@/components/Boards/BoardCard";
import { BoardLoadingScreen } from "@/components/Common/BoardLoadingScreen";
import { Window } from "@/components/Common/Window";
import ui from "@/components/Common/Window.module.css";
import { SiteHeader } from "@/components/Home/SiteHeader";
import { copyBoard, createBoard, deleteBoardRemote, listBoards, renameBoard } from "@/lib/api";
import { forgetToken, getToken, listOwnedBoards, setToken } from "@/lib/boardAuth";
import { arrangeBoards, mergeBoards, type ListedBoard, type SortOrder } from "@/lib/boardList";
import { readRecentBoards, removeRecentBoard, rememberRecentBoard, type RecentBoard } from "@/lib/recentBoards";
import { GOOGLE_CLIENT_ID, openAccountBoard, unsavedBoards, useAccountStore } from "@/store/accountStore";
import { DEFAULT_BOARD_TITLE, MAX_BOARD_TITLE_LENGTH, MAX_LISTED_BOARDS, type BoardListing } from "@shared/types";
import home from "../home.module.css";
import styles from "@/components/Boards/Boards.module.css";

// The server can be asleep or restarting. The page asks again by itself, less and less often.
const FIRST_RETRY = 4000;
const LONGEST_RETRY = 60_000;
const NOTHING: ReadonlySet<string> = new Set();
const messageOf = (error: unknown) => error instanceof Error && error.name !== "TimeoutError"
  ? error.message : "The server did not answer. Please try again.";

/** React focuses before the window opens, and opening moves the focus. The attribute itself makes it stay. */
const focusFirst = (input: HTMLInputElement | null) => input?.setAttribute("autofocus", "");

export default function BoardsPage() {
  const router = useRouter();
  const { account, boards: accountBoards, isReady, load, setOpen, saveBoards } = useAccountStore();
  const [recent, setRecent] = useState<RecentBoard[] | null>(null);
  const [listings, setListings] = useState<BoardListing[] | null>(null);
  const [missing, setMissing] = useState(NOTHING);
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState<SortOrder>("edited");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [dialog, setDialog] = useState<{ kind: "rename" | "delete"; board: ListedBoard } | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [isWaiting, setIsWaiting] = useState(false);
  const newest = useRef(0);
  const retry = useRef({ timer: 0, delay: FIRST_RETRY });

  const refresh = useCallback(async () => {
    const request = ++newest.current;
    window.clearTimeout(retry.current.timer);
    const opened = readRecentBoards();
    setRecent(opened);
    const inAccount = new Set(useAccountStore.getState().boards.map(({ id }) => id));
    const owned = listOwnedBoards();
    // Somebody who tried their own invite link in this tab is still the owner here.
    for (const { id, token } of owned) if (getToken(id) !== token) setToken(id, token);
    const ids = [...new Set([...opened, ...owned].map(({ id }) => id))]
      .filter((id) => !inAccount.has(id)).slice(0, MAX_LISTED_BOARDS);
    try {
      const answer = ids.length ? await listBoards(ids) : { boards: [], missing: [] };
      if (request !== newest.current) return;
      // A deleted board cannot come back, so this browser can forget it.
      for (const id of answer.missing) {
        forgetToken(id);
        removeRecentBoard(id);
      }
      setListings(answer.boards);
      setMissing(new Set(answer.missing));
      setIsWaiting(false);
      retry.current.delay = FIRST_RETRY;
    } catch {
      if (request !== newest.current) return;
      setIsWaiting(true);
      retry.current.timer = window.setTimeout(() => void refresh(), retry.current.delay);
      retry.current.delay = Math.min(LONGEST_RETRY, retry.current.delay * 2);
    }
  }, []);

  useEffect(() => { if (isReady) void refresh(); }, [isReady, account?.id, accountBoards.length, refresh]);
  useEffect(() => () => {
    newest.current++;
    window.clearTimeout(retry.current.timer);
  }, []);
  useEffect(() => {
    const show = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      void load();
      void refresh();
    };
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, [load, refresh]);

  const boards = useMemo(
    () => mergeBoards({ account: accountBoards, recent: recent ?? [], listings, missing }),
    [accountBoards, recent, listings, missing]
  );
  const shown = useMemo(() => arrangeBoards(boards, search, order), [boards, search, order]);
  const isLoading = !isReady || listings === null;
  const unsaved = account && listings ? unsavedBoards(accountBoards).length : 0;

  /** Makes sure that this browser holds the owner key of a board that comes from the account. */
  const unlock = async ({ id, isInAccount }: ListedBoard) => {
    if (isInAccount && !await openAccountBoard(id)) throw new Error("Could not reach your account. Please try again.");
  };

  const act = async (board: ListedBoard, task: () => Promise<string>, onError: (message: string) => void) => {
    setBusyId(board.id);
    setNotice(null);
    setDialogError(null);
    try {
      await unlock(board);
      const text = await task();
      setDialog(null);
      if (useAccountStore.getState().account) await load();
      await refresh();
      setNotice({ text, isError: false });
    } catch (error) {
      onError(messageOf(error));
    } finally {
      setBusyId(null);
    }
  };
  const showError = (text: string) => setNotice({ text, isError: true });

  const run = (board: ListedBoard, action: BoardAction) => {
    if (action === "rename" || action === "delete") {
      setDialogError(null);
      setDialog({ kind: action, board });
    } else if (action === "remove") {
      // An owner key is the only proof of a guest's board, so it never goes away with a list entry.
      if (!listOwnedBoards().some(({ id }) => id === board.id)) forgetToken(board.id);
      setRecent(removeRecentBoard(board.id));
      setListings((previous) => previous?.filter(({ id }) => id !== board.id) ?? null);
      setNotice({ text: `Removed “${board.title}” from this list.`, isError: false });
    } else {
      void act(board, async () => `Made “${(await copyBoard(board.id)).title}”.`, showError);
    }
  };

  const rename = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const board = dialog!.board;
    const title = String(new FormData(event.currentTarget).get("title") ?? "").trim();
    if (!title) return setDialogError("Enter a name.");
    if (title === board.title) return setDialog(null);
    void act(board, async () => {
      await renameBoard(board.id, title);
      if (readRecentBoards().some(({ id }) => id === board.id)) rememberRecentBoard(board.id, title);
      return `Renamed to “${title}”.`;
    }, setDialogError);
  };

  const remove = () => {
    const board = dialog!.board;
    void act(board, async () => {
      await deleteBoardRemote(board.id);
      forgetToken(board.id);
      removeRecentBoard(board.id);
      return `Deleted “${board.title}”.`;
    }, setDialogError);
  };

  const create = async () => {
    setIsCreating(true);
    setNotice(null);
    try {
      const board = await createBoard();
      rememberRecentBoard(board.id, board.title ?? DEFAULT_BOARD_TITLE);
      router.push(`/board/${encodeURIComponent(board.id)}`);
    } catch {
      setIsCreating(false);
      showError("Could not create a board. Try again in a moment.");
    }
  };

  const save = () => {
    setIsSaving(true);
    saveBoards().then(() => setNotice({ text: "Saved to your account.", isError: false }), (error) => showError(messageOf(error)))
      .finally(() => setIsSaving(false));
  };

  const isDialogBusy = Boolean(dialog && busyId === dialog.board.id);

  return (
    <main className={home.home} data-workspace-home>
      <div inert={isCreating}>
        <SiteHeader page="boards" />
        <div className={`${home.container} ${styles.page}`}>
          <div className={styles.top}>
            <h1>My boards</h1>
            <button type="button" className={home.primary} disabled={isCreating} onClick={() => void create()}><Plus size={19} /> New board</button>
          </div>

          {(boards.length > 0 || search) && (
            <div className={styles.tools}>
              <label className={styles.search}>
                <Search size={18} aria-hidden="true" />
                <input type="search" placeholder="Search by name" aria-label="Search boards by name" value={search}
                  onChange={(event) => setSearch(event.target.value)} />
              </label>
              <div className={styles.order} role="group" aria-label="Sort by">
                {([["edited", "Last edited"], ["name", "Name"]] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={order === value} onClick={() => setOrder(value)}>{label}</button>
                ))}
              </div>
            </div>
          )}

          {unsaved > 0 && (
            <p className={styles.hint}>
              {unsaved === 1 ? "1 board is" : `${unsaved} boards are`} only on this browser.
              <button type="button" disabled={isSaving} onClick={save}><CloudUpload size={17} /> {isSaving ? "Saving…" : "Save to your account"}</button>
            </p>
          )}
          {GOOGLE_CLIENT_ID && isReady && !account && boards.length > 0 && (
            <p className={styles.hint}>
              These boards are only on this browser.
              <button type="button" onClick={() => setOpen(true)}>Sign in to open them anywhere</button>
            </p>
          )}
          <p className={styles.notice} role={notice?.isError ? "alert" : "status"} data-error={notice?.isError}>{notice?.text}</p>

          {isWaiting && (
            <p className={styles.notice} role="status">
              Waiting for the server to send pictures and dates. This page keeps trying, and you can already open your boards.
            </p>
          )}

          {shown.length > 0 && (
            <ul className={styles.grid} aria-label="Boards">
              {shown.map((board) => (
                <BoardCard key={board.id} board={board} isBusy={busyId === board.id} onAction={(action) => run(board, action)}
                  isLocalOnly={Boolean(account) && board.role === "owner" && !board.isInAccount} />
              ))}
            </ul>
          )}
          {isLoading && boards.length === 0 && (
            <div className={styles.grid} role="status" aria-label="Loading your boards">
              {[0, 1, 2].map((item) => <span key={item} className={styles.waiting}><span className={styles.preview} data-state="loading" /></span>)}
            </div>
          )}
          {!isLoading && boards.length === 0 && (
            <div className={styles.empty}>
              <LayoutGrid size={26} aria-hidden="true" />
              <h2>No boards yet</h2>
              <p>Boards you make or open show up here, with a picture of what is on them.</p>
              {GOOGLE_CLIENT_ID && !account && (
                <p>Made some on another device? <button type="button" onClick={() => setOpen(true)}>Sign in</button> to see them.</p>
              )}
            </div>
          )}
          {boards.length > 0 && shown.length === 0 && (
            <div className={styles.empty}>
              <h2>No board has “{search.trim()}” in its name</h2>
              <p><button type="button" onClick={() => setSearch("")}>Show all boards</button></p>
            </div>
          )}
        </div>
      </div>

      {dialog?.kind === "rename" && (
        <Window title="Rename board" width={440} busy={isDialogBusy} onClose={() => setDialog(null)}>
          <form className={styles.form} onSubmit={rename}>
            <input className={ui.input} name="title" aria-label="Board name" defaultValue={dialog.board.title} maxLength={MAX_BOARD_TITLE_LENGTH}
              autoComplete="off" ref={focusFirst} onFocus={(event) => event.target.select()} />
            {dialogError && <p className={ui.notice} role="alert">{dialogError}</p>}
            <div className={ui.actions}>
              <button type="button" className={ui.secondary} disabled={isDialogBusy} onClick={() => setDialog(null)}>Cancel</button>
              <button type="submit" className={ui.primary} disabled={isDialogBusy}>{isDialogBusy ? "Saving…" : "Save name"}</button>
            </div>
          </form>
        </Window>
      )}
      {dialog?.kind === "delete" && (
        <Window title="Delete this board?" width={440} busy={isDialogBusy} onClose={() => setDialog(null)}>
          <div className={styles.form}>
            <p className={ui.hint}>“{dialog.board.title}” and its comments are deleted for everyone who has a link. You cannot undo this.</p>
            {dialogError && <p className={ui.notice} role="alert">{dialogError}</p>}
            <div className={ui.actions}>
              <button type="button" className={ui.secondary} disabled={isDialogBusy} onClick={() => setDialog(null)}>Keep board</button>
              <button type="button" className={`${ui.primary} ${styles.danger}`} disabled={isDialogBusy} onClick={remove}>
                {isDialogBusy ? "Deleting…" : "Delete board"}
              </button>
            </div>
          </div>
        </Window>
      )}
      {isCreating && <BoardLoadingScreen />}
    </main>
  );
}
