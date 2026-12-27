import mongoose, { Schema } from "mongoose";

export const Workspace = mongoose.model("Workspace", new Schema({
  id: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  stripeCustomer: { type: String, unique: true, sparse: true },
  paidUntil: Date,
  ownerHash: { type: String, required: true },
  inviteId: { type: String, required: true }
}, { timestamps: true }));

const checkpoint = new Schema({
  id: { type: String, required: true, unique: true },
  workspace: { type: String, required: true },
  board: { type: String, required: true },
  title: { type: String, required: true },
  version: { type: Number, required: true },
  elements: { type: [Schema.Types.Mixed], required: true }
}, { timestamps: true });
checkpoint.index({ workspace: 1, board: 1, version: 1 }, { unique: true });
export const Checkpoint = mongoose.model("Checkpoint", checkpoint);
