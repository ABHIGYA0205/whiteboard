import { Router, type Request, type RequestHandler, type Response } from "express";
import mongoose from "mongoose";
import { rateLimiter } from "../middlewares/rateLimiter";
import { BoardModel } from "../models/Board";
import {
  deleteAccount, findSignedIn, signIn, signOut, verifyGoogleCredential, type SignedIn
} from "../services/account.service";
import { env } from "../utils/env";
import { signBoardToken, verifyBoardToken } from "../utils/token";
import { isElementId } from "../utils/boardPayload";

const MAX_BOARDS_PER_REQUEST = 200;
const BOARD_TOKEN_HOURS = 30 * 24;

export const accountRouter = Router();

const route = (handler: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { void handler(req, res).catch(next); };

accountRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!env.googleClientId) {
    res.status(503).json({ error: "Sign-in is not set up on this server.", code: "ACCOUNTS_DISABLED" });
    return;
  }
  if (mongoose.connection.readyState !== 1) {
    res.status(503).json({ error: "Storage is starting. Please retry shortly." });
    return;
  }
  next();
});

accountRouter.post("/google", rateLimiter({ max: 20, windowMs: 60_000 }), route(async (req, res) => {
  const { credential } = req.body ?? {};
  if (typeof credential !== "string" || credential.length > 10_000) {
    return res.status(400).json({ error: "Google did not send a sign-in token." });
  }
  let profile;
  try {
    profile = await verifyGoogleCredential(credential);
  } catch (error) {
    // The library puts the token, with the person's email address, after the colon.
    console.warn("Google sign-in rejected:", error instanceof Error ? error.message.split(/[:,]/)[0] : "unknown");
    return res.status(401).json({ error: "Google could not confirm this sign-in. Please try again." });
  }
  res.json(await signIn(profile));
}));

accountRouter.use(rateLimiter({ max: 120, windowMs: 60_000 }));

const readSession = (req: Request) => req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? "";
const signedIn = (handler: (req: Request, res: Response, account: SignedIn) => Promise<unknown>) =>
  route(async (req, res) => {
    const account = await findSignedIn(readSession(req));
    if (!account) return res.status(401).json({ error: "Please sign in again.", code: "SIGNED_OUT" });
    return handler(req, res, account);
  });

const listBoards = (account: SignedIn) =>
  BoardModel.find({ account: account.id }, "id title updatedAt -_id").sort({ updatedAt: -1 }).limit(500).lean();

accountRouter.get("/", signedIn(async (_req, res, account) => {
  res.json({ account, boards: await listBoards(account) });
}));

accountRouter.post("/signout", signedIn(async (req, res) => {
  await signOut(readSession(req));
  res.json({ ok: true });
}));

// The boards stay, together with the links people already have. They only lose their tie to the account.
accountRouter.delete("/", signedIn(async (_req, res, account) => {
  await BoardModel.updateMany({ account: account.id }, { $unset: { account: 1 } }, { timestamps: false });
  await deleteAccount(account.id);
  res.json({ ok: true });
}));

/** Adds boards that this browser owns. The owner token of each board is the proof. */
accountRouter.post("/boards", signedIn(async (req, res, account) => {
  const entries: unknown = req.body?.boards;
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > MAX_BOARDS_PER_REQUEST) {
    return res.status(400).json({ error: "Choose the boards to save." });
  }
  const owned = entries.flatMap((entry) => {
    if (!isElementId(entry?.id)) return [];
    const verified = verifyBoardToken(entry.token, entry.id);
    return verified.valid && verified.payload.role === "owner" ? [entry.id as string] : [];
  });
  // A board belongs to one account. Team boards belong to their workspace, whose owner link several
  // people can share, so nobody can take one of those along.
  await BoardModel.updateMany(
    { id: { $in: owned }, account: null, workspace: null },
    { $set: { account: account.id } },
    { timestamps: false }
  );
  res.json({ boards: await listBoards(account) });
}));

/** Gives this device an owner token for one of the account's boards. */
accountRouter.post("/boards/:id/open", signedIn(async (req, res, account) => {
  const id = String(req.params.id);
  if (!await BoardModel.exists({ id, account: account.id })) {
    return res.status(404).json({ error: "This board is not in your account." });
  }
  res.json({ token: signBoardToken(id, "owner", BOARD_TOKEN_HOURS) });
}));

accountRouter.use((error: unknown, _req: Request, res: Response, _next: unknown) => {
  console.error("Account request failed:", error instanceof Error ? error.name : "Error");
  res.status(500).json({ error: "Could not complete the request. Please try again." });
});
