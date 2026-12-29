import { Router, type Request, type Response } from "express";
import { authorizeBoard } from "../controllers/board.controller";
import { rateLimiter } from "../middlewares/rateLimiter";
import {
  addComment, addReply, CommentLimitError, deleteMessage, listComments, setSolved, type CommentPlace
} from "../services/comment.service";
import { BoardStorageUnavailableError } from "../services/board.service";
import { MAX_COMMENT_LENGTH } from "../shared/types";
import { publishComment, publishCommentDeletion } from "../sockets/board.socket";
import { isElementId } from "../utils/boardPayload";

/** Comments of one board. Everyone with access can read them. Owners and editors can write. */
export const commentsRouter = Router({ mergeParams: true });

const readLimiter = rateLimiter({ windowMs: 60 * 1000, max: 300 });
const writeLimiter = rateLimiter({ windowMs: 60 * 1000, max: 120, message: "Too many comments. Please wait a minute." });

type Handler = (request: Request, response: Response, boardId: string) => Promise<unknown>;
const route = (mayWrite: boolean, handler: Handler) => async (request: Request, response: Response) => {
  try {
    const boardId = String(request.params.id);
    const auth = await authorizeBoard(request, response, boardId, mayWrite ? ["owner", "editor"] : ["owner", "editor", "viewer"]);
    if (auth.ok) await handler(request, response, boardId);
  } catch (error) {
    if (error instanceof CommentLimitError) {
      response.status(409).json({ error: error.message, code: "COMMENT_LIMIT" });
    } else if (error instanceof BoardStorageUnavailableError) {
      response.status(503).json({ error: error.message });
    } else {
      console.error("Comment request failed:", error);
      response.status(500).json({ error: "Could not save the comment. Try again.", code: "INTERNAL_ERROR" });
    }
  }
};

const notFound = (response: Response) =>
  response.status(404).json({ error: "This comment was deleted.", code: "COMMENT_NOT_FOUND" });

function readMessage(body: unknown): { name: string; text: string } | null {
  const { name, text } = (body ?? {}) as { name?: unknown; text?: unknown };
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed || trimmed.length > MAX_COMMENT_LENGTH) return null;
  return { text: trimmed, name: (typeof name === "string" && name.trim().slice(0, 80)) || "Guest" };
}

function readPlace(body: unknown): CommentPlace | null {
  const { x, y, elementId, rx, ry } = (body ?? {}) as Record<string, unknown>;
  const isPlace = (value: unknown): value is number => Number.isFinite(value) && Math.abs(value as number) < 1e9;
  const isShare = (value: unknown): value is number => Number.isFinite(value) && (value as number) >= 0 && (value as number) <= 1;
  if (!isPlace(x) || !isPlace(y)) return null;
  if (elementId === undefined) return { x, y };
  return isElementId(elementId) && isShare(rx) && isShare(ry) ? { x, y, elementId, rx, ry } : null;
}

const badMessage = (response: Response) =>
  response.status(400).json({ error: `Write a comment of up to ${MAX_COMMENT_LENGTH} characters.`, code: "INVALID_REQUEST" });

commentsRouter.get("/", readLimiter, route(false, async (_request, response, boardId) => {
  response.json({ comments: await listComments(boardId) });
}));

commentsRouter.use(writeLimiter);

commentsRouter.post("/", route(true, async (request, response, boardId) => {
  const message = readMessage(request.body);
  const place = readPlace(request.body);
  if (!message || !place) return badMessage(response);
  const comment = await addComment(boardId, place, message.name, message.text);
  publishComment(request.app.get("socket.io"), boardId, comment);
  response.status(201).json({ comment });
}));

commentsRouter.post("/:comment/replies", route(true, async (request, response, boardId) => {
  const message = readMessage(request.body);
  if (!message) return badMessage(response);
  const comment = await addReply(boardId, String(request.params.comment), message.name, message.text);
  if (!comment) return notFound(response);
  publishComment(request.app.get("socket.io"), boardId, comment);
  response.status(201).json({ comment });
}));

commentsRouter.patch("/:comment", route(true, async (request, response, boardId) => {
  if (typeof request.body?.solved !== "boolean") {
    return response.status(400).json({ error: "Say whether the comment is solved.", code: "INVALID_REQUEST" });
  }
  const comment = await setSolved(boardId, String(request.params.comment), request.body.solved);
  if (!comment) return notFound(response);
  publishComment(request.app.get("socket.io"), boardId, comment);
  response.json({ comment });
}));

commentsRouter.delete("/:comment/messages/:message", route(true, async (request, response, boardId) => {
  const id = String(request.params.comment);
  const result = await deleteMessage(boardId, id, String(request.params.message));
  if (!result) return notFound(response);
  if ("comment" in result) publishComment(request.app.get("socket.io"), boardId, result.comment);
  else publishCommentDeletion(request.app.get("socket.io"), boardId, id);
  response.json(result);
}));
