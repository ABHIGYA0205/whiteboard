"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Plus, Users, History, ArrowUpRight } from "lucide-react";
import { getApiUrl } from "@/lib/api";
import { decodeRole, getToken, setToken } from "@/lib/boardAuth";
import { readRecentBoards, type RecentBoard } from "@/lib/recentBoards";
import { ExportPanel, type Preview } from "./ExportPanel";
import styles from "./team.module.css";

type Board = { id: string; title: string; updatedAt: string; version: number };
type Snapshot = { id: string; title: string; board: string; version: number; createdAt: string };
type Team = { pro: boolean; billingReady: boolean; hasCustomer: boolean; id: string; name: string; owner: boolean; boards: Board[]; history: Snapshot[] };
type Access = { id: string; key: string };
type Saved = Access & { name: string; owner: boolean };

function savedTeams(): Saved[] {
  try {
    const data = JSON.parse(localStorage.getItem("canvasflow:teams") || "[]");
    return Array.isArray(data) ? data : [];
  } catch { return []; }
}

async function request(path: string, access?: Access, body?: unknown) {
  const response = await fetch(getApiUrl() + "/workspaces" + (access ? "/" + access.id : "") + path, {
    method: body === undefined ? "GET" : "POST", cache: "no-store",
    headers: { "Content-Type": "application/json", ...(access && { Authorization: "Bearer " + access.key }) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(75000)
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || "Workspace unavailable. Please try again.");
  return result;
}

export default function Teams() {
  const [preview, setPreview] = useState<Preview>();
  const [team, setTeam] = useState<Team>();
  const [access, setAccess] = useState<Access>();
  const [saved, setSaved] = useState<Saved[]>([]);
  const [recent, setRecent] = useState<RecentBoard[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [link, setLink] = useState("");

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    setLink("");
    try { await operation(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Request failed."); }
    finally { setBusy(false); }
  }

  async function load(current: Access) {
    const result: Team = await request("", current);
    setTeam(result);
    setAccess(current);
    const previous = savedTeams();
    const entry = { ...current, name: result.name, owner: result.owner };
    const others = previous.filter(item => item.id !== current.id);
    const owner = previous.find(item => item.id === current.id && item.owner);
    const updated = [owner && !result.owner ? owner : entry, ...others];
    setSaved(updated);
    localStorage.setItem("canvasflow:teams", JSON.stringify(updated));
    sessionStorage.setItem("team:" + current.id, current.key);
    history.replaceState(history.state, "", "/teams?id=" + current.id);
  }

  useEffect(() => {
    const url = new URL(location.href);
    const id = url.searchParams.get("id");
    const teams = savedTeams();
    setSaved(teams);
    setRecent(readRecentBoards().filter(item => decodeRole(getToken(item.id)) === "owner"));
    if (!id || !/^[a-f0-9-]{36}$/.test(id)) { setBusy(false); return; }
    const key = url.hash.slice(1) || sessionStorage.getItem("team:" + id) || teams.find(s => s.id === id)?.key;
    if (!key) { setBusy(false); setError("Open your private owner link or team invite."); return; }
    setAccess({ id, key });
    void run(async () => {
      await load({ id, key });
      if (url.searchParams.get("checkout") === "complete") {
        setNotice("Back from Stripe. Refresh in a moment if your plan is still updating.");
      }
    });
  }, []);

  const post = (path: string, body: unknown = {}) => request(path, access, body);
  const refresh = () => load(access!);
  const billing = (action: "checkout" | "portal") => run(async () => {
    const { url } = await post("/billing/" + action);
    location.assign(url);
  });
  const download = (format: "json" | "markdown") => run(async () => {
    const result = await request("/report/" + format, access);
    const json = format === "json";
    const file = new Blob([json ? JSON.stringify(result, null, 2) : result.markdown],
      { type: json ? "application/json" : "text/markdown" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(file);
    anchor.download = "canvasflow-" + team!.id + (json ? ".json" : ".md");
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
  });
  const copyLink = async (key: string, label: string) => {
    const value = location.origin + "/teams?id=" + team!.id + "#" + key;
    try { await navigator.clipboard.writeText(value); setNotice(label + " copied."); }
    catch { setLink(value); setNotice("Select and copy your " + label.toLowerCase() + "."); }
  };

  return <main className={styles.root}>
    <header><Link href="/"><ArrowLeft size={17} /> Canvas Flow</Link>
      {team && <a href="/teams">All workspaces</a>}</header>
    <h1><Users /> {team?.name || "Team workspaces"}</h1>
    {busy && <p role="status">Connecting…</p>}
    {error && <p role="alert">{error} {access && <button onClick={() => run(refresh)}>Retry</button>}</p>}
    {notice && <p role="status">{notice}</p>}
    {link && <input readOnly aria-label="Private link" value={link} onFocus={e => e.target.select()} />}
    <fieldset disabled={busy}>
      {!team ? <>
        <p>Create a shared board library and keep earlier versions of your team’s work.</p>
        <form onSubmit={e => {
          e.preventDefault();
          const name = new FormData(e.currentTarget).get("name");
          void run(async () => {
            const created = await request("", undefined, { name });
            setAccess(created);
            await load(created);
          });
        }}>
          <input aria-label="Workspace name" name="name" required maxLength={80} placeholder="Design team" />
          <button className={styles.primary}><Plus size={16} /> Create workspace</button>
        </form>
        {saved.map(entry => <article key={entry.id}>
          <button onClick={() => run(() => load(entry))}>{entry.name} <ArrowUpRight size={16} /></button>
          <small>{entry.owner ? "Owner" : "Editor"}</small>
        </article>)}
      </> : <>
        <p>{team.owner ? "Owner · Save your private owner link somewhere safe. It grants full access, including billing." : "Team editor · You can open and edit shared boards."}</p>
        <div className={styles.actions}>
          <button onClick={() => run(refresh)}>Refresh</button>
          {team.owner && <>
            <button onClick={() => run(() => copyLink(access!.key, "Private owner link"))}>Copy owner link</button>
            <button className={styles.primary} onClick={() => run(async () => copyLink((await post("/invite")).key, "7-day editor link"))}>Invite editors</button>
            <button onClick={() => {
              if (confirm("Revoke all workspace invitations? Previously opened boards remain accessible until their individual tokens expire.")) {
                void run(async () => { await post("/revoke"); setNotice("Workspace invitations revoked."); });
              }
            }}>Revoke invites</button>
          </>}
        </div>
        <article aria-label="Workspace plan">
          <div><strong>{team.pro ? "Pro" : "Free"} workspace</strong>
            <small>Guests join free. Pro includes a cross-board action report and bulk JSON export.</small>
            {team.owner && !team.billingReady && <small>Stripe billing is not configured on this server.</small>}
          </div>
          {team.owner && team.pro && <>
            <button onClick={() => download("markdown")}>Action report</button>
            <button onClick={() => download("json")}>Export all boards</button>
          </>}
          {team.owner && team.billingReady && <>
            {!team.pro && <button className={styles.primary} onClick={() => billing("checkout")}>Review Pro on Stripe</button>}
            {team.hasCustomer && <button onClick={() => billing("portal")}>Manage billing</button>}
          </>}
        </article>
        <h2>Shared boards</h2>
        {team.owner && <>
          <form onSubmit={e => {
            e.preventDefault();
            const form = e.currentTarget;
            const title = new FormData(form).get("title");
            void run(async () => { await post("/boards", { title }); form.reset(); await refresh(); });
          }}>
            <input aria-label="Board name" name="title" maxLength={100} placeholder="Project kickoff" required />
            <button className={styles.primary}>Create team board</button>
          </form>
          {recent.length > 0 && <form onSubmit={e => {
            e.preventDefault();
            const board = String(new FormData(e.currentTarget).get("board"));
            void run(async () => { await post("/attach", { board, token: getToken(board) }); await refresh(); });
          }}>
            <select required name="board" aria-label="Recent board"><option value="">Choose an owned board</option>
              {recent.filter(item => !team.boards.some(b => b.id === item.id)).map(item =>
                <option key={item.id} value={item.id}>{item.title}</option>)}</select>
            <button>Add to workspace</button>
          </form>}
        </>}
        {team.boards.length === 0 && <p>No shared boards yet.</p>}
        {team.boards.map(board => <div key={board.id}><article>
          <div><strong>{board.title}</strong><small>Version {board.version} · {new Date(board.updatedAt).toLocaleString()}</small></div>
          {team.owner && <button onClick={() => run(async () => {
            const items = await request("/exports/" + board.id, access);
            setPreview({ ...items, board: board.id, title: board.title });
          })}>Integrations</button>}
          {team.owner && <button onClick={() => run(async () => {
            await post("/save/" + board.id);
            await refresh();
            setNotice("Latest saved version captured.");
          })}>Save version</button>}
          <button onClick={() => run(async () => {
            const { token } = await post("/open/" + board.id);
            setToken(board.id, token);
            location.assign("/board/" + board.id);
          })}>Open <ArrowUpRight size={15} /></button>
        </article>
        {preview?.board === board.id && <ExportPanel data={preview} close={() => setPreview(undefined)}
          send={async draft => (await post("/exports/" + board.id, draft)).receipt} />}
        </div>)}
        <h2><History size={19} /> Version history</h2>
        {!team.history.length && <p>Saved versions appear here. Restoring creates a new board.</p>}
        {team.history.map(item => <article key={item.id}>
          <div><strong>{item.title}</strong><small>Version {item.version} · {new Date(item.createdAt).toLocaleString()}</small></div>
          {team.owner && <button onClick={() => run(async () => { await post("/restore/" + item.id); await refresh(); })}>Restore copy</button>}
        </article>)}
      </>}
    </fieldset>
  </main>;
}
