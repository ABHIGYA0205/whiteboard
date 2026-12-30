import { randomUUID } from "crypto";
import type { Request, Response } from "express";
import mongoose from "mongoose";
import { autoCleanElements } from "../services/ai.service";
import {
  createBoard,
  renameBoard,
  resetBoardLinks,
  getBoard,
  updateBoard,
  deleteBoard,
  applyBoardOps,
  claimBoard,
  hasValidTokenOwner,
  VersionConflictError,
  BoardNotFoundError,
  BoardStorageUnavailableError,
  BoardTooLargeError
} from "../services/board.service";
import {
  saveBase64Image,
  ImageValidationError,
  ImageSizeLimitError,
  StorageBackendError
} from "../utils/storage";
import { findSignedIn } from "../services/account.service";
import { listBoards, previewBoards, type BoardRequest } from "../services/boardList.service";
import { signBoardToken, verifyBoardAccess, BoardRole } from "../utils/token";
import { env } from "../utils/env";
import type { BoardDocument, BoardOp } from "@shared/types";
import { MAX_BOARD_TITLE_LENGTH, MAX_LISTED_BOARDS, MAX_PREVIEWS_PER_REQUEST } from "../shared/types";
import { isBoardElement, isElementId } from "../utils/boardPayload";
import {
  publishBoardClaim, publishBoardDeletion, publishBoardRename, publishBoardUpdate, publishLinkReset
} from "../sockets/board.socket";

