"use client";

import { useState, useEffect, useRef } from "react";
import {
  CheckCircle2, CloudOff, Download, Eraser, FolderOpen, House, Keyboard, ListChecks, Loader2, Menu, MessageCircle, Moon, Scan,
  Search, Sun, Timer, Trash2, X
} from "lucide-react";
import { useBoardStore } from "@/store/boardStore";
import { AccountButton } from "@/components/Common/AccountDialog";
import { BOARD_BACKGROUND, exportSelectionToImage } from "@/components/Canvas/drawingUtils";
import { exportToSvg } from "@/components/Canvas/svgExport";

import { createBoard } from "@/lib/api";
import { isOutsideBoard } from "@/lib/boardClipboard";
import { readBoardSnapshot } from "@/lib/boardSnapshot";
import { clearRecentBoards, readRecentBoards, rememberRecentBoard, removeRecentBoard, type RecentBoard } from "@/lib/recentBoards";

type SidebarProps = {
  boardId: string;
  saveStatus?: "saved" | "saving" | "conflict" | "error";
  isViewer?: boolean;
  boardTitle?: string;
  mobileTitleEditor: React.ReactNode;
  onWorkshop: () => void;
  onOrganize: (mode: "find" | "actions") => void;
  onComments: () => void;
  onClear: () => void;
  onFit: () => void;
  onDeleteBoard?: () => void;
  onShowShortcuts?: () => void;
};

const STATUS = {
  saved: <><CheckCircle2 size={14} /> Saved</>,
  saving: <><Loader2 size={14} className="animate-spin" /> Saving</>,
  conflict: <><Loader2 size={14} className="animate-spin" /> Saving</>,
  error: <><CloudOff size={14} /> Not saved</>
};

