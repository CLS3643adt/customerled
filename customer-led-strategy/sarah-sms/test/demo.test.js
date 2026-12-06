import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { RULE_SUMMARY } from "../src/schedule-rule.js";
import { TEMPLATES } from "../src/templates.js";
import { startServer } from "../server.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the board posts the clock jump and the reset", () => {
  const app = readFileSync(join(root, "public/app.js"), "utf8");
  assert.match(app, /function post\(path, body\)/);
  assert.match(app, /post\("\/api\/jump"\)/);
  assert.match(app, /post\("\/api\/reset"\)/);
  assert.equal(app.includes("api("), false);
});

test("the README documents the rule and every template", () => {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  assert.ok(readme.includes(RULE_SUMMARY));
  assert.match(readme, /node server\.js/);
  assert.match(readme, /node cli\.js/);
  assert.match(readme, /ServiceAppointment/);
  for (const template of TEMPLATES) {
    assert.ok(readme.includes(template.body), template.id);
  }
});

test("the scripted CLI plays the 48-hour send and both replies", () => {
  const result = spawnSync(process.execPath, ["cli.js"], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /48 hours before the start/);
  assert.match(result.stdout, /shorter-lead|Shorter lead/);
  assert.match(result.stdout, /under the 2-hour minimum/);
  assert.match(result.stdout, /not opted in/);
  assert.match(result.stdout, /Margaret Chen confirmed/);
  assert.match(result.stdout, /asked to reschedule/);
  assert.match(result.stdout, /Nothing was sent to a phone network/);
});

test("the local server seeds the board, sends the queued confirmation, and accepts YES", async () => {
  const running = await startServer();
  try {
    const page = await fetch(`${running.url}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Sarah/);

    const css = await fetch(`${running.url}/styles.css`);
    assert.equal(css.status, 200);
    const script = await fetch(`${running.url}/app.js`);
    assert.equal(script.status, 200);

    const opened = await fetch(`${running.url}/api/state`).then((response) => response.json());
    const margaret = opened.appointments.find((item) => item.id === "SA-10421");
    assert.equal(margaret.confirmation.decision, "queued");
    assert.equal(opened.appointments.find((item) => item.id === "SA-10422").confirmation.reason, "short_lead");
    assert.equal(opened.appointments.find((item) => item.id === "SA-10438").confirmation.reason, "too_soon");
    assert.equal(opened.appointments.find((item) => item.id === "SA-10444").confirmation.reason, "opted_out");

    const jumped = await fetch(`${running.url}/api/jump`, { method: "POST" }).then((response) => response.json());
    assert.equal(jumped.action.ok, true);
    assert.match(jumped.action.notice, /Margaret Chen/);
    assert.equal(jumped.appointments.find((item) => item.id === "SA-10421").awaitingReply, "confirmation");

    const replied = await fetch(`${running.url}/api/reply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appointmentId: "SA-10421", text: "YES" }),
    }).then((response) => response.json());
    assert.equal(replied.appointments.find((item) => item.id === "SA-10421").status, "confirmed");
    assert.equal(
      replied.messages.some((message) => message.appointmentId === "SA-10421" && message.templateId === "confirmed_ack" && message.status === "recorded"),
      true,
    );

    const blocked = await fetch(`${running.url}/api/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ appointmentId: "SA-10444", templateId: "job_complete" }),
    }).then((response) => response.json());
    assert.equal(blocked.action.ok, false);
    assert.equal(blocked.action.reason, "opted_out");
  } finally {
    await new Promise((resolve, reject) => running.server.close((error) => (error ? reject(error) : resolve())));
  }
});