function getParamId(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

export function extractToken(request: Request): string | null {
  const authHeader = request.headers.authorization;
  if (authHeader && typeof authHeader === "string") {
    const parts = authHeader.split(" ");
    if (parts.length === 2 && parts[0].toLowerCase() === "bearer") {
      const t = parts[1].trim();
      if (t) return t;
    }
  }
  const queryToken = request.query.token;
  if (typeof queryToken === "string" && queryToken.trim()) {
    return queryToken.trim();
  }
  const headerToken = request.headers["x-board-token"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  return null;
}

type AuthResult =
  | { ok: true; board: BoardDocument; role?: BoardRole }
  | { ok: false };

export async function authorizeBoard(
  request: Request,
  response: Response,
  boardId: string,
  allowedRoles: BoardRole[]
): Promise<AuthResult> {
  const board = await getBoard(boardId);
  if (!board) {
    response.status(404).json({ error: "Board not found." });
    return { ok: false };
  }

  const isClaimed = hasValidTokenOwner(board.ownerId);
  const token = extractToken(request);

  if (!isClaimed) {
    if (token) {
      const verified = verifyBoardAccess(token, board);
      if (verified.valid) {
        if (!allowedRoles.includes(verified.payload.role)) {
          response.status(403).json({ error: "Forbidden", code: "FORBIDDEN" });
          return { ok: false };
        }
        return { ok: true, board, role: verified.payload.role };
      }
    }
    if (!allowedRoles.includes("editor")) {
      response.status(403).json({ error: "Forbidden", code: "FORBIDDEN" });
      return { ok: false };
    }
    return { ok: true, board, role: "editor" };
  }

  if (!token) {
    response.status(401).json({ error: "Token required", code: "TOKEN_REQUIRED" });
    return { ok: false };
  }

  const verified = verifyBoardAccess(token, board);
  if (!verified.valid && verified.reason === "RESET") {
    response.status(401).json({ error: "The board owner has reset the links.", code: "LINK_RESET" });
    return { ok: false };
  }
  if (!verified.valid) {
    response.status(401).json({ error: "Invalid or expired token", code: "TOKEN_INVALID" });
    return { ok: false };
  }

  if (!allowedRoles.includes(verified.payload.role)) {
    response.status(403).json({ error: "Forbidden", code: "FORBIDDEN" });
    return { ok: false };
  }

  return { ok: true, board, role: verified.payload.role };
}

/** Logs what went wrong. The client gets a general message: details can name hosts and paths. */
function sendUnexpectedError(response: Response, error: unknown, message: string) {
  console.error(message, error);
  response.status(500).json({ error: message, code: "INTERNAL_ERROR" });
}

function handleBoardError(response: Response, error: unknown): boolean {
  if (error instanceof VersionConflictError) {
    response.status(409).json({ error: error.message, currentVersion: error.currentVersion });
  } else if (error instanceof BoardTooLargeError) {
    response.status(413).json({ error: error.message, code: "BOARD_TOO_LARGE" });
  } else if (error instanceof BoardStorageUnavailableError) {
    response.status(503).json({ error: error.message });
  } else if (error instanceof BoardNotFoundError) {
    response.status(404).json({ error: error.message });
  } else if (error instanceof Error && error.name === "ValidationError") {
    response.status(400).json({ error: error.message });
  } else {
    return false;
  }
  return true;
}

function isBoardOp(value: unknown): value is BoardOp {
  if (!value || typeof value !== "object") return false;
  const { op, element } = value as BoardOp;
  if (op === "delete") return isElementId(element?.id);
  return (op === "add" || op === "update") && isBoardElement(element);
}

/** Signing in is optional, so a missing or expired session is not an error. */
async function readAccount(request: Request) {
  const session = env.googleClientId ? request.headers["x-account-session"] : undefined;
  return { session, account: session ? await findSignedIn(session).catch(() => null) : null };
}

/** Reads the boards that a request asks about, or null when the list is not valid. */
function readBoardRequests(request: Request, max: number): BoardRequest[] | null {
  const entries: unknown = request.body?.boards;
  if (!Array.isArray(entries) || entries.length > max || !entries.every((entry) => isElementId(entry?.id))) return null;
  return entries.map(({ id, token }) => ({ id, ...(typeof token === "string" && { token }) }));
}

const boardListController = <T>(max: number, read: (boards: BoardRequest[], account?: string) => Promise<T>) =>
  async (request: Request, response: Response) => {
    const boards = readBoardRequests(request, max);
    if (!boards) {
      response.status(400).json({ error: `Ask for at most ${max} boards.` });
      return;
    }
    if (mongoose.connection.readyState !== 1) {
      response.status(503).json({ error: "Storage is starting. Please retry shortly." });
      return;
    }
    try {
      const { account } = await readAccount(request);
      response.json(await read(boards, account?.id));
    } catch (error) {
      sendUnexpectedError(response, error, "Could not read the boards.");
    }
  };

export const listBoardsController = boardListController(MAX_LISTED_BOARDS, listBoards);
export const previewBoardsController = boardListController(MAX_PREVIEWS_PER_REQUEST, async (boards, account) =>
  ({ previews: await previewBoards(boards, account) }));

/** Anyone who can see a board can make their own copy of it. */
export async function copyBoardController(request: Request, response: Response) {
  try {
    const auth = await authorizeBoard(request, response, getParamId(request.params.id), ["owner", "editor", "viewer"]);
    if (!auth.ok) return;
    const { account } = await readAccount(request);
    const title = `Copy of ${auth.board.title}`.slice(0, MAX_BOARD_TITLE_LENGTH).trim();
    const { id, ownerToken } = await createBoard(undefined, undefined, { title, elements: auth.board.elements, account: account?.id });
    response.status(201).json({ id, title, ownerToken });
  } catch (error) {
    if (handleBoardError(response, error)) return;
    sendUnexpectedError(response, error, "Could not copy the board.");
  }
}

export async function createBoardController(request: Request, response: Response) {
  try {
    let legacyOwnerId: string | undefined;
    if (process.env.NODE_ENV !== "production") {
      if (request.query.legacy === "true" || Boolean(request.body?.legacy)) {
        legacyOwnerId =
          typeof request.body?.ownerId === "string"
            ? request.body.ownerId
            : randomUUID();
      }
    }
    const { title: inputTitle, elements } = request.body ?? {};
    const title = parseBoardTitle(inputTitle);
    if (inputTitle !== undefined && !title) {
      response.status(400).json({ error: "Enter a board title between 1 and 100 characters." });
      return;
    }
    if (elements !== undefined && (
      !Array.isArray(elements) || !elements.every(isBoardElement) ||
      new Set(elements.map(({ id }) => id)).size !== elements.length
    )) {
      response.status(400).json({ error: "The board file contains invalid or duplicate elements." });
      return;
    }
    // An unknown or expired session creates an ordinary guest board.
    const { session, account } = await readAccount(request);
    const board = await createBoard(undefined, legacyOwnerId, { title, elements, account: account?.id });
    response.status(201).json(session ? { ...board, inAccount: Boolean(account) } : board);
  } catch (error) {
    if (handleBoardError(response, error)) return;
    if (error instanceof ImageValidationError || error instanceof ImageSizeLimitError) {
      response.status(error instanceof ImageSizeLimitError ? 413 : 400).json({ error: error.message });
      return;
    }
    if (error instanceof StorageBackendError) {
      response.status(503).json({ error: "Image storage is unavailable. Try again shortly." });
      return;
    }
    sendUnexpectedError(response, error, "Failed to create board.");
  }
}

function parseBoardTitle(value: unknown): string | undefined {
  const title = typeof value === "string" ? value.trim() : "";
  return title && title.length <= MAX_BOARD_TITLE_LENGTH ? title : undefined;
}

export async function renameBoardController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, ["owner"]);
    if (!auth.ok) return;

    const title = parseBoardTitle(request.body?.title);
    if (!title) {
      response.status(400).json({ error: "Enter a board title between 1 and 100 characters." });
      return;
    }
    await renameBoard(boardId, title);
    const io = request.app.get("socket.io");
    if (io) publishBoardRename(io, boardId, title);
    response.json({ title });
  } catch (error) {
    if (handleBoardError(response, error)) return;
    console.error("Could not rename board:", error);
    response.status(500).json({ error: "Could not rename the board." });
  }
}

