import { billing, billingLink, hasPro } from "../services/billing";
import type { WhiteboardElement } from "@shared/types";
import { settings, destinations, deliver, type Destination } from "../services/connectors";
import { readAction, recap } from "../shared/actions";
import { randomBytes, randomUUID } from "node:crypto";
import { Router, type Request, type Response, type RequestHandler } from "express";
import mongoose from "mongoose";
import { Workspace, Checkpoint } from "../models/Workspace";
import { BoardModel } from "../models/Board";
import { createBoard, getBoard } from "../services/board.service";
import { hashToken, signBoardToken, verifyBoardToken } from "../utils/token";
import { rateLimiter } from "../middlewares/rateLimiter";

export const workspaceRouter = Router();
const route = (handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { void handler(req, res).catch(next); };

workspaceRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ error: "Storage is starting. Please retry shortly." });
    return;
  }
  next();
});

workspaceRouter.post("/", rateLimiter({ max: 10, windowMs: 60_000 }), route(async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name || name.length > 80) return res.status(400).json({ error: "Choose a workspace name up to 80 characters." });
  const key = randomBytes(32).toString("base64url");
  const space = await Workspace.create({ id: randomUUID(), name, ownerHash: hashToken(key), inviteId: randomUUID() });
  res.status(201).json({ id: space.id, key });
}));

type Space = InstanceType<typeof Workspace>;
export type SpaceHandler = (req: Request, res: Response, space: Space, owner: boolean) => Promise<unknown>;
export function authorized(handler: SpaceHandler, ownerOnly = true): RequestHandler {
  return route(async (req, res) => {
    const space = await Workspace.findOne({ id: String(req.params.id) });
    const key = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const denied = () => res.status(403).json({ error: "Workspace access denied. Check your invite or owner link." });
    if (!space || !key) return denied();
    const owner = hashToken(key) === space.ownerHash;
    if (!owner) {
      const token = verifyBoardToken(key, "workspace:" + space.inviteId);
      if (ownerOnly || !token.valid || token.payload.role !== "editor") return denied();
    }
    return handler(req, res, space, owner);
  });
}

workspaceRouter.use(rateLimiter({ max: 100, windowMs: 60_000 }));
workspaceRouter.get("/:id", authorized(async (_req, res, space, owner) => {
  const boards = await BoardModel.find({ workspace: space.id }, "id title version updatedAt -_id").sort({ updatedAt: -1 }).lean();
  const history = await Checkpoint.find({ workspace: space.id }, "id title board version createdAt -_id").sort({ createdAt: -1 }).lean();
  res.json({ id: space.id, name: space.name, owner, boards, history,
    pro: hasPro(space), billingReady: owner && Boolean(billing()), hasCustomer: owner && Boolean(space.stripeCustomer) });
}, false));

workspaceRouter.post("/:id/invite", authorized(async (_req, res, space) => {
  res.json({ key: signBoardToken("workspace:" + space.inviteId, "editor", 168) });
}));
workspaceRouter.post("/:id/revoke", authorized(async (_req, res, space) => {
  space.inviteId = randomUUID();
  await space.save();
  res.json({ ok: true });
}));

workspaceRouter.post("/:id/boards", authorized(async (req, res, space) => {
  const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
  if (!title || title.length > 100) return res.status(400).json({ error: "Choose a title up to 100 characters." });
  const board = await createBoard(undefined, undefined, { title, workspace: space.id });
  res.status(201).json({ id: board.id });
}));

workspaceRouter.post("/:id/attach", authorized(async (req, res, space) => {
  const { board, token } = req.body ?? {};
  if (typeof board !== "string" || typeof token !== "string") return res.sendStatus(400);
  const verified = verifyBoardToken(token, board);
  if (!verified.valid || verified.payload.role !== "owner") return res.status(403).json({ error: "Only owned boards can be added." });
  const result = await BoardModel.updateOne({ id: board, workspace: null }, { $set: { workspace: space.id } });
  if (!result.matchedCount) return res.status(409).json({ error: "Board unavailable or already in a workspace." });
  res.json({ ok: true });
}));

workspaceRouter.post("/:id/open/:board", authorized(async (req, res, space, owner) => {
  const id = String(req.params.board);
  const board = await BoardModel.findOne({ id, workspace: space.id }, "linkResets -_id").lean();
  if (!board) return res.sendStatus(404);
  // Resetting a board's links is about links that were passed on. The team can always open its boards again.
  res.json({ token: signBoardToken(id, owner ? "owner" : "editor", owner ? 168 : 8, board.linkResets ?? 0) });
}, false));

