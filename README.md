# Canvas Flow

A high-performance, real-time collaborative whiteboard built with Next.js 16, TypeScript, Node.js Express, Socket.io, Zustand, and MongoDB. Features an infinite canvas, multi-user live cursors, presence awareness with follow-mode, heuristic auto-clean shape detection, and AI sketch enhancement.

---

## Run a retrospective

1. Start a **Sprint retro** board and share an editor link with your team.
2. Press **Cmd/Ctrl+F** to search board text. On mobile, open the board menu and choose **Find on board**. Select a result to center it on the canvas.
3. Use the checklist icon beside a sticky note to turn it into an action. Or open **Actions → New action**. Add an owner and an optional due date.
4. Check tasks off together. Use **Open only** to see outstanding work or **Copy recap** for the full Markdown checklist. Viewers can search and copy the recap.

Actions are ordinary sticky notes that start with ☐ or ☑. Their last lines can hold an owner and a due date. Removing the checkbox turns the item back into a plain note. Owner names are labels and do not send notifications. The recap includes all action items, even when a filter is active.

## Architecture Overview

```mermaid
graph TD
    Client[Next.js 16 Client Canvas & Toolbar] <-->|Websocket Socket.io| Server[Express & Socket.io Server]
    Client -->|REST API /board, /ai, /uploads| Server
    Server -->|Persist Elements & Versioning| Mongo[(MongoDB)]
    Server -->|Static Uploads /uploads| FS[(Disk Storage)]
    Server -->|AI Image Gen| AI[Pollinations and Hugging Face]
```

---

## Features

- **Workspace home**: Create a blank board, choose a starter template, open an invite, or reopen a recent board from this browser.
- **My boards**: Every board you made or opened, with a live picture of its content, search, sorting, rename, copy and delete. Works without an account.
- **Board management**: Owners can rename or delete boards. A renamed board updates for collaborators live.
- **JSON snapshots**: Export a board and restore the snapshot from the home page or the board menu. Import creates a separate board. Image links in a snapshot depend on their original storage.

- **Infinite Canvas**: Scroll or hold Space and drag to move, Ctrl/Cmd + scroll or pinch to zoom, and two-finger touch gestures. Only elements in view are drawn, so large boards stay smooth.
- **Complete Tool Suite**: Pencil, rectangle, diamond, ellipse, line, arrow, multi-line text, sticky notes, images, laser pointer and eraser, with solid, dashed or hand-drawn outlines.
- **Alignment guides**: Shapes snap to the edges, middles and equal gaps of their neighbors while you move, resize or draw them. Hold Ctrl/Cmd to place something freely.
- **Clipboard**: Cut, copy and paste elements within a board, between boards and between tabs. Paste an image or plain text from any other app.
- **Exports**: PNG at double resolution and SVG, both matching the canvas in the current theme.
- **Real-Time Collaboration**: Live cursors with server-assigned identities, presence avatars, and **Follow User** mode.
- **Collaborative Undo & Redo**: Broadcasted state transitions keeping all tabs and users in sync.
- **Optimistic Concurrency & Versioning**: Version-controlled saves preventing last-write-wins data loss with 409 conflict detection.
- **Element-Level Operations**: Op-based sync (`POST /board/:id/ops`) avoiding costly whole-document rewrites.
- **Data Integrity**: Strict Mongoose validation, schema support for text, images, custom fills, and font sizes.
- **Smart Image Storage**: Automatic extraction of base64 payloads to static URLs (`/uploads/`), saving database size and bandwidth.
- **AI Sketch Enhancement**: Asynchronous job queue, rate limiting, and prompt enrichment.
- **Theme Awareness**: Dynamic light/dark theme system with synchronized canvas background and PNG export.

---

## Keyboard Shortcuts

Press **?** on a board for the full list. The most useful ones:

| Keys | Action |
|---|---|
| `V` `H` `P` `R` `D` `O` `L` `A` `T` `N` `I` `E` `K` | Select, hand, pencil, rectangle, diamond, ellipse, line, arrow, text, note, image, eraser, laser |
| `Cmd/Ctrl` + `C` / `X` / `V` / `D` | Copy, cut, paste, duplicate |
| Arrow keys, with `Shift` for 10 | Move the selection |
| `Space` + drag, or scroll | Move the board |
| `Cmd/Ctrl` + scroll, `+`, `-` | Zoom |
| `0`, `Shift` + `1` | Reset the view, fit the board to the screen |
| `Cmd/Ctrl` + `Shift` + `E` | Export PNG |
| `X` | Clear the board, with an undo prompt |

---

## Project Structure

