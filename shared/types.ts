export type ToolType =
  | "select"
  | "pan"
  | "eraser"
  | "pencil"
  | "rectangle"
  | "diamond"
  | "circle"
  | "ellipse"
  | "line"
  | "arrow"
  | "text"
  | "image"
  | "sticky"
  | "laser"
  | "comment";

export type Point = {
  x: number;
  y: number;
};

export type ElementType = Exclude<ToolType, "select" | "pan" | "eraser" | "laser" | "comment">;

export type WhiteboardElement = {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  strokeColor: string;
  strokeWidth: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  fillColor?: string;
  fillStyle?: "transparent" | "semi" | "solid" | "none" | "hachure" | string;
  roughness?: number; // 0 = architect/clean, 1 = artist, 2 = cartoonist
  roundness?: boolean | number;
  text?: string;
  fontSize?: number;
  imageUrl?: string;
  opacity?: number;
  isLocked?: boolean;
  startBinding?: { elementId: string };
  endBinding?: { elementId: string };
  /** Layer number, written by a layer change (see layers.ts). Absent = the element keeps its array slot. */
  z?: number;
  points: Point[];
};

export type CanvasViewport = {
  x: number;
  y: number;
  zoom: number;
};

export type CursorPosition = {
  userId: string;
  x: number;
  y: number;
  color?: string;
  name?: string;
  lastSeen?: number;
};

export type PresenceUser = {
  userId: string;
  name: string;
  color: string;
};

export const MAX_COMMENT_LENGTH = 1000;
export const MAX_COMMENTS_PER_BOARD = 500;
export const MAX_REPLIES_PER_COMMENT = 100;

export type BoardComment = {
  id: string;
  /** Goes up with every change. */
  rev: number;
  x: number;
  y: number;
  /** The element it was placed on, and where on it, from 0 to 1. */
  elementId?: string;
  rx?: number;
  ry?: number;
  solved: boolean;
  /** The comment itself, then the replies. */
  messages: { id: string; name: string; text: string; at: string }[];
};

export type BoardDocument = {
  id: string;
  version: number;
  title?: string;
  ownerId?: string;
  ownerToken?: string;
  claimable?: boolean;
  /** Set on creation when a session was sent: whether the board was saved to that account. */
  inAccount?: boolean;
  shareToken?: string;
  /** How often the owner has reset the invite links. Links made before the last reset no longer work. */
  linkResets?: number;
  backgroundColor?: string;
  /** Ids of elements that were explicitly deleted (tombstones). */
  deletedElementIds?: string[];
  elements: WhiteboardElement[];
  createdAt: string;
  updatedAt?: string;
};

/** A board on the "My boards" page. Without a role there is no access, and nothing else is known. */
export type BoardListing = { id: string; role: "owner" | "editor" | "viewer" | null; title?: string; updatedAt?: string };
export const MAX_LISTED_BOARDS = 500;
export const MAX_PREVIEWS_PER_REQUEST = 12;

export const DEFAULT_BOARD_TITLE = "Untitled Board";
export const MAX_BOARD_TITLE_LENGTH = 100;

export type BoardOp = {
  op: "add" | "update" | "delete";
  element: WhiteboardElement;
};

export type DrawEventPayload = {
  boardId: string;
  element: WhiteboardElement;
};

/**
 * Incremental stroke update. Sending the whole element on every pointermove is
 * O(points^2) per stroke — a 500-point pencil line pushed ~2 MB through the
 * server — which saturates small instances and makes live sync lag. Only the
 * points added since the last event are sent instead.
 */
export type DrawProgressPayload = {
  boardId: string;
  elementId: string;
  /** Points appended since the previous event for this element. */
  points: Point[];
  x: number;
  y: number;
  width: number;
  height: number;
};

export type CursorEventPayload = {
  boardId: string;
  cursor: CursorPosition;
};

export type UpdateElementPayload = DrawEventPayload;

export type PresenceLeavePayload = {
  boardId: string;
  userId: string;
};

export type LaserEventPayload = {
  boardId: string;
  userId: string;
  point: Point;
  color: string;
};
