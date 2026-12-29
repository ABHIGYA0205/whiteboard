import { randomBytes, randomUUID } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { Account, Session } from "../models/Account";
import { env } from "../utils/env";
import { hashToken } from "../utils/token";

const SESSION_DAYS = 60;
const MAX_NAME_LENGTH = 80;

export type GoogleProfile = { googleId: string; email: string; name: string };
export type SignedIn = { id: string; email: string; name: string };

let client: OAuth2Client | undefined;

/** Checks the signature, audience, issuer and expiry of Google's sign-in token. Throws if any is wrong. */
export async function verifyGoogleCredential(credential: string): Promise<GoogleProfile> {
  client ??= new OAuth2Client(env.googleCertsUrl
    ? { endpoints: { oauth2FederatedSignonPemCertsUrl: env.googleCertsUrl } }
    : {});
  const ticket = await client.verifyIdToken({ idToken: credential, audience: env.googleClientId });
  const { sub, email, email_verified: isVerified, name } = ticket.getPayload() ?? {};
  if (!sub || !email || !isVerified) throw new Error("The Google account has no confirmed email address.");
  return { googleId: sub, email, name: (name?.trim() || email.split("@")[0]).slice(0, MAX_NAME_LENGTH) };
}

export async function signIn({ googleId, email, name }: GoogleProfile): Promise<{ session: string; account: SignedIn }> {
  const account = await Account.findOneAndUpdate(
    { googleId },
    { $set: { email, name }, $setOnInsert: { id: randomUUID() } },
    { upsert: true, returnDocument: "after" }
  ).lean();
  if (!account) throw new Error("Could not create the account.");
  const session = randomBytes(32).toString("base64url");
  await Session.create({
    tokenHash: hashToken(session), account: account.id, expiresAt: new Date(Date.now() + SESSION_DAYS * 86_400_000)
  });
  return { session, account: { id: account.id, email: account.email, name: account.name } };
}

export async function findSignedIn(session: unknown): Promise<SignedIn | null> {
  if (typeof session !== "string" || !session || session.length > 200) return null;
  const found = await Session.findOne({ tokenHash: hashToken(session), expiresAt: { $gt: new Date() } }).lean();
  const account = found && await Account.findOne({ id: found.account }).lean();
  return account ? { id: account.id, email: account.email, name: account.name } : null;
}

export async function signOut(session: string) {
  await Session.deleteOne({ tokenHash: hashToken(session) });
}

export async function deleteAccount(id: string) {
  await Session.deleteMany({ account: id });
  await Account.deleteOne({ id });
}
