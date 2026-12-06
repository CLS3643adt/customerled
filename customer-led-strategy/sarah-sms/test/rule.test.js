import assert from "node:assert/strict";
import test from "node:test";
import { formatDuration, formatStamp, formatWindow, segmentCount } from "../src/format.js";
import { classifyReply } from "../src/replies.js";
import { CONFIRM_LEAD_MS, MIN_USEFUL_LEAD_MS, planConfirmation } from "../src/schedule-rule.js";
import { PLACEHOLDERS, TEMPLATES, renderTemplate } from "../src/templates.js";

const NOW = "2026-12-08T09:00:00+10:30";

function visit(windowStart, extra = {}) {
  return {
    smsOptIn: true,
    windowStart,
    ...extra,
  };
}

test("formats Adelaide windows and stamps without narrow spaces", () => {
  assert.equal(
    formatWindow("2026-12-11T09:00:00+10:30", "2026-12-11T12:00:00+10:30"),
    "Fri 11 Dec, 9:00 am to 12:00 pm",
  );
  assert.equal(formatStamp("2026-12-09T09:00:00+10:30"), "Wed 9 Dec 2026, 9:00 am ACDT");
  assert.equal(formatDuration(30 * 60 * 60 * 1000), "30 hours");
  assert.equal(formatDuration(75 * 60 * 1000), "1 hour 15 minutes");
  assert.equal(formatDuration(20 * 1000), "less than a minute");
});

test("every template uses the four placeholders and renders to plain text", () => {
  const fields = {
    clientName: "Margaret Chen",
    appointmentWindow: "Fri 11 Dec, 9:00 am to 12:00 pm",
    address: "14 Rose St, Adelaide SA 5000",
    jobType: "Hot water service",
  };
  for (const template of TEMPLATES) {
    for (const key of PLACEHOLDERS) {
      assert.equal(template.body.includes(`{${key}}`), true, template.id);
    }
    const body = renderTemplate(template.id, fields);
    assert.equal(body.includes("{"), false);
    assert.equal(segmentCount(body).encoding, "GSM-7");
    assert.ok(segmentCount(body).segments <= 2, `${template.id} is ${segmentCount(body).length} characters`);
  }
});

test("render refuses a missing placeholder", () => {
  assert.throws(
    () => renderTemplate("confirmation_48h", { clientName: "Margaret Chen" }),
    /appointmentWindow/,
  );
});

test("plans a confirmation 48 hours before the start", () => {
  const start = "2026-12-11T09:00:00+10:30";
  const plan = planConfirmation(visit(start), NOW);
  assert.equal(plan.decision, "queued");
  assert.equal(plan.reason, "standard_48h");
  assert.equal(plan.templateId, "confirmation_48h");
  assert.equal(new Date(plan.sendAt).getTime(), new Date(start).getTime() - CONFIRM_LEAD_MS);
  assert.match(plan.detail, /48 hours before the start/);
});

test("sends the 48-hour confirmation immediately when the lead is exactly 48 hours", () => {
  const now = new Date(NOW);
  const start = new Date(now.getTime() + CONFIRM_LEAD_MS).toISOString();
  const plan = planConfirmation(visit(start), now);
  assert.equal(plan.decision, "send_now");
  assert.equal(plan.reason, "standard_48h");
  assert.equal(plan.templateId, "confirmation_48h");
  assert.match(plan.detail, /exactly 48 hours/);
});

test("sends a shorter-lead confirmation inside the 48-hour window", () => {
  const plan = planConfirmation(visit("2026-12-09T15:00:00+10:30"), NOW);
  assert.equal(plan.decision, "send_now");
  assert.equal(plan.reason, "short_lead");
  assert.equal(plan.templateId, "confirmation_short_lead");
  assert.match(plan.detail, /shorter-lead confirmation now/);
  assert.equal(plan.detail.includes("30 hours"), true);
});

test("treats a 2-hour lead as short, and one millisecond under as too soon", () => {
  const now = new Date(NOW);
  const exact = planConfirmation(visit(new Date(now.getTime() + MIN_USEFUL_LEAD_MS).toISOString()), now);
  const early = planConfirmation(visit(new Date(now.getTime() + MIN_USEFUL_LEAD_MS - 1).toISOString()), now);
  assert.equal(exact.reason, "short_lead");
  assert.equal(early.decision, "skipped");
  assert.equal(early.reason, "too_soon");
  assert.match(early.detail, /under the 2-hour minimum/);
});

test("skips visits that have already started", () => {
  const plan = planConfirmation(visit("2026-12-08T08:00:00+10:30"), NOW);
  assert.equal(plan.reason, "already_started");
  assert.equal(plan.templateId, null);
});

test("skips clients who have not opted in, even weeks ahead", () => {
  const plan = planConfirmation(visit("2026-12-20T09:00:00+10:30", { smsOptIn: false }), NOW);
  assert.equal(plan.decision, "skipped");
  assert.equal(plan.reason, "opted_out");
  assert.match(plan.detail, /not opted in/);
});

test("classifies confirm and reschedule replies", () => {
  assert.equal(classifyReply("YES").intent, "confirm");
  assert.equal(classifyReply("yes please").intent, "confirm");
  assert.equal(classifyReply("Y").intent, "confirm");
  assert.equal(classifyReply("ok").intent, "confirm");
  assert.equal(classifyReply("NO").intent, "reschedule");
  assert.equal(classifyReply("no thanks").intent, "reschedule");
  assert.equal(classifyReply("Can we reschedule to Thursday?").intent, "reschedule");
  assert.equal(classifyReply("yes but I need to reschedule").intent, "reschedule");
  assert.equal(classifyReply("maybe Thursday").intent, "unrecognised");
  assert.equal(classifyReply("  ").intent, "unrecognised");
  assert.equal(classifyReply("yesterday").intent, "unrecognised");
});
