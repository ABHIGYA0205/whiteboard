import { test } from "node:test";
import assert from "node:assert/strict";
import { deliver, destinations, settings } from "./connectors";

test("workspace credentials are scoped, excluded from previews and sent only to the selected provider", async () => {
  const previous = process.env.WORKSPACE_INTEGRATIONS;
  process.env.WORKSPACE_INTEGRATIONS = JSON.stringify({ pilot: {
    github: { repo: "acme/app", token: "github-secret" },
    jira: { site: "pilot.atlassian.net", email: "example@example.org", token: "jira-secret", project: "PILOT", issueType: "101" },
    slack: { channel: "C1234", token: "slack-secret" }
  }, bad: { jira: { site: "attacker.example", token: "x", email: "x", project: "P", issueType: "1" } } });
  try {
    const config = settings("pilot");
    assert.ok(!JSON.stringify(destinations(config)).includes("secret"));
    assert.equal(settings("bad").jira, undefined);
    await assert.rejects(deliver(settings("other"), "slack", "", "test"));
    const mock: typeof fetch = async (url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(init?.redirect, "error");
      switch (String(url)) {
        case "https://api.github.com/repos/acme/app/issues":
          assert.equal(body.title, "Task");
          assert.equal(body.body, "Action");
          return Response.json({ number: 6 });
        case "https://pilot.atlassian.net/rest/api/3/issue":
          assert.equal(body.fields.description.content[0].content[0].text, "Action");
          return Response.json({ key: "PILOT-1" });
        case "https://slack.com/api/chat.postMessage":
          assert.equal(body.channel, "C1234");
          assert.equal(body.blocks[0].text.type, "plain_text");
          return Response.json({ ok: true });
        default: throw new Error("Unexpected URL");
      }
    };
    assert.equal(await deliver(config, "github", "Task", "Action", mock), "GitHub issue #6");
    assert.equal(await deliver(config, "jira", "Task", "Action", mock), "Jira issue PILOT-1");
    assert.equal(await deliver(config, "slack", "", "Action", mock), "Slack message delivered");
    await assert.rejects(deliver(config, "slack", "", "test", async () => Response.json({ ok: false })));
    await assert.rejects(deliver(config, "github", "Task", "test", async () => new Response("", { status: 401 })));
  } finally {
    if (previous === undefined) delete process.env.WORKSPACE_INTEGRATIONS;
    else process.env.WORKSPACE_INTEGRATIONS = previous;
  }
});
