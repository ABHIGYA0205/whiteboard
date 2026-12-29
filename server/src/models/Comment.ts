import mongoose, { Schema } from "mongoose";

const messageSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    text: { type: String, required: true },
    at: { type: Date, required: true }
  },
  { _id: false }
);

/** A comment lives next to its board and not in it, so a conversation never adds to the size of a board. */
const commentSchema = new Schema({
  id: { type: String, required: true, unique: true },
  board: { type: String, required: true, index: true },
  // Goes up with every change, so a client can tell which of two copies is newer.
  rev: { type: Number, default: 1, required: true },
  x: { type: Number, required: true },
  y: { type: Number, required: true },
  // The element it was placed on, and where on it, from 0 to 1. The comment moves with that element.
  elementId: { type: String },
  rx: { type: Number },
  ry: { type: Number },
  solved: { type: Boolean, default: false },
  messages: { type: [messageSchema], default: [] }
});

export const CommentModel = mongoose.models.Comment || mongoose.model("Comment", commentSchema);