export async function getBoardController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, ["owner", "editor", "viewer"]);
    if (!auth.ok) {
      return;
    }

    response.json(auth.board);
  } catch (error) {
    if (handleBoardError(response, error)) return;
    sendUnexpectedError(response, error, "Failed to load board.");
  }
}

export async function updateBoardController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, ["owner", "editor"]);
    if (!auth.ok) {
      return;
    }

    const { elements, version, deletedIds } = request.body;

    if (!Array.isArray(elements) || !elements.every(isBoardElement) ||
        (deletedIds !== undefined && (!Array.isArray(deletedIds) || !deletedIds.every(isElementId)))) {
      response.status(400).json({ error: "Valid board elements and deletion ids are required." });
      return;
    }

    const board = await updateBoard(
      boardId,
      elements,
      typeof version === "number" ? version : undefined,
      Array.isArray(deletedIds) ? deletedIds : []
    );
    const io = request.app.get("socket.io");
    if (io) publishBoardUpdate(io, board, [...elements.map(({ id }) => id), ...deletedIds ?? []]);
    response.json(board);
  } catch (error) {
    if (handleBoardError(response, error)) return;
    sendUnexpectedError(response, error, "Failed to update board.");
  }
}

export async function applyBoardOpsController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, ["owner", "editor"]);
    if (!auth.ok) {
      return;
    }

    const { ops, op, element, version } = request.body;

    let opList = ops;
    if (!opList && op && element) {
      opList = [{ op, element }];
    }

    if (!Array.isArray(opList) || opList.length === 0 || !opList.every(isBoardOp)) {
      response.status(400).json({ error: "Valid ops array or single op and element required." });
      return;
    }

    const board = await applyBoardOps(
      boardId,
      opList,
      typeof version === "number" ? version : undefined
    );
    const ids = new Set<string>(opList.map(({ element }: BoardOp) => element.id));
    const io = request.app.get("socket.io");
    if (io) publishBoardUpdate(io, board, ids);
    response.json(request.query.compact === "1" ? {
      version: board.version,
      elements: board.elements.filter(({ id }) => ids.has(id)),
      deletedIds: board.deletedElementIds?.filter((id) => ids.has(id)) ?? []
    } : board);
  } catch (error) {
    if (handleBoardError(response, error)) return;
    sendUnexpectedError(response, error, "Failed to apply operations.");
  }
}

export async function claimBoardController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const result = await claimBoard(boardId);
    if (!result) {
      response.status(404).json({ error: "Board not found." });
      return;
    }
    const io = request.app.get("socket.io");
    if (io) publishBoardClaim(io, boardId);
    response.json(result);
  } catch (error: any) {
    if (handleBoardError(response, error)) return;
    if (error?.message === "ALREADY_CLAIMED") {
      response.status(409).json({ error: "Board is already claimed.", code: "ALREADY_CLAIMED" });
      return;
    }
    sendUnexpectedError(response, error, "Failed to claim board.");
  }
}

