const KEY = "canvasflow:session";

/** The sign-in token of this browser, or null for a guest. */
export function getAccountSession(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setAccountSession(session: string | null) {
  try {
    if (session) localStorage.setItem(KEY, session);
    else localStorage.removeItem(KEY);
  } catch {
    // Without storage the visitor simply stays a guest after a reload.
  }
}
