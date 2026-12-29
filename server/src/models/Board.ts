import mongoose, { Schema } from "mongoose";

const pointSchema = new Schema(
  {
    x: { type: Number, required: true },
    y: { type: Number, required: true }
  },
  { _id: false, strict: "throw" }
);

const elementSchema = new Schema(
  {
    id: { type: String, required: true },
    type: {
      type: String,
      enum: ["pencil", "rectangle", "diamond", "circle", "ellipse", "line", "arrow", "text", "image", "sticky"],
      required: true
    },
    x: { type: Number, required: true },
    y: { type: Number, required: true },
    width: { type: Number, required: true },
    height: { type: Number, required: true },
    strokeColor: { type: String, required: true },
    strokeWidth: { type: Number, required: true },
    strokeStyle: { type: String, default: "solid" },
    fillColor: { type: String, default: "transparent" },
    fillStyle: { type: String, default: "transparent" },
    roughness: { type: Number, default: 0 },
    roundness: { type: Schema.Types.Mixed, default: false },
    text: { type: String, default: "" },
    // No default: a label, a note and a text box each start at a different size, which the client knows.
    fontSize: { type: Number },
    imageUrl: { type: String, default: "" },
    opacity: { type: Number, default: 1 },
    isLocked: { type: Boolean, default: false },
    startBinding: { type: Schema.Types.Mixed },
    endBinding: { type: Schema.Types.Mixed },
    // Layer number, written by a layer change on the client. No default: most elements have none.
    z: { type: Number },
    points: { type: [pointSchema], default: [] }
  },
  { _id: false, strict: false }
);

const boardSchema = new Schema(
  {
    id: { type: String, required: true, unique: true, index: true },
    version: { type: Number, default: 0, required: true },
    title: { type: String, default: "Untitled Board" },
    workspace: { type: String, index: true },
    account: { type: String, index: true },
    ownerId: { type: String },
    shareToken: { type: String },
    // No default: most boards never have their links reset.
    linkResets: { type: Number },
    backgroundColor: { type: String, default: "" },
    // Tombstones so two concurrent saves cannot resurrect/anihilate each other's work
    deletedElementIds: { type: [String], default: [] },
    elements: { type: [elementSchema], default: [] }
  },
  {
    timestamps: true,
    strict: false
  }
);

export const BoardModel = mongoose.models.Board || mongoose.model("Board", boardSchema);
