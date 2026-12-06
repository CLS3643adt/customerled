import { formatDuration, formatStamp } from "./format.js";

export const CONFIRM_LEAD_MS = 48 * 60 * 60 * 1000;
export const MIN_USEFUL_LEAD_MS = 2 * 60 * 60 * 1000;
export const CONFIRM_LEAD_HOURS = 48;
export const MIN_USEFUL_LEAD_HOURS = 2;

export const RULE_SUMMARY = "When a visit is scheduled, Sarah queues a confirmation for 48 hours before the start. If the visit is sooner than 48 hours but at least 2 hours away, she sends a shorter-lead confirmation immediately. If it starts in under 2 hours, has already started, or the client has not opted in to SMS, she skips it and records the reason.";

function skipped(reason, detail) {
  return {
    decision: "skipped",
    reason,
    detail,
    templateId: null,
    sendAt: null,
  };
}

export function planConfirmation(appointment, now) {
  const nowDate = now instanceof Date ? now : new Date(now);
  if (appointment.smsOptIn === false) {
    return skipped(
      "opted_out",
      "This client has not opted in to SMS, so Sarah does not queue or send a confirmation.",
    );
  }

  const startMs = new Date(appointment.windowStart).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(nowDate.getTime())) {
    return skipped("invalid_start", "The appointment start time is not a valid date.");
  }

  const leadMs = startMs - nowDate.getTime();
  if (leadMs <= 0) {
    return skipped(
      "already_started",
      "The start time has already passed, so Sarah skips the confirmation.",
    );
  }

  if (leadMs < MIN_USEFUL_LEAD_MS) {
    return skipped(
      "too_soon",
      `This visit starts in ${formatDuration(leadMs)}, under the 2-hour minimum. A YES/NO reply would not land in time, so Sarah skips the confirmation.`,
    );
  }

  if (leadMs < CONFIRM_LEAD_MS) {
    return {
      decision: "send_now",
      reason: "short_lead",
      detail: `This visit starts in ${formatDuration(leadMs)}, inside the 48-hour window, so Sarah sends a shorter-lead confirmation now.`,
      templateId: "confirmation_short_lead",
      sendAt: nowDate.toISOString(),
    };
  }

  const sendAt = new Date(startMs - CONFIRM_LEAD_MS);
  const exactly = leadMs === CONFIRM_LEAD_MS;
  return {
    decision: exactly ? "send_now" : "queued",
    reason: "standard_48h",
    detail: exactly
      ? "The visit starts in exactly 48 hours, so Sarah sends the confirmation now."
      : `Queued for ${formatStamp(sendAt)}, which is 48 hours before the start.`,
    templateId: "confirmation_48h",
    sendAt: sendAt.toISOString(),
  };
}