```text
.
├── client/              # Next.js 16 frontend (Canvas, Toolbar, Hooks, Store)
├── server/              # Express + Socket.io backend (Controllers, Sockets, Models)
├── shared/              # Shared TypeScript types package (@shared)
├── scripts/             # Cross-platform development orchestration
├── .github/workflows/   # Automated CI pipeline
├── docker-compose.yml   # Multi-container orchestration (Mongo, Server, Client)
├── IMPROVEMENTS.md      # Action plan and engineering tracking
└── README.md
```

---

## Collaboration Socket Events

The web client batches pointer previews by animation frame and sends only local element changes to autosave. MongoDB stores edits and deletion markers. Keep collaboration on one Socket.IO server instance so all participants share the same live room state.

| Event | Direction | Payload | Description |
|---|---|---|---|
| `identity` | Server → Client | `{ userId, name, color }` | Server assigns distinct identity & color palette |
| `join-board` | Client → Server | `{ boardId }` | User joins board room |
| `leave-board` | Client → Server | `{ boardId }` | User leaves board room |
| `request-state` | Client → Server | `{ boardId }` | Request fresh board state on reconnect |
| `board:state` | Server → Client | `{ elements, version }` | Authoritative board snapshot |
| `presence:join` | Server → Client | `{ boardId, user }` | Notifies room of collaborator arrival |
| `presence:leave`| Server → Client | `{ boardId, userId }` | Notifies room of collaborator departure |
| `presence:state`| Server → Client | `{ boardId, users }` | Current room presence list |
| `cursor-position`| Bidirectional | `{ boardId, cursor }` | Latest cursor position, batched by animation frame |
| `cursor-leave` | Server → Client | `{ boardId, userId }` | Removes remote cursor immediately |
| `draw` | Bidirectional | `{ boardId, element }` | Real-time stroke / element broadcast |
| `update-element`| Bidirectional | `{ boardId, element }` | Element transformation / resize |
| `replace-elements`| Bidirectional | `{ boardId, elements, deletedIds }` | Preview a batch of element changes or deletions |
| `board:committed` | Server → Client | `{ boardId, elements, deletedIds, version }` | Confirm the element changes stored by MongoDB |
| `clear-board` | Bidirectional | `{ boardId }` | Clear board notification |

---

## REST API Reference

| Endpoint | Method | Description |
|---|---|---|
| `POST /board` | POST | Creates a board, optionally with a title and initial elements |
| `GET /board/:id` | GET | Fetches an existing board when the caller has access |
| `PATCH /board/:id` | PATCH | Updates the board title using an owner token |
| `PUT /board/:id` | PUT | Updates board with version checking (returns 409 on conflict) |
| `POST /board/:id/ops` | POST | Applies element-level operations (`add`, `update`, `delete`) |
| `POST /board/upload` | POST | Persists image and returns static `/uploads/...` URL |
| `POST /board/clean` | POST | Heuristic shape recognition (turns rough sketches into geometry) |
| `POST /ai/enhance` | POST | Queues AI sketch enhancement and returns a `jobId` |
| `GET /ai/job/:id` | GET | Polls status & progress for queued AI generation |
| `GET /health` | GET | Liveness probe |
| `GET /health/ready` | GET | Readiness probe (verifies MongoDB ping) |

---

## Quickstart & Local Development

### 1. Requirements

- Node.js 22+
- npm 9+
- MongoDB running locally or via Docker

### 2. Environment Setup

Create `server/.env`:
```env
PORT=4001
MONGO_URI=mongodb://127.0.0.1:27017/whiteboard
CLIENT_ORIGIN=http://localhost:3000,http://localhost:3001
HF_TOKEN=your_token_optional
```

#### AI Generation (Optional)

| Variable | Description |
|---|---|
| `POLLINATIONS_API_KEY` | Server-side Pollinations secret key for sketch-guided and text image generation. Set it in the Compose root `.env` when using Docker. |
| `HF_TOKEN` | Server-side Hugging Face token with Inference Providers access. When Pollinations is unavailable, text prompts use FLUX.1-schnell via Hugging Face. Sketches stay on the Pollinations path. Set it in the Compose root `.env` when using Docker. |
| `SKETCH_WORDING` | Optional. Id of a measured wording from `server/src/config/sketchWordings.ts`. Empty means the measured default. |
| `POLLINATIONS_TEXT_MODEL` | Optional model for text pictures with a key (default `flux`). |

The wordings are measured by `server/scripts/sketch-probe4.mjs` (evidence in `docs/ai-evidence/v4/`), and `npm run smoke:image` checks the real route (evidence in `docs/ai-evidence/app/`).

#### Vercel Blob Storage (Preferred; Optional)

> **Note**: Leaving `BLOB_READ_WRITE_TOKEN` unset falls back to S3/local.

| Variable | Description |
|---|---|
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob read/write token for object storage |

#### S3-Compatible Object Storage (Optional)

