import { randomUUID } from "node:crypto";
import type { Workshop, WorkshopCommand } from "@shared/workshop";
import type { BoardRole } from "../utils/token";

export class Session {
  readonly state: Workshop = {};
  private votes = new Map<string, number>();

  apply(cmd: WorkshopCommand, role: BoardRole, voter: string, now = Date.now()): boolean {
    if (!cmd || role === "viewer") return false;
    const { poll, timer } = this.state;
    if (cmd.type === "vote") {
      if (!poll || poll.id !== cmd.id || poll.closed || !Number.isInteger(cmd.index) ||
        cmd.index < 0 || cmd.index >= poll.options.length) return false;
      const previous = this.votes.get(voter);
      if (previous === cmd.index || (previous === undefined && this.votes.size >= 5000)) return false;
      if (previous !== undefined) poll.counts[previous]--;
      poll.counts[cmd.index]++;
      this.votes.set(voter, cmd.index);
      return true;
    }
    if (role !== "owner") return false;
    switch (cmd.type) {
      case "poll": {
        if (poll && !poll.closed) return false;
        if (typeof cmd.question !== "string" || !cmd.question.trim() || cmd.question.length > 160 ||
          !Array.isArray(cmd.options) || cmd.options.length < 2 || cmd.options.length > 8 ||
          !cmd.options.every(x => typeof x === "string" && x.trim() && x.length <= 100)) return false;
        const options = cmd.options.map(x => x.trim());
        if (new Set(options).size !== options.length) return false;
        this.votes.clear();
        this.state.poll = { id: randomUUID(), question: cmd.question.trim(), options, counts: options.map(() => 0), closed: false };
        return true;
      }
      case "close":
        if (!poll || poll.closed) return false;
        poll.closed = true;
        return true;
      case "clear":
        delete this.state.poll;
        this.votes.clear();
        return true;
      case "start":
        if (!Number.isInteger(cmd.seconds) || cmd.seconds < 1 || cmd.seconds > 7200) return false;
        this.state.timer = { endsAt: now + cmd.seconds * 1000, remaining: 0 };
        return true;
      case "pause":
        if (!timer || timer.endsAt <= now) return false;
        this.state.timer = { endsAt: 0, remaining: timer.endsAt - now };
        return true;
      case "resume":
        if (!timer?.remaining) return false;
        this.state.timer = { endsAt: now + timer.remaining, remaining: 0 };
        return true;
      case "reset":
        delete this.state.timer;
        return true;
      default: return false;
    }
  }
}
