export type BoardRole = "owner" | "editor" | "viewer";

export interface BoardTokenPayload {
  boardId: string;
  role: BoardRole;
  exp: number;
}

function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  if (typeof atob !== "undefined") {
    return atob(base64);
  }
  if (typeof Buffer !== "undefined") {
    return Buffer.from(base64, "base64").toString("utf8");
  }
  return "";
}

const tabTokens = new Map<string, string>();
const roleRank = { viewer: 1, editor: 2, owner: 3 };

export function getToken(boardId: string): string | null {
  if (typeof window === "undefined" || !boardId) return null;
  const active = tabTokens.get(boardId);
  if (active) return active;
  try {
    const key = `canvasflow:token:${boardId}`;
    const token = sessionStorage.getItem(key) || localStorage.getItem(key);
    if (token) tabTokens.set(boardId, token);
    return token;
  } catch {
    return null;
  }
}

export function setToken(boardId: string, token: string, remember = true): void {
  if (typeof window === "undefined" || !boardId || !token) return;
  tabTokens.set(boardId, token);
  try {
    const key = `canvasflow:token:${boardId}`;
    sessionStorage.setItem(key, token);
    if (!remember) return;
    // Follow the share link's role in this tab. Keep the strongest reusable
    // credential for new tabs opened from the dashboard.
    const role = decodeRole(token);
    const stored = decodeToken(localStorage.getItem(key));
    const storedRole = stored && stored.boardId === boardId && stored.exp > Date.now() / 1000 ? stored.role : null;
    if (role && (!storedRole || roleRank[role] >= roleRank[storedRole])) {
      localStorage.setItem(key, token);
    }
  } catch {
    // The current document can still use the in-memory token.
  }
}

export function clearToken(boardId: string): void {
  if (typeof window === "undefined" || !boardId) return;
  const active = getToken(boardId);
  tabTokens.delete(boardId);
  try {
    const key = `canvasflow:token:${boardId}`;
    sessionStorage.removeItem(key);
    if (localStorage.getItem(key) === active) localStorage.removeItem(key);
  } catch {
    // Browser storage may be unavailable.
  }
}

export function decodeRole(token: string | null | undefined): BoardRole | null {
  return decodeToken(token)?.role ?? null;
}

function decodeToken(token: string | null | undefined): BoardTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const jsonStr = base64UrlDecode(parts[0]);
    const payload = JSON.parse(jsonStr) as Partial<BoardTokenPayload>;
    if (
      payload &&
      typeof payload.boardId === "string" && typeof payload.exp === "number" &&
      (payload.role === "owner" || payload.role === "editor" || payload.role === "viewer")
    ) {
      return { boardId: payload.boardId, role: payload.role, exp: payload.exp };
    }
  } catch {
    return null;
  }
  return null;
}

/** Boards for which this browser holds a valid owner token. */
export function listOwnedBoards(): { id: string; token: string }[] {
  const prefix = "canvasflow:token:";
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(prefix)).flatMap((key) => {
      const token = localStorage.getItem(key);
      const payload = decodeToken(token);
      const id = key.slice(prefix.length);
      return token && payload?.role === "owner" && payload.boardId === id && payload.exp > Date.now() / 1000 ? [{ id, token }] : [];
    });
  } catch {
    return [];
  }
}

/** Removes every token of a board from this browser. */
export function forgetToken(boardId: string): void {
  tabTokens.delete(boardId);
  try {
    sessionStorage.removeItem(`canvasflow:token:${boardId}`);
    localStorage.removeItem(`canvasflow:token:${boardId}`);
  } catch {
    // Browser storage may be unavailable.
  }
}
