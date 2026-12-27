import type { WhiteboardElement } from "@shared/types";

export type Action = { title: string; owner: string; due: string; done: boolean };

// Keep the checklist readable in the canvas, exported files and older clients.
// Removing the checkbox in the canvas turns an action back into an ordinary note.
export function actionText(action: Action) {
  return [
    (action.done ? "☑ " : "☐ ") + action.title.trim(),
    action.owner.trim() && "Owner: " + action.owner.trim(),
    action.due && "Due: " + action.due
  ].filter(Boolean).join("\n");
}

export function readAction(element: WhiteboardElement): Action | null {
  if (element.type !== "sticky" || !element.text || !/^[☐☑] /.test(element.text)) return null;
  const lines = element.text.slice(2).split("\n");
  const due = lines.length > 1 && /^Due: (\d{4}-\d{2}-\d{2})$/.exec(lines.at(-1)!);
  if (due) lines.pop();
  const owner = lines.length > 1 && /^Owner: (.+)$/.exec(lines.at(-1)!);
  if (owner) lines.pop();
  const title = lines.join("\n").trim();
  if (!title) return null;
  return { title, done: element.text[0] === "☑", owner: owner ? owner[1] : "", due: due ? due[1] : "" };
}

export function recap(title: string, actions: Action[]) {
  return [title + " — Action items", "", ...actions.map((action) => [
    (action.done ? "- [x] " : "- [ ] ") + action.title.replace(/\s+/g, " "),
    action.owner,
    action.due && "Due " + action.due
  ].filter(Boolean).join(" · "))].join("\n");
}