export async function shareBoardController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, ["owner"]);
    if (!auth.ok) {
      return;
    }

    const requestedRole = request.body?.role;
    if (requestedRole !== "editor" && requestedRole !== "viewer") {
      response.status(400).json({ error: "Role must be 'editor' or 'viewer'." });
      return;
    }

    let ttlHours = typeof request.body?.ttlHours === "number" ? request.body.ttlHours : 168;
    if (ttlHours > 720) ttlHours = 720;
    if (ttlHours < 0) ttlHours = 0;

    const token = signBoardToken(boardId, requestedRole, ttlHours, auth.board.linkResets);
    const clientOrigin = env.clientOrigin;
    const url = `${clientOrigin}/board/${boardId}?share=${token}`;

    response.json({ token, url });
  } catch (error) {
    sendUnexpectedError(response, error, "Failed to create share link.");
  }
}

export async function resetLinksController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, ["owner"]);
    if (!auth.ok) return;

    const linkResets = await resetBoardLinks(boardId);
    const io = request.app.get("socket.io");
    if (io) publishLinkReset(io, boardId, linkResets);
    response.json({ ok: true });
  } catch (error) {
    if (handleBoardError(response, error)) return;
    sendUnexpectedError(response, error, "Failed to reset the links.");
  }
}

export async function uploadImageController(request: Request, response: Response) {
  try {
    const { imageBase64 } = request.body;
    if (!imageBase64 || typeof imageBase64 !== "string") {
      response.status(400).json({ error: "imageBase64 is required.", code: "INVALID_REQUEST" });
      return;
    }

    const url = await saveBase64Image(imageBase64);
    response.json({ url });
  } catch (error: any) {
    if (
      error instanceof ImageSizeLimitError ||
      error?.statusCode === 413 ||
      error?.code === "PAYLOAD_TOO_LARGE" ||
      error?.type === "entity.too.large" ||
      /exceeds maximum allowed size|payload too large|too large/i.test(error?.message || "")
    ) {
      response.status(413).json({
        error: error.message || "Image exceeds maximum allowed size of 8 MB",
        code: error.code || "PAYLOAD_TOO_LARGE"
      });
      return;
    }

    if (
      error instanceof ImageValidationError ||
      error?.statusCode === 400 ||
      error?.code === "INVALID_IMAGE" ||
      error?.code === "UNSUPPORTED_IMAGE_TYPE" ||
      error?.code === "EMPTY_IMAGE" ||
      /unsupported image type|invalid image|invalid data url/i.test(error?.message || "")
    ) {
      response.status(400).json({
        error: error.message || "Invalid image",
        code: error.code || "INVALID_IMAGE"
      });
      return;
    }

    if (
      error instanceof StorageBackendError ||
      error?.statusCode === 503 ||
      error?.code === "STORAGE_ERROR" ||
      /storage|s3|disk|unavailable/i.test(error?.message || "")
    ) {
      response.status(503).json({
        error: error.message || "Storage service unavailable",
        code: error.code || "STORAGE_ERROR"
      });
      return;
    }

    sendUnexpectedError(response, error, "Failed to upload image.");
  }
}

export async function cleanBoardController(request: Request, response: Response) {
  try {
    const input = request.body?.elements ?? [];
    if (!Array.isArray(input) || !input.every(isBoardElement)) {
      response.status(400).json({ error: "Valid board elements are required." });
      return;
    }
    const elements = autoCleanElements(input.map((element) => ({ ...element, points: element.points ?? [] })));
    response.json({ elements });
  } catch (error) {
    sendUnexpectedError(response, error, "Failed to clean elements.");
  }
}

export async function deleteBoardController(request: Request, response: Response) {
  try {
    const boardId = getParamId(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, ["owner"]);
    if (!auth.ok) {
      return;
    }

    await deleteBoard(boardId);
    const io = request.app.get("socket.io");
    if (io) publishBoardDeletion(io, boardId);
    response.json({ success: true, message: `Board ${boardId} deleted.` });
  } catch (error) {
    if (handleBoardError(response, error)) return;
    sendUnexpectedError(response, error, "Failed to delete board.");
  }
}

