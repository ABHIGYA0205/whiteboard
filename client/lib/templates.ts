import type { ElementType, WhiteboardElement } from "@shared/types";
import { newId } from "./id";

export type BoardTemplate = {
  id: string;
  title: string;
  description: string;
  generate: (originX: number, originY: number) => WhiteboardElement[];
};

const NOTE = { yellow: "#fef08a", peach: "#ffcfa3", pink: "#ffb3cf", lilac: "#d3c6ff", blue: "#a9ddff", mint: "#a6ecc4" };
const INK = { violet: "#8b5cf6", blue: "#2f80ff", green: "#22b573", orange: "#f5841f", red: "#f0443a", pink: "#ec4fa0", grey: "#8d84a8" };

type Extra = Partial<WhiteboardElement>;

function element(type: ElementType, x: number, y: number, width: number, height: number, extra: Extra): WhiteboardElement {
  return { id: newId(), type, x, y, width, height, strokeColor: INK.grey, strokeWidth: 2, points: [], ...extra };
}

/** A soft tint of an ink, for areas that notes lie on. */
const tint = (ink: string, strength = "1f") => ink + strength;
const note = (x: number, y: number, width: number, height: number, fillColor: string, text = "") =>
  element("sticky", x, y, width, height, { strokeColor: "#1c104222", fillColor, strokeWidth: 1, text, fontSize: 17 });
const heading = (x: number, y: number, text: string, strokeColor: string, fontSize = 22) =>
  element("text", x, y, text.length * fontSize * 0.56, fontSize * 1.2, { strokeColor, strokeWidth: 1, text, fontSize });
const area = (x: number, y: number, width: number, height: number, ink: string) =>
  element("rectangle", x, y, width, height, { strokeColor: tint(ink, "80"), fillColor: tint(ink), roundness: true });
const step = (type: "rectangle" | "diamond" | "circle", x: number, y: number, width: number, height: number, ink: string, text: string) =>
  element(type, x, y, width, height, { strokeColor: ink, fillColor: tint(ink, "47"), roundness: type === "rectangle", text });

/** Connects two elements. The ends stay attached when one of them moves. */
function connect(type: "arrow" | "line", from: WhiteboardElement, to: WhiteboardElement, start: [number, number], end: [number, number]) {
  return element(type, start[0], start[1], end[0] - start[0], end[1] - start[1], {
    startBinding: { elementId: from.id }, endBinding: { elementId: to.id }
  });
}

export const BOARD_TEMPLATES: BoardTemplate[] = [
  {
    id: "kanban",
    title: "Kanban board",
    description: "Move tasks from to do to done.",
    generate: (x, y) => {
      const column = (index: number, name: string, ink: string, notes: WhiteboardElement[]) =>
        [area(x + index * 280, y, 260, 430, ink), heading(x + index * 280 + 24, y + 22, name, ink), ...notes];
      return [
        ...column(0, "To do", INK.orange, [
          note(x + 24, y + 68, 212, 150, NOTE.yellow, "Write one task per note"), note(x + 24, y + 238, 212, 150, NOTE.peach)
        ]),
        ...column(1, "In progress", INK.blue, [note(x + 304, y + 68, 212, 150, NOTE.blue)]),
        ...column(2, "Done", INK.green, [note(x + 584, y + 68, 212, 150, NOTE.mint)])
      ];
    }
  },
  {
    id: "flowchart",
    title: "Process flow",
    description: "Map the steps and the decisions between them.",
    generate: (x, y) => {
      const start = step("rectangle", x, y + 30, 170, 80, INK.violet, "Start");
      const work = step("rectangle", x + 250, y + 30, 170, 80, INK.blue, "First step");
      const choice = step("diamond", x + 500, y, 170, 140, INK.orange, "OK?");
      const done = step("rectangle", x + 750, y + 30, 170, 80, INK.green, "Done");
      const again = step("rectangle", x + 500, y + 220, 170, 80, INK.red, "Fix it");
      return [
        start, work, choice, done, again,
        connect("arrow", start, work, [x + 170, y + 70], [x + 250, y + 70]),
        connect("arrow", work, choice, [x + 420, y + 70], [x + 500, y + 70]),
        connect("arrow", choice, done, [x + 670, y + 70], [x + 750, y + 70]),
        connect("arrow", choice, again, [x + 585, y + 140], [x + 585, y + 220])
      ];
    }
  },
  {
    id: "retro",
    title: "Sprint retro",
    description: "Look back, then agree on what to change.",
    generate: (x, y) => [
      ...([
        ["Went well", INK.green, NOTE.mint, "What should we keep doing?"],
        ["To improve", INK.orange, NOTE.peach, "What slowed us down?"],
        ["Next steps", INK.violet, NOTE.lilac, "Who does what, and by when?"]
      ] as const).flatMap(([name, ink, color, question], index) => {
        const left = x + index * 290;
        return [
          area(left, y, 270, 400, ink), heading(left + 24, y + 22, name, ink),
          note(left + 24, y + 68, 222, 140, color, question), note(left + 24, y + 228, 222, 140, color)
        ];
      })
    ]
  },
  {
    id: "mindmap",
    title: "Mind map",
    description: "Grow ideas out of one topic.",
    generate: (x, y) => {
      const topic = step("circle", x + 280, y + 130, 200, 120, INK.violet, "Main topic");
      const ideas = [
        note(x, y, 190, 110, NOTE.blue, "Idea"), note(x + 570, y, 190, 110, NOTE.pink, "Idea"),
        note(x, y + 270, 190, 110, NOTE.yellow, "Idea"), note(x + 570, y + 270, 190, 110, NOTE.mint, "Idea")
      ];
      return [
        topic, ...ideas,
        connect("line", topic, ideas[0], [x + 300, y + 155], [x + 190, y + 80]),
        connect("line", topic, ideas[1], [x + 460, y + 155], [x + 570, y + 80]),
        connect("line", topic, ideas[2], [x + 300, y + 225], [x + 190, y + 300]),
        connect("line", topic, ideas[3], [x + 460, y + 225], [x + 570, y + 300])
      ];
    }
  },
  {
    id: "week",
    title: "Week plan",
    description: "Spread the work over five days.",
    generate: (x, y) => ([
      ["Mon", INK.violet, NOTE.lilac], ["Tue", INK.blue, NOTE.blue], ["Wed", INK.green, NOTE.mint],
      ["Thu", INK.orange, NOTE.peach], ["Fri", INK.pink, NOTE.pink]
    ] as const).flatMap(([day, ink, color], index) => {
      const left = x + index * 196;
      return [area(left, y, 180, 340, ink), heading(left + 18, y + 18, day, ink), note(left + 16, y + 60, 148, 110, color)];
    })
  },
  {
    id: "decision",
    title: "Pros and cons",
    description: "Weigh a decision before you make it.",
    generate: (x, y) => [
      heading(x, y, "Should we do it?", INK.violet, 32),
      area(x, y + 62, 380, 330, INK.green), heading(x + 24, y + 84, "Pros", INK.green),
      note(x + 24, y + 130, 158, 110, NOTE.mint, "Reason"), note(x + 198, y + 130, 158, 110, NOTE.mint),
      note(x + 24, y + 256, 158, 110, NOTE.mint),
      area(x + 400, y + 62, 380, 330, INK.red), heading(x + 424, y + 84, "Cons", INK.red),
      note(x + 424, y + 130, 158, 110, NOTE.pink, "Reason"), note(x + 598, y + 130, 158, 110, NOTE.pink)
    ]
  }
];
