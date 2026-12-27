import { useState } from "react";
import { actionText, type Action } from "@/lib/actions";
import styles from "./team.module.css";

const labels = { github: "GitHub", jira: "Jira", slack: "Slack" };
type Provider = keyof typeof labels;
export type Preview = {
  board: string; title: string; actions: Action[]; recap: string;
  destinations: Partial<Record<Provider, string>>;
};

export function ExportPanel({ data, send, close }: {
  data: Preview; send: (draft: object) => Promise<string>; close: () => void;
}) {
  const [provider, setProvider] = useState<Provider>("github");
  const [index, setIndex] = useState(0);
  const [title, setTitle] = useState(data.actions[0]?.title.slice(0, 200) || data.title);
  const [text, setText] = useState(data.actions.length ? actionText(data.actions[0]) : data.recap);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const destination = data.destinations[provider];

  function select(next: Provider, selected: number) {
    setProvider(next);
    setIndex(selected);
    setTitle(data.actions[selected]?.title.slice(0, 200) || data.title);
    setText(next === "slack" || !data.actions.length ? data.recap : actionText(data.actions[selected]));
    setSent(false);
    setMessage("");
  }

  return <section className={styles.export} aria-label="Export preview">
    <h2>Integrations · {data.title}</h2>
    <fieldset disabled={busy}>
      <div className={styles.actions}>
        {(["github", "jira", "slack"] as const).map(name => <button key={name}
          aria-pressed={provider === name} className={provider === name ? styles.primary : ""}
          onClick={() => select(name, index)}>{labels[name]}</button>)}
      </div>
      <p>{destination ? "Destination · " + destination : "No destination configured for this workspace. You can still copy the draft."}</p>
      {provider !== "slack" && <>
        {!!data.actions.length && <select aria-label="Action to export" value={index} onChange={e => select(provider, Number(e.target.value))}>
          {data.actions.map((item, i) => <option value={i} key={i}>{item.title}</option>)}
        </select>}
        <input aria-label="Issue title" value={title} maxLength={200} onChange={e => setTitle(e.target.value)} />
      </>}
      <textarea rows={6} maxLength={3000} aria-label="Export text" value={text} onChange={e => setText(e.target.value)} />
      <small>Review before sharing externally · {text.length}/3000</small>
      <div className={styles.actions}>
        <button onClick={close}>Close preview</button>
        <button onClick={async () => {
          try { await navigator.clipboard.writeText(text); setMessage("Copied."); }
          catch { setMessage("Select the text to copy it manually."); }
        }}>Copy draft</button>
        <button className={styles.primary} disabled={sent || !destination || !text.trim() || text.length > 3000 || (provider !== "slack" && !title.trim())}
          onClick={async () => {
            setBusy(true);
            try {
              setMessage(await send({ provider, destination, title, text }));
              setSent(true);
            } catch (e) { setMessage(e instanceof Error ? e.message : "Check the destination before retrying."); }
            finally { setBusy(false); }
          }}>{busy ? "Sending…" : provider === "slack" ? "Send to Slack" : "Create " + labels[provider] + " issue"}</button>
      </div>
      {message && <p role="status">{message}</p>}
    </fieldset>
  </section>;
}