export function Sidebar({ boardId, boardTitle, mobileTitleEditor, saveStatus, isViewer, onWorkshop, onOrganize, onComments, onClear, onFit, onDeleteBoard, onShowShortcuts }: SidebarProps) {
  const [isOpen, setIsOpen] = useState(false);
  const theme = useBoardStore((state) => state.theme);
  const setTheme = useBoardStore((state) => state.setTheme);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const elements = useBoardStore((state) => state.elements);
  const [recentBoards, setRecentBoards] = useState<RecentBoard[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) setRecentBoards(readRecentBoards());
    else setExportNotice(null);
  }, [isOpen]);

  const otherBoards = recentBoards.filter(({ id }) => id !== boardId);

  // Close menu on click/touch outside on the board
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (
        isOpen &&
        panelRef.current &&
        !panelRef.current.contains(event.target as Node) &&
        !triggerRef.current?.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
    };
  }, [isOpen]);

  // A6.5: Close menu on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const handleOpenClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileOpen = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || isImporting) return;

    setImportError(null);
    setIsImporting(true);
    try {
      const snapshot = await readBoardSnapshot(file);
      const board = await createBoard(undefined, snapshot);
      rememberRecentBoard(board.id, board.title ?? snapshot.title);
      window.location.assign(`/board/${encodeURIComponent(board.id)}`);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "Could not import the board.");
    } finally {
      setIsImporting(false);
    }
  };

  const download = (href: string, extension: string) => {
    const link = document.createElement("a");
    link.download = `whiteboard-${boardId.slice(0, 8)}.${extension}`;
    link.href = href;
    link.click();
  };

  const downloadFile = (content: string, type: string, extension: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    download(url, extension);
    // Some browsers read the file after the click returns.
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    setIsOpen(false);
  };

  const handleSaveTo = () => downloadFile(JSON.stringify(elements, null, 2), "application/json", "json");

  const handleExport = () => {
    setExportNotice(null);
    if (elements.length === 0) {
      setExportNotice("There is nothing on the board to export yet.");
      return;
    }
    const image = exportSelectionToImage(elements, theme, BOARD_BACKGROUND[theme]);
    if (!image) {
      setExportNotice("Could not create the image. Try SVG instead.");
      return;
    }
    download(image.dataUrl, "png");
    if (image.omittedImages) {
      setExportNotice("Exported without the pictures: their site does not allow copying them.");
      return;
    }
    setIsOpen(false);
  };

  const handleExportSvg = () =>
    downloadFile(exportToSvg(elements, theme, BOARD_BACKGROUND[theme]), "image/svg+xml;charset=utf-8", "svg");

  const exportImage = useRef(handleExport);
  exportImage.current = handleExport;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.key.toLowerCase() !== "e" || isOutsideBoard(event.target)) return;
      event.preventDefault();
      setIsOpen(true);
      exportImage.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <>
      <button
        ref={triggerRef}
        className="sidebar-trigger"
        onClick={() => setIsOpen(!isOpen)}
        title="Open menu"
        aria-label="Open menu"
        aria-expanded={isOpen}
      >
        {isOpen ? <X size={20} /> : <Menu size={20} />}
      </button>

      {isOpen && <div className="sidebar-backdrop" onClick={() => setIsOpen(false)} />}

      {isOpen && (
        <div className="sidebar-panel open" ref={panelRef} role="dialog" aria-label="Board settings and file menu" aria-modal={isOpen}>
          <div className="menu-heading">
            <div className="sidebar-board-title">{boardTitle || "Canvas Flow"}</div>
            <div className="sidebar-board-title-editor">{mobileTitleEditor}</div>
            <div className="menu-status" data-status={saveStatus}>
              {saveStatus && STATUS[saveStatus]}
              {isViewer && <span className="menu-viewer">View only</span>}
            </div>
          </div>

          <div className="menu-tiles">
            {[
              { label: "Comments", icon: <MessageCircle size={19} />, run: onComments },
              { label: "Action items", icon: <ListChecks size={19} />, run: () => onOrganize("actions") },
              { label: "Find on board", icon: <Search size={19} />, run: () => onOrganize("find") },
              { label: "Workshop", icon: <Timer size={19} />, run: onWorkshop }
            ].map(({ label, icon, run }) => (
              <button key={label} type="button" onClick={() => { setIsOpen(false); run(); }}>{icon} {label}</button>
            ))}
          </div>

          <div className="menu-section">
            <div className="menu-row">
              <span><Download size={17} /> Download</span>
              <div className="menu-choices">
                <button type="button" onClick={handleExport} aria-label="Export canvas to PNG image" title="Picture (Cmd/Ctrl+Shift+E)">PNG</button>
                <button type="button" onClick={handleExportSvg} aria-label="Export canvas to vector SVG" title="Drawing that stays sharp at any size">SVG</button>
                <button type="button" onClick={handleSaveTo} aria-label="Save board to JSON file" title="Board file that you can open again">File</button>
              </div>
            </div>
            {exportNotice && <p className="menu-notice" role="alert">{exportNotice}</p>}
            <input type="file" ref={fileInputRef} style={{ display: "none" }} accept=".json" onChange={handleFileOpen} />
            <button type="button" className="menu-item" onClick={handleOpenClick} aria-label="Open board file" disabled={isImporting}>
              <FolderOpen size={17} /> {isImporting ? "Opening…" : "Open a board file"}
            </button>
            {importError && <p className="menu-notice" role="alert">{importError}</p>}
            <button type="button" className="menu-item" onClick={() => { onFit(); setIsOpen(false); }}><Scan size={17} /> <span>Fit board to screen</span></button>
            <button type="button" className="menu-item" aria-label="Keyboard Shortcuts & Help" onClick={() => { onShowShortcuts?.(); setIsOpen(false); }}>
              <Keyboard size={17} /> Shortcuts <kbd>?</kbd>
            </button>
            <div className="menu-row">
              <span>{theme === "light" ? <Sun size={17} /> : <Moon size={17} />} Theme</span>
              <div className="menu-choices">
                <button type="button" aria-pressed={theme === "light"} onClick={() => setTheme("light")} aria-label="Switch to light theme">Light</button>
                <button type="button" aria-pressed={theme === "dark"} onClick={() => setTheme("dark")} aria-label="Switch to dark theme">Dark</button>
              </div>
            </div>
          </div>

          {otherBoards.length > 0 && (
            <div className="menu-section">
              <div className="menu-title">
                <h4>Recent boards</h4>
                <button type="button" onClick={() => setRecentBoards(clearRecentBoards())}>Clear all</button>
              </div>
              {otherBoards.slice(0, 4).map((board) => (
                <div key={board.id} className="menu-recent">
                  <button type="button" className="menu-item" onClick={() => window.location.assign(`/board/${encodeURIComponent(board.id)}`)}>
                    <span>{board.title || `Board #${board.id.slice(0, 8)}`}</span>
                  </button>
                  <button type="button" className="menu-remove" onClick={() => setRecentBoards(removeRecentBoard(board.id))}
                    title="Remove from this list" aria-label={`Remove ${board.title || `board ${board.id.slice(0, 8)}`} from recent boards`}>
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="menu-section">
            <div onClick={() => setIsOpen(false)}><AccountButton className="menu-item" /></div>
            <button type="button" className="menu-item" onClick={() => window.location.assign("/")} aria-label="Go to homepage">
              <House size={17} /> All boards
            </button>
          </div>

          {(!isViewer || onDeleteBoard) && (
            <div className="menu-section menu-danger">
              {!isViewer && <button type="button" onClick={() => { onClear(); setIsOpen(false); }} aria-label="Reset the canvas"><Eraser size={16} /> Clear board</button>}
              {onDeleteBoard && <button type="button" aria-label="Delete this board" onClick={() => {
                if (!window.confirm("Permanently delete this board? This action cannot be undone.")) return;
                onDeleteBoard();
                setIsOpen(false);
              }}><Trash2 size={16} /> Delete board</button>}
            </div>
          )}
        </div>
      )}
    </>
  );
}