> **Note**: Leaving `S3_*` variables unset falls back to writing images to local disk in `uploads/` (these will be lost on deploy / ephemeral filesystems like Render).

| Variable | Description |
|---|---|
| `S3_ENDPOINT` | S3-compatible service endpoint URL (optional; for R2, B2, MinIO) |
| `S3_REGION` | S3 region (optional; defaults to `auto` or `us-east-1`) |
| `S3_BUCKET` | S3 bucket name for persisting uploaded images |
| `S3_ACCESS_KEY_ID` | S3 access key ID for authentication |
| `S3_SECRET_ACCESS_KEY` | S3 secret access key for authentication |
| `S3_PUBLIC_BASE_URL` | Public CDN or custom domain URL serving uploaded assets |

Create `client/.env.local`:
```env
NEXT_PUBLIC_API_URL=http://localhost:4001
NEXT_PUBLIC_SOCKET_URL=http://localhost:4001
```

### 3. Run with Docker Compose

Set `BOARD_SECRET` once in the project root's `.env` file. Keep the same value across restarts so board and share links keep working. If the file does not yet contain `BOARD_SECRET`, generate and append one with:

```bash
(umask 077; printf 'BOARD_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env)
docker compose up --build --detach --wait
```

Open the app at `http://localhost:3000`. Compose stores boards and local image uploads in named volumes. For a custom public API or Socket.IO URL, set `NEXT_PUBLIC_API_URL` or `NEXT_PUBLIC_SOCKET_URL` in the root `.env` and rebuild the frontend.

### 4. Run Directly with Node / npm

```bash
# Install dependencies
npm install

# Run cross-platform concurrent dev server
npm run dev

# Run lint and typechecks
npm run lint
npm run typecheck

# Run test suites
npm test
npm run test:collab

# Build production bundle
npm run build
```


With the local client and MongoDB-backed API running, use `node tests/workspace.e2e.mjs` to verify creation, sharing, renaming, downloads, and JSON restore.

With the development client and an isolated MongoDB-backed API running, use `node tests/multi-editor.e2e.mjs` to exercise concurrent browser editing, persistence, reconnect, and share roles. Set `BASE_URL` and `API_URL` if using different ports.

With the local client and API running, `node tests/canvas-input.e2e.mjs` checks shortcuts, the clipboard, images, strokes, zoom and exports in a real browser.

### Going to production

If the API runs behind a reverse proxy or on a platform such as Render, Fly or Railway, set `TRUST_PROXY` to the number of proxies in front of it, usually `1`. Without it, all visitors share one address and therefore one rate limit. Keep it at `0` when there is no proxy.

On `SIGTERM` the API finishes the saves it has accepted before it exits. A board is one MongoDB document of at most 16 MB. When a board is full, the API answers `413` with the code `BOARD_TOO_LARGE`, and deleting content makes room again.

For a production server, set `NODE_ENV=production`, a stable random `BOARD_SECRET`, `MONGO_URI`, and the deployed web origins in `CLIENT_ORIGIN` (comma-separated, with the public invite-link origin first). Check `/health/ready` for MongoDB readiness. All running API servers require MongoDB. During startup the client waits for readiness before creating a board. During outages the API returns a storage error so clients can retry unsaved edits. Only isolated unit tests use in-memory boards.

### AI meeting summaries

