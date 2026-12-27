export type Destination = "github" | "jira" | "slack";
type Settings = {
  github?: { repo: string; token: string };
  jira?: { site: string; email: string; token: string; project: string; issueType: string };
  slack?: { channel: string; token: string };
};

export function settings(id: string): Settings {
  const config = JSON.parse(process.env.WORKSPACE_INTEGRATIONS || "{}")[id] ?? {};
  const { github, jira, slack } = config;
  return {
    github: github?.token && /^[\w-]+\/[\w.-]+$/.test(github.repo) ? github : undefined,
    jira: jira?.token && jira.email && /^[\w-]+\.atlassian\.net$/.test(jira.site) &&
      /^[A-Z][A-Z0-9_]*$/.test(jira.project) && /^\d+$/.test(jira.issueType) ? jira : undefined,
    slack: slack?.token && /^[CG][A-Z0-9]+$/.test(slack.channel) ? slack : undefined
  };
}

export function destinations(config: Settings) {
  return {
    github: config.github?.repo,
    jira: config.jira && config.jira.site + " / " + config.jira.project,
    slack: config.slack?.channel
  };
}

export async function deliver(config: Settings, provider: Destination, title: string, text: string, send = fetch) {
  let url: string, authorization: string, body: unknown;
  if (provider === "github" && config.github) {
    url = "https://api.github.com/repos/" + config.github.repo + "/issues";
    authorization = "Bearer " + config.github.token;
    body = { title, body: text };
  } else if (provider === "jira" && config.jira) {
    const { site, email, token, project, issueType } = config.jira;
    url = "https://" + site + "/rest/api/3/issue";
    authorization = "Basic " + Buffer.from(email + ":" + token).toString("base64");
    body = { fields: {
      project: { key: project }, issuetype: { id: issueType }, summary: title,
      description: { type: "doc", version: 1, content: text.split("\n").map(line => ({
        type: "paragraph", content: line ? [{ type: "text", text: line }] : []
      })) }
    } };
  } else if (provider === "slack" && config.slack) {
    url = "https://slack.com/api/chat.postMessage";
    authorization = "Bearer " + config.slack.token;
    body = { channel: config.slack.channel, text, mrkdwn: false, parse: "none", unfurl_links: false,
      unfurl_media: false, blocks: [{ type: "section", text: { type: "plain_text", text } }] };
  } else throw new Error("Not configured");
  const response = await send(url, {
    method: "POST", headers: { Authorization: authorization, "Content-Type": "application/json" },
    redirect: "error", signal: AbortSignal.timeout(15000), body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error("Delivery failed");
  const result = await response.json();
  if (provider === "github" && Number.isInteger(result.number)) return "GitHub issue #" + result.number;
  if (provider === "jira" && typeof result.key === "string") return "Jira issue " + result.key;
  if (provider === "slack" && result.ok === true) return "Slack message delivered";
  throw new Error("Unconfirmed delivery");
}
