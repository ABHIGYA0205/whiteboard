import { DEFAULT_BOARD_TITLE, type BoardListing } from "@shared/types";
import type { RecentBoard } from "./recentBoards";

export type ListedBoard = {
  id: string;
  title: string;
  /** Null while it is not known, or when this browser has no access. */
  editedAt: number | null;
  /** Undefined while it is not known yet, null without access. */
  role: BoardListing["role"] | undefined;
  isInAccount: boolean;
};
export type SortOrder = "edited" | "name";

/**
 * Puts together the boards of the account, the ones that were opened on this browser, and the ones
 * that were made on it. `listings` is null until the server has answered.
 */
export function mergeBoards({ account, recent, listings, missing }: {
  account: { id: string; title: string; updatedAt: string }[];
  recent: RecentBoard[];
  listings: BoardListing[] | null;
  missing: ReadonlySet<string>;
}): ListedBoard[] {
  const boards = new Map<string, ListedBoard>();
  for (const { id, title, updatedAt } of account) {
    boards.set(id, { id, title: title || DEFAULT_BOARD_TITLE, editedAt: Date.parse(updatedAt) || null, role: "owner", isInAccount: true });
  }
  const recentTitles = new Map(recent.map(({ id, title }) => [id, title]));
  for (const { id, title } of recent) {
    if (!boards.has(id)) boards.set(id, { id, title, editedAt: null, role: undefined, isInAccount: false });
  }
  for (const { id, title, role, updatedAt } of listings ?? []) {
    if (boards.get(id)?.isInAccount) continue;
    // A board that this browser neither made nor can open has nothing to show, unless it was opened here before.
    if (!role && !recentTitles.has(id)) continue;
    boards.set(id, {
      id, role, isInAccount: false,
      title: title || recentTitles.get(id) || DEFAULT_BOARD_TITLE,
      editedAt: updatedAt ? Date.parse(updatedAt) : null
    });
  }
  for (const id of missing) boards.delete(id);
  return [...boards.values()];
}

export function arrangeBoards(boards: ListedBoard[], search: string, order: SortOrder): ListedBoard[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const byName = (a: ListedBoard, b: ListedBoard) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });
  return boards
    .filter(({ title }) => words.every((word) => title.toLowerCase().includes(word)))
    .sort((a, b) => order === "name" ? byName(a, b) : (b.editedAt ?? 0) - (a.editedAt ?? 0) || byName(a, b));
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "5 minutes ago", "yesterday", or the date for something older than a month. */
export function timeAgo(time: number, now = Date.now()): string {
  const minutes = Math.round((time - now) / 60_000);
  if (minutes > -1) return "just now";
  if (minutes > -60) return relative.format(minutes, "minute");
  if (minutes > -60 * 24) return relative.format(Math.round(minutes / 60), "hour");
  const days = Math.round(minutes / 60 / 24);
  if (days > -30) return relative.format(days, "day");
  const date = new Date(time);
  return date.toLocaleDateString("en", {
    day: "numeric", month: "short", ...(date.getFullYear() !== new Date(now).getFullYear() && { year: "numeric" })
  });
}