Open Actions → AI summary. Add a transcript if you have one, then generate and review the editable draft. The [browser Summarizer API](https://developer.chrome.com/docs/ai/summarizer-api) runs locally when supported. A model download may be necessary. Generation uses the first 12,000 characters of combined notes and board text. If unavailable, the labeled outline shows the first eight unique lines. Both paths append the complete checklist directly from the board.

### Comments

Press **C** and click the board to pin a comment there. A comment on a note or shape moves with it. Owners and editors can reply, mark a comment as solved, reopen it and delete messages. Viewers can read. Comments are stored in their own MongoDB collection, so they do not count towards the size of a board, and they are deleted with it. They are not part of exports, copies or team snapshots.

### Invite links

Invite links work for 7 days. In the Share window the owner can choose **Reset links**: every link made before stops working, and everyone who joined through one is disconnected. The owner keeps access, and team members can open the board again from Teams. Each invite token carries the board's `linkResets` count, and the API refuses tokens with an older one.

### Link previews

Chat apps show a picture for a shared link: `client/app/opengraph-image.png` for the site, and `client/app/board/opengraph-image.png` for every board. An invite link is a key, so its preview never names the board. After changing the design, run `node scripts/link-previews.mjs`.

### Optional accounts

Nobody has to sign in. Guests can create, share and join boards, and their browser keeps the keys. Signing in with Google adds one thing: the person's boards open on every device. Without the two settings below, the sign-in button is hidden and the app is guest-only.

1. In the [Google Cloud console](https://console.cloud.google.com/auth/clients), create a client of type **Web application**. Under **Authorized JavaScript origins** add the public web address, such as `https://example.com`, without a path. For local work also add `http://localhost` and `http://localhost:3000`. No redirect address and no client secret are needed.
2. Under **Branding**, fill in the home page and the privacy page (`/privacy`). Read that page first and change it to fit your deployment. Under **Audience**, publish the app, or only the listed test users can sign in.
3. Set the client ID as `GOOGLE_CLIENT_ID` on the API and as `NEXT_PUBLIC_GOOGLE_CLIENT_ID` on the web client, then rebuild the web client. Docker Compose uses the first for both.

The API checks Google's signed token and stores the person's Google id, name and email address. Sessions last 60 days and are stored as hashes. Boards created while signed in belong to the account. Older boards are added when the person chooses **Save boards from this browser**, because a browser may be shared. Signing out removes the account's boards from that browser. Team boards stay with their workspace.

`tests/accounts.e2e.mjs` covers this with a local key. It needs `GOOGLE_CLIENT_ID` and `GOOGLE_CERTS_URL`, and the API only reads the second one when `NODE_ENV=test`.

### Live workshops

In the board menu, choose Workshop. Owners can run a 1–120 minute countdown and a single-choice poll. Owners and editors can change their votes, viewers can watch, and everyone sees totals. A tab keeps its ballot across reloads. This is informal voting, with no identity verification. The server keeps live sessions in memory until restart or two minutes after the last participant leaves. Use a single API instance for shared live state.

### Teams and history

Open Teams from home and create a workspace. **Back up the private owner link.** Anyone with it can administer that workspace. Browser storage remembers links locally. Send the separate 7-day editor link to teammates. Revoking workspace invites blocks further workspace access with those links. Already issued editor board tokens last up to eight hours, and independent board invitations are unaffected. To end those too, reset the links of the board itself.

Owners can create boards or add boards they own. Save version captures the latest server-saved content. Restore copy creates a separate board, keeping the original intact. Versions include image references and depend on the original image storage. Board deletion does not erase saved workspace versions.

### Workspace integrations

In Teams, owners can preview a board’s saved actions, edit an issue draft or Slack recap, then send it explicitly. Copy draft works without a provider. No automatic forwarding or two-way sync runs. Check the destination before retrying an unconfirmed delivery.

Set the API server's `WORKSPACE_INTEGRATIONS` secret to JSON keyed by the workspace UUID from the Teams URL. Omit unused connectors. Never put credentials in the browser build, source control or board text.

```json
{
  "workspace-uuid": {
    "github": { "repo": "org/project", "token": "repository-scoped-token" },
    "jira": { "site": "example.atlassian.net", "email": "bot@example.org", "token": "api-token", "project": "APP", "issueType": "10001" },
    "slack": { "channel": "C123456", "token": "bot-token" }
  }
}
```

Use [GitHub Issues write permission](https://docs.github.com/en/rest/issues/issues#create-an-issue), a [Jira Cloud service account and API token](https://developer.atlassian.com/cloud/jira/platform/basic-auth-for-rest-apis/) with [project issue creation permissions](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/), and a [Slack bot](https://docs.slack.dev/reference/methods/chat.postMessage/) with chat:write in the destination channel. Only use this configuration on workspaces whose owners you trust to post under these credentials.

### Flat-rate Pro subscriptions

Workspace owners can review a recurring [Stripe Checkout](https://docs.stripe.com/api/checkout/sessions/create) price and open the Stripe customer portal. Guests never add seats. Boards, history and invitations stay free. Pro unlocks the owner's consolidated Markdown action report and bulk JSON export of current boards. Exports contain board text and image references, so handle them as private team data.

1. In Stripe test mode create a flat recurring price and enable the customer portal. Set the API server's `STRIPE_SECRET_KEY` and `STRIPE_PRICE_ID`. Put the public web URL first in `CLIENT_ORIGIN`.
2. Register POST `/stripe/webhook` on the public API for `checkout.session.completed`, `invoice.paid` and customer.subscription events including created, updated, deleted, paused and resumed. Set `STRIPE_WEBHOOK_SECRET` to the endpoint signing secret. Follow [Stripe's webhook setup](https://docs.stripe.com/events/manage-webhook-endpoints) and [subscription events](https://docs.stripe.com/billing/subscriptions/webhooks).
3. Confirm a test purchase, renewal, cancellation and portal access in your Stripe test account before switching environments. Use separate test and production databases and secrets. Never share the private workspace owner link. It can open the customer portal. For wider paid deployment, add account-based owner verification and recovery.

The browser redirect never activates Pro. The API verifies signed events, reads current matching subscriptions from Stripe and grants access through the active or trial period. With missing configuration, checkout stays disabled. No live payment is required for the test suite.
