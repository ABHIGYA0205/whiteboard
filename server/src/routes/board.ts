import { Router } from "express";
import {
  cleanBoardController,
  createBoardController,
  copyBoardController,
  listBoardsController,
  previewBoardsController,
  renameBoardController,
  getBoardController,
  updateBoardController,
  deleteBoardController,
  applyBoardOpsController,
  uploadImageController,
  claimBoardController,
  shareBoardController,
  resetLinksController
} from "../controllers/board.controller";
import { commentsRouter } from "./comments";
import { rateLimiter } from "../middlewares/rateLimiter";

export const boardRouter = Router();
boardRouter.use((_request, response, next) => {
  response.setHeader("Cache-Control", "no-store");
  next();
});

const generalLimiter = rateLimiter({ windowMs: 60 * 1000, max: 120 });
const createLimiter = rateLimiter({ windowMs: 60 * 1000, max: 20, message: "Too many boards created. Please wait." });

// Autosave batches have their own allowance because editors on the same
// network can share an IP address.
const autosaveLimiter = rateLimiter({ windowMs: 60 * 1000, max: 900 });
boardRouter.post("/:id/ops", autosaveLimiter, applyBoardOpsController);
// Every open board reads its comments once, so they have their own allowance too.
boardRouter.use("/:id/comments", commentsRouter);
// The page with all boards reads the list once and then a picture of each board that scrolls into view.
const listLimiter = rateLimiter({ windowMs: 60 * 1000, max: 90 });
boardRouter.post("/list", listLimiter, listBoardsController);
boardRouter.post("/previews", listLimiter, previewBoardsController);
boardRouter.use(generalLimiter);

boardRouter.post("/", createLimiter, createBoardController);
boardRouter.post("/clean", cleanBoardController);
// An upload can be 8 MB and needs no board, so it has a lower limit of its own.
const uploadLimiter = rateLimiter({ windowMs: 60 * 1000, max: 40, message: "Too many image uploads. Please wait a minute." });
boardRouter.post("/upload", uploadLimiter, uploadImageController);
boardRouter.post("/:id/claim", claimBoardController);
boardRouter.post("/:id/copy", createLimiter, copyBoardController);
boardRouter.post("/:id/share", shareBoardController);
boardRouter.post("/:id/share/reset", resetLinksController);
boardRouter.get("/:id", getBoardController);
boardRouter.patch("/:id", renameBoardController);
boardRouter.put("/:id", updateBoardController);
boardRouter.delete("/:id", deleteBoardController);
