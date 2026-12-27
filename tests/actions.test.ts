import { test } from "node:test";
import assert from "node:assert/strict";
import { actionText, readAction, recap } from "../client/lib/actions";
import type { WhiteboardElement } from "../shared/types";

const note: WhiteboardElement = {
  id: "idea", type: "sticky", x: 4, y: 5, width: 280, height: 180, strokeColor: "#202020", strokeWidth: 1, points: []
};

test("actions survive the board JSON format and keep multiline text, optional owners and dates", () => {
  for (const done of [true, false]) {
    for (const owner of ["", "Asha G."]) {
      for (const due of ["", "2027-01-15"]) {
        const action = { title: "Book a room\nBring the demo", owner, due, done };
        const restored = JSON.parse(JSON.stringify({ ...note, text: actionText(action) }));
        assert.deepEqual(readAction(restored), action);
      }
    }
  }
});

test("ordinary notes and labels stay out of the checklist", () => {
  assert.equal(readAction({ ...note, text: "Owner: Jo" }), null);
  assert.equal(readAction({ ...note, type: "text", text: "☐ Label" }), null);
  assert.equal(readAction({ ...note, text: "☑   " }), null);
});

test("recap produces a readable task list", () => {
  assert.equal(recap("Retro", [
    { title: "Schedule\ninterviews", owner: "Asha", due: "", done: false },
    { title: "Send invitations", owner: "", due: "2027-01-15", done: true }
  ]), "Retro — Action items\n\n- [ ] Schedule interviews · Asha\n- [x] Send invitations · Due 2027-01-15");
});
