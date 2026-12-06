import assert from "node:assert/strict";
import test from "node:test";
import { createSarah } from "../src/engine.js";
import { CONFIRM_LEAD_MS } from "../src/schedule-rule.js";
import { DEMO_NOW } from "../src/seed.js";

function visit(board, id) {
  const found = board.appointments.find((item) => item.id === id);
  assert.ok(found, id);
  return found;
}

function bodies(sarah, id, templateId) {
  return sarah.snapshot().messages.filter((message) => (
    message.appointmentId === id && message.templateId === templateId
  ));
}

test("the seeded board shows each branch of the rule", () => {
  const sarah = createSarah();
  const board = sarah.snapshot();
  assert.equal(board.nowLabel, "Tue 8 Dec 2026, 9:00 am ACDT");

  const margaret = visit(board, "SA-10421");
  assert.equal(margaret.confirmation.decision, "queued");
  assert.equal(margaret.confirmation.reason, "standard_48h");
  assert.equal(margaret.confirmation.sendAtLabel, "Wed 9 Dec 2026, 9:00 am ACDT");
  assert.equal(bodies(sarah, "SA-10421", "appointment_booked").filter((item) => item.status === "recorded").length, 1);
  assert.equal(bodies(sarah, "SA-10421", "confirmation_48h")[0].status, "queued");

  const david = visit(board, "SA-10422");
  assert.equal(david.confirmation.reason, "short_lead");
  assert.equal(david.confirmation.decision, "sent");
  assert.equal(david.awaitingReply, "confirmation");
  assert.equal(bodies(sarah, "SA-10422", "appointment_booked").length, 0);

  assert.equal(visit(board, "SA-10438").confirmation.reason, "too_soon");
  assert.equal(bodies(sarah, "SA-10438", "confirmation_short_lead").length, 0);
  assert.equal(visit(board, "SA-10444").confirmation.reason, "opted_out");
  assert.equal(board.messages.some((message) => message.clientName === "Chris Walsh"), false);

  assert.equal(sarah.sender.recorded().some((message) => message.status === "queued"), false);
  assert.equal(board.recordedCount, 6);
  assert.equal(board.nextSend.clientName, "Margaret Chen");
  assert.equal(board.nextSend.templateId, "confirmation_48h");
});

test("a queued confirmation is recorded only when the clock reaches 48 hours before the start", () => {
  const sarah = createSarah();
  const tooEarly = sarah.dispatchDue();
  assert.equal(tooEarly.sentIds.length, 0);
  assert.match(tooEarly.notice, /Nothing is due yet/);

  const jumped = sarah.jumpToNextSend();
  assert.equal(jumped.ok, true);
  const board = sarah.snapshot();
  assert.equal(board.nowLabel, "Wed 9 Dec 2026, 9:00 am ACDT");
  const confirmation = bodies(sarah, "SA-10421", "confirmation_48h")[0];
  assert.equal(confirmation.status, "recorded");
  assert.match(confirmation.body, /Reply YES to confirm or NO to reschedule/);
  assert.match(visit(board, "SA-10421").confirmation.detail, /^Sent Wed 9 Dec 2026, 9:00 am ACDT/);
  assert.equal(visit(board, "SA-10421").awaitingReply, "confirmation");
  assert.equal(sarah.sender.recorded().some((message) => message.id === confirmation.id), true);
  assert.equal(board.nextSend.clientName, "Priya Nair");
});

