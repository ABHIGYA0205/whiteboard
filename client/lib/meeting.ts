import { readAction, recap } from "./actions";
import type { WhiteboardElement } from "@shared/types";

type Model = {
  summarize(text: string, options: { signal: AbortSignal }): Promise<string>;
  destroy(): void;
};
type Summarizer = {
  availability(): Promise<string>;
  create(options: { type: "key-points"; format: "markdown"; length: "medium"; signal: AbortSignal }): Promise<Model>;
};

export function meetingSource(elements: WhiteboardElement[], transcript: string) {
  const actions = elements.flatMap(el => readAction(el) ?? []);
  const notes = elements.filter(el => !readAction(el)).map(el => el.text?.trim()).filter(Boolean);
  const lines = [...new Set([transcript, ...notes].join("\n").split(/\n+/).map(s => s.trim()).filter(Boolean))];
  return { actions, lines };
}

export async function summarizeMeeting(
  title: string, source: ReturnType<typeof meetingSource>, signal: AbortSignal,
  ai = (globalThis as typeof globalThis & { Summarizer?: Summarizer }).Summarizer
) {
  const { lines, actions } = source;
  const text = lines.join("\n");
  let model: Model | undefined;
  let summary = "";
  try {
    if (text && ai && await ai.availability() !== "unavailable") {
      model = await ai.create({ type: "key-points", format: "markdown", length: "medium", signal });
      summary = (await model.summarize(text.slice(0, 12000), { signal })).trim();
    }
  } catch {
    signal.throwIfAborted();
  } finally {
    model?.destroy();
  }
  signal.throwIfAborted();
  const extract = lines.slice(0, 8).map(line => "- " + line).join("\n");
  return {
    generated: Boolean(summary),
    partial: summary ? text.length > 12000 : lines.length > 8,
    content: [title, summary || extract, actions.length && recap("Follow-up", actions)].filter(Boolean).join("\n\n")
  };
}
