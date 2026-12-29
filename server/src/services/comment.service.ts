import { randomUUID } from "node:crypto";
import { CommentModel } from "../models/Comment";
import { MAX_COMMENTS_PER_BOARD, MAX_REPLIES_PER_COMMENT } from "../shared/types";
import type { BoardComment } from "@shared/types";

export type CommentPlace = Pick<BoardComment, "x" | "y" | "elementId" | "rx" | "ry">;

/** The board or the conversation has reached its limit. */
export class CommentLimitError extends Error {}

function toComment(doc: any): BoardComment {
  return {
    id: doc.id,
    rev: doc.rev,
    x: doc.x,
    y: doc.y,
    ...(doc.elementId ? { elementId: doc.elementId, rx: doc.rx, ry: doc.ry } : {}),
    solved: Boolean(doc.solved),
    messages: doc.messages.map((message: { id: string; name: string; text: string; at: Date }) => ({
      id: message.id, name: message.name, text: message.text, at: message.at.toISOString()
    }))
  };
}

const newMessage = (name: string, text: string) => ({ id: randomUUID(), name, text, at: new Date() });

export async function listComments(board: string): Promise<BoardComment[]> {
  return (await CommentModel.find({ board }).sort({ _id: 1 }).lean()).map(toComment);
}

export async function addComment(board: string, place: CommentPlace, name: string, text: string): Promise<BoardComment> {
  if (await CommentModel.countDocuments({ board }) >= MAX_COMMENTS_PER_BOARD) {
    throw new CommentLimitError("This board has too many comments. Delete some that are solved.");
  }
  const comment = await CommentModel.create({ id: randomUUID(), board, ...place, messages: [newMessage(name, text)] });
  return toComment(comment.toObject());
}

/** Returns null when the comment does not exist, for example because somebody just deleted it. */
export async function addReply(board: string, id: string, name: string, text: string): Promise<BoardComment | null> {
  const updated = await CommentModel.findOneAndUpdate(
    { id, board, [`messages.${MAX_REPLIES_PER_COMMENT}`]: { $exists: false } },
    { $push: { messages: newMessage(name, text) }, $inc: { rev: 1 } },
    { returnDocument: "after" }
  ).lean();
  if (updated) return toComment(updated);
  if (await CommentModel.exists({ id, board })) {
    throw new CommentLimitError("This conversation is full. Start a new comment to go on.");
  }
  return null;
}

export async function setSolved(board: string, id: string, solved: boolean): Promise<BoardComment | null> {
  const updated = await CommentModel.findOneAndUpdate(
    { id, board }, { $set: { solved }, $inc: { rev: 1 } }, { returnDocument: "after" }
  ).lean();
  return updated && toComment(updated);
}

/** Removes one reply. Removing the first message removes the whole conversation. */
export async function deleteMessage(
  board: string, id: string, messageId: string
): Promise<{ comment: BoardComment } | { deleted: true } | null> {
  const removed = await CommentModel.deleteOne({ id, board, "messages.0.id": messageId });
  if (removed.deletedCount) return { deleted: true };
  const updated = await CommentModel.findOneAndUpdate(
    { id, board, "messages.id": messageId },
    { $pull: { messages: { id: messageId } }, $inc: { rev: 1 } },
    { returnDocument: "after" }
  ).lean();
  return updated && { comment: toComment(updated) };
}
