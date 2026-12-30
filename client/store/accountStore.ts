"use client";

import { create } from "zustand";
import { getAccountSession, setAccountSession } from "@/lib/accountSession";
import { getApiUrl } from "@/lib/api";
import { forgetToken, listOwnedBoards, setToken } from "@/lib/boardAuth";
import { removeRecentBoard } from "@/lib/recentBoards";

export const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim() ?? "";

export type Account = { id: string; email: string; name: string };
export type AccountBoard = { id: string; title: string; updatedAt: string };

type AccountState = {
  /** Null for a guest. Guests can use everything except their boards on another device. */
  account: Account | null;
  boards: AccountBoard[];
  /** False until it is known whether somebody is signed in. */
  isReady: boolean;
  isOpen: boolean;
  setOpen: (isOpen: boolean) => void;
  load: () => Promise<void>;
  signIn: (credential: string) => Promise<void>;
  /** Also forgets the account's boards here, so the next person on this computer cannot open them. */
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  saveBoards: () => Promise<void>;
};

const SKIPPED_KEY = "canvasflow:boards-not-saved";

function readSkipped(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(SKIPPED_KEY) ?? "[]");
    return Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

async function request<T>(path: string, method: "GET" | "POST" | "DELETE" = "GET", body?: unknown): Promise<T> {
  const session = getAccountSession();
  const response = await fetch(getApiUrl() + "/account" + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...(session ? { Authorization: "Bearer " + session } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    // The API can be asleep and needs up to a minute to start.
    signal: AbortSignal.timeout(75_000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || "Could not reach your account. Please try again."), { status: response.status });
  }
  return data as T;
}

/** Boards that this browser owns and the account does not have yet. */
export function unsavedBoards(boards: AccountBoard[]) {
  const known = new Set([...boards.map(({ id }) => id), ...readSkipped()]);
  return listOwnedBoards().filter(({ id }) => !known.has(id));
}

/** Gets an owner token for a board of the signed-in account. Returns false for a guest or any other board. */
export async function openAccountBoard(id: string): Promise<boolean> {
  if (!getAccountSession()) return false;
  try {
    const { token } = await request<{ token: string }>(`/boards/${encodeURIComponent(id)}/open`, "POST");
    setToken(id, token);
    return true;
  } catch {
    return false;
  }
}

export const useAccountStore = create<AccountState>((set, get) => ({
  account: null,
  boards: [],
  isReady: false,
  isOpen: false,
  setOpen: (isOpen) => set({ isOpen }),
  load: async () => {
    if (!GOOGLE_CLIENT_ID || !getAccountSession()) {
      set({ account: null, boards: [], isReady: true });
      return;
    }
    try {
      set(await request<{ account: Account; boards: AccountBoard[] }>(""));
    } catch (error) {
      if ((error as { status?: number }).status !== 401) return;
      setAccountSession(null);
      set({ account: null, boards: [] });
    } finally {
      set({ isReady: true });
    }
  },
  signIn: async (credential) => {
    const { session, account } = await request<{ session: string; account: Account }>("/google", "POST", { credential });
    setAccountSession(session);
    set({ account });
    try {
      // Used as the name on a board, where it can be changed at any time.
      if (!localStorage.getItem("whiteboard_user_name")) localStorage.setItem("whiteboard_user_name", account.name);
    } catch {
      // The board asks for a name instead.
    }
    await get().load();
  },
  signOut: async () => {
    const { boards } = await request<{ boards: AccountBoard[] }>("").catch(() => get());
    await request("/signout", "POST").catch(() => undefined);
    for (const { id } of boards) {
      forgetToken(id);
      removeRecentBoard(id);
    }
    setAccountSession(null);
    set({ account: null, boards: [], isOpen: false });
  },
  deleteAccount: async () => {
    await request("", "DELETE");
    setAccountSession(null);
    set({ account: null, boards: [], isOpen: false });
  },
  saveBoards: async () => {
    const selected = unsavedBoards(get().boards).slice(0, 200);
    if (!selected.length) return;
    const { boards } = await request<{ boards: AccountBoard[] }>("/boards", "POST", { boards: selected });
    const saved = new Set(boards.map(({ id }) => id));
    // Deleted boards and team boards cannot be added. Do not offer them again.
    const skipped = selected.filter(({ id }) => !saved.has(id)).map(({ id }) => id);
    localStorage.setItem(SKIPPED_KEY, JSON.stringify([...readSkipped(), ...skipped].slice(-500)));
    set({ boards });
  }
}));
