import { Session } from "./workshop";
import type { Server, Socket } from "socket.io";
import { getBoard, updateBoard, deleteBoard, hasValidTokenOwner } from "../services/board.service";
import { verifyBoardAccess, type BoardRole } from "../utils/token";
import { isBoardElement, isElementId, isPoint } from "../utils/boardPayload";
import { MAX_ELEMENT_POINTS } from "../shared/validate";
import { TokenBucket } from "../utils/tokenBucket";
import type { BoardComment, BoardDocument, DrawProgressPayload, PresenceUser, WhiteboardElement } from "@shared/types";

const PALETTE = ["#f43f5e", "#8b5cf6", "#06b6d4", "#10b981", "#f59e0b", "#ec4899", "#3b82f6", "#14b8a6", "#eab308"];

function colorFor(userId: string) {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) hash = (31 * hash + userId.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

type LiveBoard = {
  workshop: Session;
  users: Map<string, PresenceUser>;
  /** Everyone who is here through a link, with the way to end that connection. */
  guests: Map<string, () => void>;
  linkResets: number;
  previews: Map<string, WhiteboardElement>;
  deletedIds: Set<string>;
  version: number;
  idleTimer?: ReturnType<typeof setTimeout>;
};

const MAX_ROOM_CONNECTIONS = 200;
// Previews live in memory until they are saved, so one client must not be able to add them forever.
const MAX_PREVIEWS = 10_000;

function setPreview(room: LiveBoard, element: WhiteboardElement) {
  if (room.previews.size >= MAX_PREVIEWS && !room.previews.has(element.id)) return false;
  room.previews.set(element.id, element);
  return true;
}

const liveBoards = new Map<string, LiveBoard>();
const roomName = (boardId: string) => `board:${boardId}`;

function publishPresence(io: Server, boardId: string, room: LiveBoard) {
  const users = new Map(Array.from(room.users.values(), (user) => [user.userId, user]));
  io.to(roomName(boardId)).emit("presence:state", { boardId, users: Array.from(users.values()) });
}

export function publishBoardUpdate(io: Server, board: BoardDocument, changedIds: Iterable<string>) {
  const room = liveBoards.get(board.id);
  if (!room) return;

  const changed = new Set(changedIds);
  const deleted = new Set(board.deletedElementIds ?? []);
  const deletedIds = Array.from(changed).filter((id) => deleted.has(id));
  const elements = board.elements.filter((element) => changed.has(element.id));

  // A storage write confirms these ids. Keep other in-progress previews in the
  // room, including strokes that did not exist when the save started.
  room.version = Math.max(room.version, board.version);
  for (const id of changed) room.previews.delete(id);
  for (const id of deletedIds) room.deletedIds.add(id);
  io.to(roomName(board.id)).emit("board:committed", { boardId: board.id, elements, deletedIds, version: board.version });
}

export function publishBoardDeletion(io: Server, boardId: string) {
  const room = liveBoards.get(boardId);
  if (room?.idleTimer) clearTimeout(room.idleTimer);
  liveBoards.delete(boardId);
  io.to(roomName(boardId)).emit("board-deleted", { boardId });
  io.in(roomName(boardId)).socketsLeave(roomName(boardId));
}

export function publishBoardRename(io: Server, boardId: string, title: string) {
  io.to(roomName(boardId)).emit("board:renamed", { boardId, title });
}

export function publishComment(io: Server | undefined, boardId: string, comment: BoardComment) {
  io?.to(roomName(boardId)).emit("comment:saved", { boardId, comment });
}

export function publishCommentDeletion(io: Server | undefined, boardId: string, id: string) {
  io?.to(roomName(boardId)).emit("comment:deleted", { boardId, id });
}

export function publishBoardClaim(io: Server, boardId: string) {
  const room = liveBoards.get(boardId);
  if (!room) return;
  if (room.idleTimer) clearTimeout(room.idleTimer);
  liveBoards.delete(boardId);
  io.to(roomName(boardId)).emit("join-denied", { boardId, code: "TOKEN_REQUIRED" });
  io.in(roomName(boardId)).socketsLeave(roomName(boardId));
}

/** Everyone who came in through a link has to leave. The owner stays. */
export function publishLinkReset(io: Server, boardId: string, linkResets: number) {
  const room = liveBoards.get(boardId);
  if (!room) return;
  room.linkResets = Math.max(room.linkResets, linkResets);
  for (const remove of [...room.guests.values()]) remove();
}

export function registerBoardSocket(io: Server, socket: Socket) {
  const requestedId = socket.handshake.auth.userId || socket.handshake.query.userId;
  const userId = isElementId(requestedId) ? requestedId : socket.id;
  const name = socket.handshake.auth.name;
  const identity: PresenceUser = {
    userId,
    name: (typeof name === "string" && name.trim().slice(0, 80)) || `User-${userId.slice(0, 4)}`,
    color: colorFor(userId)
  };
  socket.emit("identity", identity);

  let membership: { boardId: string; role: BoardRole; expiresAt?: number } | undefined;
  let joinAttempt = 0;

  function leaveBoard() {
    if (!membership) return;
    const { boardId } = membership;
    membership = undefined;
    void socket.leave(roomName(boardId));
    const room = liveBoards.get(boardId);
    room?.guests.delete(socket.id);
    if (!room?.users.delete(socket.id)) return;
    if (room.users.size > 0) {
      publishPresence(io, boardId, room);
    } else {
      // Give a reconnecting editor time to recover unpersisted live strokes.
      room.idleTimer = setTimeout(() => liveBoards.delete(boardId), 120_000);
      room.idleTimer.unref();
    }
  }

  function joinedRoom(boardId: unknown, mayWrite = false) {
    if (typeof boardId !== "string" || membership?.boardId !== boardId || !socket.rooms.has(roomName(boardId))) return;
    if (membership.expiresAt && membership.expiresAt <= Date.now()) {
      leaveBoard();
      socket.emit("join-denied", { boardId, code: "TOKEN_INVALID" });
      return;
    }
    if (mayWrite && membership.role === "viewer") return;
    return liveBoards.get(boardId);
  }

  function sendState(board: BoardDocument, room: LiveBoard) {
    const elements = new Map(board.elements.map((element) => [element.id, element]));
    for (const [id, element] of room.previews) elements.set(id, element);
    const deletedIds = new Set([...board.deletedElementIds ?? [], ...room.deletedIds]);
    for (const id of deletedIds) elements.delete(id);
    socket.emit("board:state", {
      boardId: board.id,
      title: board.title,
      elements: Array.from(elements.values()),
      deletedIds: Array.from(deletedIds),
      version: Math.max(board.version, room.version)
    });
  }

  // Pointer events arrive once per animation frame, a few kinds at a time. Events that read or write
  // storage are much rarer. A dropped preview is harmless: the saved change still reaches everyone.
  const liveEvents = new TokenBucket(1200, 600);
  const storageEvents = new TokenBucket(30, 5);

  // Ignore payloads without the object shape shared by all board events.
  socket.use(([event, payload], next) => {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) return;
    const usesStorage = event === "join-board" || event === "request-state" || event === "clear-board" ||
      (event === "replace-elements" && payload.preview !== true);
    if ((usesStorage ? storageEvents : liveEvents).take()) return next();
    // The client retries a join after this answer.
    if (event === "join-board" && isElementId(payload.boardId)) socket.emit("join-unavailable", { boardId: payload.boardId });
  });

  socket.on("join-board", async ({ boardId, userName, token }) => {
    if (!isElementId(boardId)) return;
    const attempt = ++joinAttempt;
    try {
      const board = await getBoard(boardId);
      if (!socket.connected || attempt !== joinAttempt) return;
      const candidate = token ?? socket.handshake.auth.token;
      // The links can be reset while the board is being read. The room hears about that first.
      const linkResets = Math.max(board?.linkResets ?? 0, liveBoards.get(boardId)?.linkResets ?? 0);
      const verified = verifyBoardAccess(candidate, { id: boardId, linkResets });

      let denial: string | undefined;
      if (!board) denial = "BOARD_NOT_FOUND";
      else if (hasValidTokenOwner(board.ownerId) && !verified.valid) {
        denial = verified.reason === "RESET" ? "LINK_RESET" : candidate ? "TOKEN_INVALID" : "TOKEN_REQUIRED";
      }
      if (!board || denial) {
        if (membership?.boardId === boardId) leaveBoard();
        socket.emit("join-denied", { boardId, code: denial });
        return;
      }

      const occupied = liveBoards.get(boardId)?.users;
      if (occupied && occupied.size >= MAX_ROOM_CONNECTIONS && !occupied.has(socket.id)) {
        socket.emit("join-unavailable", { boardId });
        return;
      }

      if (membership?.boardId !== boardId) leaveBoard();
      membership = {
        boardId,
        role: verified.valid ? verified.payload.role : "editor",
        expiresAt: verified.valid ? verified.payload.exp * 1000 : undefined
      };
      if (typeof userName === "string" && userName.trim()) identity.name = userName.trim().slice(0, 80);
      void socket.join(roomName(boardId));

      let room = liveBoards.get(boardId);
      if (!room) {
        room = { workshop: new Session(), users: new Map(), guests: new Map(), linkResets, previews: new Map(), deletedIds: new Set(), version: board.version };
        liveBoards.set(boardId, room);
      }
      if (room.idleTimer) {
        clearTimeout(room.idleTimer);
        room.idleTimer = undefined;
      }
      for (const id of board.deletedElementIds ?? []) room.deletedIds.add(id);
      room.users.set(socket.id, { ...identity });
      if (membership.role === "owner") room.guests.delete(socket.id);
      else room.guests.set(socket.id, () => {
        leaveBoard();
        socket.emit("join-denied", { boardId, code: "LINK_RESET" });
      });
      sendState(board, room);
      socket.emit("workshop:state", { boardId, state: room.workshop.state, now: Date.now() });
      publishPresence(io, boardId, room);
    } catch {
      if (socket.connected && attempt === joinAttempt) {
        socket.emit("join-unavailable", { boardId });
      }
    }
  });

  const voter = isElementId(socket.handshake.auth.voter) ? socket.handshake.auth.voter : userId;
  socket.on("workshop:command", ({ boardId, command }) => {
    const room = joinedRoom(boardId, true);
    if (!room || !membership) return;
    if (!room.workshop.apply(command, membership.role, voter)) return;
    io.to(roomName(boardId)).emit("workshop:state", { boardId, state: room.workshop.state, now: Date.now() });
  });

  socket.on("request-presence", ({ boardId }) => {
    const room = joinedRoom(boardId);
    if (!room) return;
    socket.emit("presence:state", { boardId, users: Array.from(room.users.values()) });
  });

  socket.on("request-state", async ({ boardId }) => {
    const room = joinedRoom(boardId);
    if (!room) return;
    try {
      const board = await getBoard(boardId);
      if (board && joinedRoom(boardId) === room) sendState(board, room);
    } catch {
      socket.emit("join-unavailable", { boardId });
    }
  });

  socket.on("leave-board", ({ boardId }) => {
    joinAttempt++;
    if (boardId === membership?.boardId) leaveBoard();
  });

  for (const event of ["draw", "update-element"]) {
    socket.on(event, ({ boardId, element }) => {
      const room = joinedRoom(boardId, true);
      if (!room || !isBoardElement(element) || room.deletedIds.has(element.id)) return;
      if (!setPreview(room, element)) return;
      socket.to(roomName(boardId)).emit(event, { boardId, element });
    });
  }

  socket.on("draw-progress", ({ boardId, elementId, points, x, y, width, height }: DrawProgressPayload) => {
    const room = joinedRoom(boardId, true);
    const element = room?.previews.get(elementId);
    if (!element || element.type !== "pencil" || !Array.isArray(points) || points.length === 0 ||
        !points.every(isPoint) || ![x, y, width, height].every(Number.isFinite)) return;
    element.points ??= [];
    if (element.points.length + points.length > MAX_ELEMENT_POINTS) return;
    for (const point of points) element.points.push(point);
    Object.assign(element, { x, y, width, height });
    socket.to(roomName(boardId)).emit("draw-progress", { boardId, elementId, points, x, y, width, height });
  });

  socket.on("update-user-name", ({ boardId, name }) => {
    const target = boardId ?? membership?.boardId;
    const room = joinedRoom(target);
    if (!room || typeof name !== "string" || !name.trim()) return;
    identity.name = name.trim().slice(0, 80);
    room.users.set(socket.id, { ...identity });
    publishPresence(io, target, room);
  });

  socket.on("cursor-position", ({ boardId, cursor }) => {
    if (!joinedRoom(boardId) || !isPoint(cursor)) return;
    socket.to(roomName(boardId)).volatile.emit("cursor-position", {
      boardId, cursor: { x: cursor.x, y: cursor.y, ...identity }
    });
  });

  socket.on("cursor-leave", ({ boardId }) => {
    if (joinedRoom(boardId)) socket.to(roomName(boardId)).emit("cursor-leave", { boardId, userId });
  });

  socket.on("laser-point", ({ boardId, point, color }) => {
    if (!joinedRoom(boardId, true) || !isPoint(point)) return;
    socket.to(roomName(boardId)).volatile.emit("laser-point", {
      boardId, point, color: typeof color === "string" && color.length <= 64 ? color : identity.color
    });
  });

  socket.on("replace-elements", ({ boardId, elements, deletedIds = [], preview }) => {
    const room = joinedRoom(boardId, true);
    if (!room || !Array.isArray(elements) || !elements.every(isBoardElement) ||
        !Array.isArray(deletedIds) || !deletedIds.every(isElementId)) return;
    for (const id of deletedIds) {
      room.previews.delete(id);
      room.deletedIds.add(id);
    }
    const upserts = elements.filter((element) => !room.deletedIds.has(element.id));
    for (const element of upserts) setPreview(room, element);
    socket.to(roomName(boardId)).emit("replace-elements", { boardId, elements: upserts, deletedIds });

    if (preview !== true) {
      void updateBoard(boardId, upserts, undefined, deletedIds).then((board) => {
        publishBoardUpdate(io, board, [...upserts.map(({ id }) => id), ...deletedIds]);
        if (joinedRoom(boardId) === room) socket.emit("replace-elements", { boardId, elements: [], version: board.version });
      }).catch(() => {});
    }
  });

  // Retain support for older clients. The current client sends explicit
  // tombstones over the same delta path as any other edit.
  socket.on("clear-board", async ({ boardId }) => {
    const room = joinedRoom(boardId, true);
    if (!room) return;
    const ids = Array.from(room.previews.keys());
    try {
      const board = await getBoard(boardId);
      if (!board || joinedRoom(boardId, true) !== room) return;
      ids.push(...board.elements.map((element) => element.id));
      const updated = await updateBoard(boardId, [], undefined, ids);
      publishBoardUpdate(io, updated, ids);
      socket.to(roomName(boardId)).emit("replace-elements", { boardId, elements: [], deletedIds: ids, version: updated.version });
    } catch {}
  });

  socket.on("delete-board", async ({ boardId }) => {
    if (!joinedRoom(boardId, true) || membership?.role !== "owner") return;
    try {
      await deleteBoard(boardId);
      publishBoardDeletion(io, boardId);
    } catch {}
  });

  socket.on("disconnect", leaveBoard);
}