test("YES confirms and NO opens a scheduler task", () => {
  const sarah = createSarah();
  sarah.jumpToNextSend();
  const yes = sarah.applyReply("SA-10421", "yes please");
  assert.equal(yes.ok, true);
  assert.equal(visit(sarah.snapshot(), "SA-10421").status, "confirmed");
  assert.match(bodies(sarah, "SA-10421", "confirmed_ack")[0].body, /is confirmed/);
  const again = sarah.applyReply("SA-10421", "YES");
  assert.equal(again.ok, false);
  assert.equal(again.reason, "already_answered");

  sarah.jumpToNextSend();
  const no = sarah.applyReply("SA-10455", "NO");
  assert.equal(visit(sarah.snapshot(), "SA-10455").status, "reschedule_requested");
  assert.equal(sarah.snapshot().tasks.length, 1);
  assert.match(sarah.snapshot().tasks[0].detail, /new times/);
  assert.match(bodies(sarah, "SA-10455", "reschedule")[0].body, /we'll reschedule/);
});

test("an unclear reply asks again, and a later YES still confirms", () => {
  const sarah = createSarah();
  const early = sarah.applyReply("SA-10421", "YES");
  assert.equal(early.reason, "no_open_confirmation");

  const david = sarah.applyReply("SA-10422", "maybe Thursday");
  assert.equal(david.ok, true);
  assert.equal(visit(sarah.snapshot(), "SA-10422").status, "scheduled");
  assert.equal(bodies(sarah, "SA-10422", "reply_unrecognised").length, 1);
  const follow = sarah.applyReply("SA-10422", "YES!");
  assert.equal(visit(sarah.snapshot(), "SA-10422").status, "confirmed");
});

test("cancelling a visit drops the queued confirmation before it can send", () => {
  const sarah = createSarah();
  const cancelled = sarah.cancel("SA-10421");
  assert.match(cancelled.notice, /queued confirmation was dropped/);
  const jumped = sarah.jumpToNextSend();
  assert.equal(jumped.notice.includes("Margaret Chen"), false);
  assert.equal(visit(sarah.snapshot(), "SA-10421").status, "cancelled");
  assert.equal(bodies(sarah, "SA-10421", "confirmation_48h")[0].status, "cancelled");
  assert.equal(
    sarah.sender.recorded().some((message) => message.appointmentId === "SA-10421" && message.templateId === "confirmation_48h"),
    false,
  );
  assert.match(jumped.notice, /Priya Nair/);
  assert.equal(bodies(sarah, "SA-10455", "confirmation_48h")[0].status, "recorded");
  assert.equal(sarah.snapshot().nextSend, null);
});

test("manual texts follow the visit, and opt-out blocks them", () => {
  const sarah = createSarah();
  const blocked = sarah.sendTemplate("SA-10444", "appointment_booked");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, "opted_out");

  sarah.sendTemplate("SA-10390", "missed_appointment");
  assert.equal(visit(sarah.snapshot(), "SA-10390").awaitingReply, "rebook");
  const rebook = sarah.applyReply("SA-10390", "YES");
  assert.match(rebook.notice, /new time/);
  assert.equal(visit(sarah.snapshot(), "SA-10390").status, "reschedule_requested");

  sarah.sendTemplate("SA-10388", "technician_on_the_way");
  assert.equal(visit(sarah.snapshot(), "SA-10388").status, "in_progress");
  sarah.sendTemplate("SA-10388", "job_complete");
  assert.equal(visit(sarah.snapshot(), "SA-10388").status, "completed");
  assert.match(bodies(sarah, "SA-10388", "job_complete")[0].body, /is complete/);
});

test("a visit booked exactly 48 hours out sends the confirmation and not a separate booking text", () => {
  const now = "2026-12-09T09:00:00+10:30";
  const sarah = createSarah({ now, seed: false });
  const start = new Date(new Date(now).getTime() + CONFIRM_LEAD_MS).toISOString();
  sarah.schedule({
    id: "SA-20001",
    clientName: "Nina Rossi",
    mobile: "+61 400 555 010",
    jobType: "lock repair",
    address: "2 Wright St, Adelaide SA 5000",
    windowStart: start,
    windowEnd: new Date(new Date(start).getTime() + 2 * 60 * 60 * 1000).toISOString(),
  });
  const board = sarah.snapshot();
  assert.equal(visit(board, "SA-20001").confirmation.reason, "standard_48h");
  assert.equal(visit(board, "SA-20001").confirmation.decision, "sent");
  assert.equal(board.messages.some((message) => message.templateId === "appointment_booked"), false);
  assert.equal(board.messages.filter((message) => message.templateId === "confirmation_48h" && message.status === "recorded").length, 1);
});

test("reset returns the demo clock and the seeded queue", () => {
  const sarah = createSarah();
  sarah.jumpToNextSend();
  sarah.applyReply("SA-10421", "YES");
  const reset = sarah.reset();
  assert.match(reset.notice, /Demo reset/);
  const board = sarah.snapshot();
  assert.equal(board.now, new Date(DEMO_NOW).toISOString());
  assert.equal(visit(board, "SA-10421").confirmation.decision, "queued");
  assert.equal(board.tasks.length, 0);
  assert.equal(board.recordedCount, 6);
});
