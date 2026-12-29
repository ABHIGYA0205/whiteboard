import assert from "node:assert/strict";
import sharp from "sharp";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
// The last three are not on the list of chat apps that Next.js knows, and it may treat them as a normal visitor.
const APPS = ["WhatsApp/2.23", "LinkedInBot/1.0", "Slackbot-LinkExpanding 1.0", "TelegramBot (like TwitterBot)", "Iframely/1.3.1", "Mastodon/4.3", "Viber/22"];

/** What a chat app reads from a link: the tags in the head, without running any script. */
async function preview(path, app) {
  const response = await fetch(BASE_URL + path, { headers: { "User-Agent": app } });
  assert.equal(response.status, 200);
  const head = (await response.text()).split("</head>")[0];
  const tags = [...head.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"/g)];
  return Object.fromEntries(tags.map(([, name, content]) => [name, content.replaceAll("&amp;", "&")]));
}

async function checkPicture(url) {
  const { pathname, search } = new URL(url);
  const response = await fetch(BASE_URL + pathname + search);
  assert.match(response.headers.get("content-type"), /^image\/png/);
  const bytes = Buffer.from(await response.arrayBuffer());
  const { width, height } = await sharp(bytes).metadata();
  assert.deepEqual([width, height], [1200, 630]);
  assert.ok(bytes.length < 300_000, `The picture is too heavy for WhatsApp: ${bytes.length} bytes`);
}

const secret = "secret-invite-token";
for (const app of APPS) {
  const site = await preview("/", app);
  const board = await preview(`/board/private-board-id?share=${secret}`, app);

  assert.match(site["og:title"], /^Canvas Flow/, app);
  assert.match(board["og:title"], /invited to a board/, app);
  for (const tags of [site, board]) {
    assert.equal(tags["twitter:card"], "summary_large_image", app);
    assert.ok(tags["og:description"] && tags["og:image:alt"] && tags["twitter:image"], app);
    // An app that finds an address here opens it instead of the shared link.
    assert.equal(tags["og:url"], undefined, app);
  }
  assert.notEqual(site["og:image"], board["og:image"], app);
  assert.match(board.robots, /noindex/, app);
  assert.equal(site.robots, undefined, app);
  assert.doesNotMatch(JSON.stringify(board), /secret-invite-token|private-board-id/, app);
}

const app = APPS[0];
await checkPicture((await preview("/", app))["og:image"]);
await checkPicture((await preview("/board/any", app))["og:image"]);
console.log("Link previews: site and board pictures, for every chat app, without the board's address");