workspaceRouter.post("/:id/save/:board", authorized(async (req, res, space) => {
  const id = String(req.params.board);
  if (!await BoardModel.exists({ id, workspace: space.id })) return res.sendStatus(404);
  const board = await getBoard(id);
  if (!board) return res.sendStatus(404);
  const filter = { workspace: space.id, board: id, version: board.version };
  await Checkpoint.updateOne(filter, { $setOnInsert: { id: randomUUID(), title: board.title, elements: board.elements } }, { upsert: true });
  res.json({ ok: true });
}));

workspaceRouter.post("/:id/restore/:snapshot", authorized(async (req, res, space) => {
  const found = await Checkpoint.findOne({ workspace: space.id, id: String(req.params.snapshot) }).lean();
  if (!found) return res.sendStatus(404);
  const board = await createBoard(undefined, undefined, {
    title: ("Restored · " + found.title).slice(0, 100), elements: found.elements, workspace: space.id
  });
  res.status(201).json({ id: board.id });
}));

workspaceRouter.get("/:id/exports/:board", authorized(async (req, res, space) => {
  const id = String(req.params.board);
  if (!await BoardModel.exists({ id, workspace: space.id })) return res.sendStatus(404);
  const board = await getBoard(id);
  if (!board) return res.sendStatus(404);
  const actions = board.elements.flatMap(el => readAction(el) ?? []);
  res.json({ destinations: destinations(settings(space.id)), actions, recap: recap(board.title || "Board", actions) });
}));

workspaceRouter.post("/:id/exports/:board", rateLimiter({ max: 15, windowMs: 60_000 }), authorized(async (req, res, space) => {
  const { provider, destination, title, text } = req.body ?? {};
  if (!await BoardModel.exists({ id: String(req.params.board), workspace: space.id })) return res.sendStatus(404);
  if (!["github", "jira", "slack"].includes(provider) ||
      typeof title !== "string" || title.length > 200 || (provider !== "slack" && !title.trim()) ||
      typeof text !== "string" || !text.trim() || text.length > 3000) {
    return res.status(400).json({ error: "Review the title and message length." });
  }
  const config = settings(space.id);
  if (!destination || destinations(config)[provider as Destination] !== destination) {
    return res.status(409).json({ error: "Destination unavailable or changed. Reopen Integrations." });
  }
  try {
    const receipt = await deliver(config, provider, title, text);
    res.json({ receipt });
  } catch {
    res.status(502).json({ error: "Delivery unconfirmed. Check the destination before retrying." });
  }
}));

workspaceRouter.post("/:id/billing/:action", rateLimiter({ max: 10, windowMs: 60_000 }), authorized(async (req, res, space) => {
  const config = billing();
  if (!config) return res.status(503).json({ error: "Subscriptions are not configured." });
  const action = req.params.action;
  if (action !== "checkout" && action !== "portal") return res.sendStatus(404);
  try {
    const url = await billingLink(space, config, action === "portal");
    res.json({ url });
  } catch {
    res.status(502).json({ error: "Billing is unavailable. Please try again later." });
  }
}));

workspaceRouter.get("/:id/report/:format", authorized(async (req, res, space) => {
  if (!hasPro(space)) return res.status(402).json({ error: "A Pro workspace is required." });
  const format = req.params.format;
  if (format !== "json" && format !== "markdown") return res.sendStatus(404);
  // Only export board content, never ownership, invite or billing records.
  const boards = await BoardModel.find({ workspace: space.id }, "title version elements -_id").lean();
  if (format === "json") return res.json({ boards });
  const sections = boards.map(board => {
    const actions = board.elements.flatMap((el: WhiteboardElement) => readAction(el) ?? []);
    return actions.length ? "## " + recap(board.title || "Board", actions) : "";
  });
  res.json({ markdown: ["# " + space.name, ...sections].filter(Boolean).join("\n\n") });
}));

workspaceRouter.use((error: unknown, _req: Request, res: Response, _next: unknown) => {
  console.error("Workspace request failed", error instanceof Error ? error.name : "Error");
  res.status(500).json({ error: "Could not complete the workspace request." });
});
