export type Workshop = {
  timer?: { endsAt: number; remaining: number };
  poll?: { id: string; question: string; options: string[]; counts: number[]; closed: boolean };
};
export type WorkshopCommand =
  | { type: "start"; seconds: number }
  | { type: "pause" | "resume" | "reset" | "close" | "clear" }
  | { type: "poll"; question: string; options: string[] }
  | { type: "vote"; id: string; index: number };
