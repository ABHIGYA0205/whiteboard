import mongoose, { Schema } from "mongoose";

export const Account = mongoose.model("Account", new Schema({
  id: { type: String, required: true, unique: true },
  // Google's permanent id for the person. An email address can change or be handed to someone else.
  googleId: { type: String, required: true, unique: true },
  email: { type: String, required: true },
  name: { type: String, required: true }
}, { timestamps: true }));

const session = new Schema({
  // Only a hash is stored, so a copy of the database cannot be used to sign in.
  tokenHash: { type: String, required: true, unique: true },
  account: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true }
});
// MongoDB removes a session by itself once it has expired.
session.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Session = mongoose.model("Session", session);
