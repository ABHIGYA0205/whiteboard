import { BoardModel } from "../models/Board";
import { hasValidTokenOwner } from "./board.service";
import { verifyBoardAccess, type BoardRole } from "../utils/token";
import type { BoardListing, WhiteboardElement } from "@shared/types";

/** A board that somebody asks about, with the key their browser has for it. */
export type BoardRequest = { id: string; token?: string };

// A preview is a few hundred pixels wide. More than this cannot be seen on it.
const PREVIEW_ELEMENTS = 250;
const PREVIEW_POINTS = 2400;

type StoredBoard = {
  id: string; title?: string; updatedAt?: Date; ownerId?: string; linkResets?: number; account?: string; elements?: WhiteboardElement[];
};

/** The same rules as for opening the board. The account that a board is saved in owns it. */
function roleOn(board: StoredBoard, token: string | undefined, account: string | undefined): BoardRole | null {
  if (account && board.account === account) return "owner";
  const verified = token ? verifyBoardAccess(token, board) : undefined;
  if (verified?.valid) return verified.payload.role;
  return hasValidTokenOwner(board.ownerId) ? null : "editor";
}

/** Says what each board is called now, and which ones are gone. A board without access only gets its id back. */
export async function listBoards(requested: BoardRequest[], account?: string): Promise<{ boards: BoardListing[]; missing: string[] }> {
  const found = await BoardModel.find(
    { id: { $in: requested.map(({ id }) => id) } }, "id title updatedAt ownerId linkResets account -_id"
  ).lean<StoredBoard[]>();
  const stored = new Map(found.map((board) => [board.id, board]));
  const boards = requested.flatMap(({ id, token }): BoardListing[] => {
    const board = stored.get(id);
    if (!board) return [];
    const role = roleOn(board, token, account);
    return [role ? { id, role, title: board.title, updatedAt: board.updatedAt?.toISOString() } : { id, role }];
  });
  return { boards, missing: requested.filter(({ id }) => !stored.has(id)).map(({ id }) => id) };
}

/** Leaves out what nobody can see on a small picture, such as most points of a pen stroke. */
export function thinForPreview(elements: WhiteboardElement[]): WhiteboardElement[] {
  const shown = elements.slice(0, PREVIEW_ELEMENTS);
  const strokes = shown.filter(({ points }) => points?.length).length;
  const perStroke = Math.max(8, Math.min(48, Math.floor(PREVIEW_POINTS / Math.max(1, strokes))));
  return shown.map((element) => {
    const { id, type, x, y, width, height, strokeColor, strokeWidth, strokeStyle, fillColor, fillStyle, roughness, roundness, opacity, z } = element;
    const points = element.points ?? [];
    const step = Math.max(1, (points.length - 1) / (perStroke - 1));
    const count = Math.min(points.length, perStroke);
    return {
      id, type, x, y, width, height, strokeColor, strokeWidth, strokeStyle, fillColor, fillStyle, roughness, roundness, opacity,
      ...(typeof z === "number" && { z }),
      ...(element.fontSize && { fontSize: element.fontSize }),
      ...(element.text && { text: element.text.slice(0, 200) }),
      ...(element.imageUrl && !element.imageUrl.startsWith("data:") && { imageUrl: element.imageUrl }),
      points: Array.from({ length: count }, (_, index) => {
        const point = points[Math.round(index * step)];
        return { x: Math.round(point.x), y: Math.round(point.y) };
      })
    };
  });
}

/** The content of a few boards, thinned out for a small picture. Boards without access are left out. */
export async function previewBoards(requested: BoardRequest[], account?: string): Promise<Record<string, WhiteboardElement[]>> {
  const tokens = new Map(requested.map(({ id, token }) => [id, token]));
  const previews: Record<string, WhiteboardElement[]> = {};
  // One board at a time: each can be several megabytes before it is thinned out.
  const cursor = BoardModel.find(
    { id: { $in: [...tokens.keys()] } }, "id ownerId linkResets account elements -_id"
  ).lean<StoredBoard[]>().cursor({ batchSize: 1 });
  for await (const board of cursor) {
    if (roleOn(board, tokens.get(board.id), account)) previews[board.id] = thinForPreview(board.elements ?? []);
  }
  return previews;
}
