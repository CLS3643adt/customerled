import { formatStamp, formatWindow, segmentCount } from "./format.js";
import {
  DECISION_LABELS,
  INTENT_LABELS,
  REASON_LABELS,
  STATUS_LABELS,
} from "./labels.js";
import { classifyReply } from "./replies.js";
import {
  CONFIRM_LEAD_HOURS,
  MIN_USEFUL_LEAD_HOURS,
  RULE_SUMMARY,
  planConfirmation,
} from "./schedule-rule.js";
import { DEMO_NOW, EARLIER_APPOINTMENTS, LIVE_APPOINTMENTS } from "./seed.js";
import { createMockSender } from "./sender.js";
import { TEMPLATES, getTemplate, renderTemplate } from "./templates.js";

const CONFIRMATION_TEMPLATES = new Set(["confirmation_48h", "confirmation_short_lead"]);

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function fieldsFor(appointment) {
  return {
    clientName: appointment.clientName,
    jobType: appointment.jobType,
    address: appointment.address,
    appointmentWindow: formatWindow(appointment.windowStart, appointment.windowEnd),
  };
}

export function createSarah({ now = DEMO_NOW, seed = true, sender } = {}) {
  const mock = sender ?? createMockSender();
  const state = {
    now: new Date(now),
    appointments: [],
    messages: [],
    replies: [],
    tasks: [],
    sms: 1000,
    task: 0,
    reply: 0,
  };

  function nextSmsId() {
    state.sms += 1;
    return `SMS-${state.sms}`;
  }

  function find(appointmentId) {
    const appointment = state.appointments.find((item) => item.id === appointmentId);
    if (!appointment) {
      throw fail("not_found", `No visit ${appointmentId} is on the board.`);
    }
    return appointment;
  }

  function makeMessage(appointment, templateId, trigger, at, status) {
    const stamp = at.toISOString();
    return {
      id: nextSmsId(),
      appointmentId: appointment.id,
      to: appointment.mobile,
      clientName: appointment.clientName,
      templateId,
      body: renderTemplate(templateId, fieldsFor(appointment)),
      status,
      trigger,
      createdAt: stamp,
      sendAt: stamp,
      sentAt: status === "recorded" ? stamp : null,
      cancelReason: null,
    };
  }

  function rememberSent(message) {
    mock.record(structuredClone(message));
  }

  function openReplyIfNeeded(appointment, templateId) {
    if (CONFIRMATION_TEMPLATES.has(templateId) && appointment.status === "scheduled") {
      appointment.awaitingReply = "confirmation";
    }
    if (templateId === "missed_appointment") {
      appointment.status = "missed";
      appointment.awaitingReply = "rebook";
    }
  }

  function recordSent(appointment, templateId, trigger, at, opensReply) {
    const message = makeMessage(appointment, templateId, trigger, at, "recorded");
    state.messages.push(message);
    rememberSent(message);
    if (opensReply) openReplyIfNeeded(appointment, templateId);
    return message;
  }

  function enqueue(appointment, templateId, sendAt, trigger) {
    const message = makeMessage(appointment, templateId, trigger, state.now, "queued");
    message.sendAt = new Date(sendAt).toISOString();
    message.sentAt = null;
    state.messages.push(message);
    return message;
  }

  function deliver(message) {
    message.status = "recorded";
    message.sentAt = state.now.toISOString();
    rememberSent(message);
    const appointment = state.appointments.find((item) => item.id === message.appointmentId);
    if (appointment?.confirmation?.messageId === message.id) {
      appointment.confirmation.decision = "sent";
      appointment.confirmation.sentAt = message.sentAt;
      if (appointment.confirmation.reason === "standard_48h") {
        appointment.confirmation.detail = `Sent ${formatStamp(message.sentAt)}, which is 48 hours before the start.`;
      }
    }
    if (appointment) openReplyIfNeeded(appointment, message.templateId);
    return message;
  }

  function addTask(appointment, detail) {
    state.task += 1;
    const task = {
      id: `TASK-${state.task}`,
      appointmentId: appointment.id,
      clientName: appointment.clientName,
      kind: "reschedule",
      detail,
      createdAt: state.now.toISOString(),
    };
    state.tasks.push(task);
    return task;
  }

  function dropQueued(appointment, reason, detail) {
    let dropped = 0;
    for (const message of state.messages) {
      if (message.appointmentId === appointment.id && message.status === "queued") {
        message.status = "cancelled";
        message.cancelReason = reason;
        dropped += 1;
      }
    }
    if (appointment.confirmation?.decision === "queued") {
      appointment.confirmation.decision = "skipped";
      appointment.confirmation.reason = reason;
      appointment.confirmation.detail = detail;
    }
    return dropped;
  }

  function assertAppointmentInput(input) {
    const required = ["id", "clientName", "mobile", "jobType", "address", "windowStart", "windowEnd"];
    for (const key of required) {
      if (input?.[key] == null || String(input[key]).trim() === "") {
        throw fail("invalid", `Missing ${key}.`);
      }
    }
    const start = new Date(input.windowStart);
    const end = new Date(input.windowEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      throw fail("invalid", "Appointment window times must be valid dates.");
    }
    if (end.getTime() <= start.getTime()) {
      throw fail("invalid", "Appointment end must be after the start.");
    }
  }

  function blankAppointment(input, origin) {
    return {
      id: String(input.id).trim(),
      clientName: String(input.clientName).trim(),
      mobile: String(input.mobile).trim(),
      jobType: String(input.jobType).trim(),
      address: String(input.address).trim(),
      windowStart: input.windowStart,
      windowEnd: input.windowEnd,
      smsOptIn: input.smsOptIn !== false,
      status: "scheduled",
      awaitingReply: null,
      origin,
      note: input.note ? String(input.note) : "",
      confirmation: null,
    };
  }

  function schedule(input) {
    assertAppointmentInput(input);
    if (state.appointments.some((item) => item.id === String(input.id).trim())) {
      throw fail("duplicate", `Appointment ${input.id} is already on the board.`);
    }
    const appointment = blankAppointment(input, "scheduled_now");
    const plan = planConfirmation(appointment, state.now);
    state.appointments.push(appointment);

    if (plan.decision === "skipped") {
      appointment.confirmation = { ...plan, sentAt: null, messageId: null };
      return {
        ok: true,
        notice: `${appointment.clientName}: confirmation skipped. ${plan.detail}`,
      };
    }

    if (plan.decision === "queued") {
      recordSent(appointment, "appointment_booked", "auto", state.now, false);
      const queued = enqueue(appointment, plan.templateId, plan.sendAt, "auto");
      appointment.confirmation = {
        decision: "queued",
        reason: plan.reason,
        detail: plan.detail,
        templateId: plan.templateId,
        sendAt: queued.sendAt,
        sentAt: null,
        messageId: queued.id,
      };
      return {
        ok: true,
        notice: `${appointment.clientName}: booking text recorded. Confirmation queued for ${formatStamp(queued.sendAt)}.`,
      };
    }

    const sent = recordSent(appointment, plan.templateId, "auto", state.now, true);
    appointment.confirmation = {
      decision: "sent",
      reason: plan.reason,
      detail: plan.detail,
      templateId: plan.templateId,
      sendAt: sent.sendAt,
      sentAt: sent.sentAt,
      messageId: sent.id,
    };
    const leadNote = plan.reason === "short_lead"
      ? "Shorter-lead confirmation recorded now."
      : "Confirmation recorded now.";
    return { ok: true, notice: `${appointment.clientName}: ${leadNote}` };
  }

  function loadEarlier(input) {
    const appointment = blankAppointment(input, "earlier");
    appointment.status = input.status;
    appointment.confirmation = {
      ...input.confirmation,
      messageId: null,
    };
    state.appointments.push(appointment);
    for (const item of input.history) {
      const message = recordSent(appointment, item.templateId, item.trigger, new Date(item.sentAt), false);
      if (item.templateId === appointment.confirmation.templateId && appointment.confirmation.messageId == null) {
        appointment.confirmation.messageId = message.id;
      }
    }
  }

  function seedDemo() {
    state.now = new Date(DEMO_NOW);
    state.appointments = [];
    state.messages = [];
    state.replies = [];
    state.tasks = [];
    state.sms = 1000;
    state.task = 0;
    state.reply = 0;
    mock.clear();
    for (const input of LIVE_APPOINTMENTS) schedule(input);
    for (const input of EARLIER_APPOINTMENTS) loadEarlier(input);
  }

  function dispatchDue() {
    const due = state.messages
      .filter((message) => message.status === "queued" && new Date(message.sendAt).getTime() <= state.now.getTime())
      .sort((a, b) => new Date(a.sendAt) - new Date(b.sendAt));
    const sent = [];
    for (const message of due) {
      const appointment = state.appointments.find((item) => item.id === message.appointmentId);
      if (!appointment || appointment.status === "cancelled" || appointment.smsOptIn === false) {
        message.status = "cancelled";
        message.cancelReason = appointment?.smsOptIn === false ? "opted_out" : "cancelled";
        continue;
      }
      deliver(message);
      sent.push(message);
    }
    const next = nextQueuedAt();
    if (sent.length === 0) {
      return {
        ok: true,
        sentIds: [],
        notice: next
          ? `Nothing is due yet. Next confirmation is ${formatStamp(next)}.`
          : "Nothing is due, and no confirmation is queued.",
      };
    }
    const described = sent.map((message) => `${getTemplate(message.templateId).name} to ${message.clientName}`);
    return {
      ok: true,
      sentIds: sent.map((message) => message.id),
      notice: `Recorded ${described.join("; ")}.`,
    };
  }

  function nextQueuedMessage() {
    const queued = state.messages
      .filter((message) => message.status === "queued" && new Date(message.sendAt).getTime() > state.now.getTime())
      .sort((left, right) => new Date(left.sendAt) - new Date(right.sendAt));
    return queued[0] ?? null;
  }

  function nextQueuedAt() {
    const next = nextQueuedMessage();
    return next ? new Date(next.sendAt) : null;
  }

  function jumpToNextSend() {
    const next = nextQueuedAt();
    if (!next) {
      return { ok: true, jumped: false, sentIds: [], notice: "No confirmation is waiting in the queue." };
    }
    state.now = next;
    const result = dispatchDue();
    return {
      ok: true,
      jumped: true,
      sentIds: result.sentIds,
      notice: `Demo clock moved to ${formatStamp(state.now)}. ${result.notice}`,
    };
  }

  function applyReply(appointmentId, text) {
    if (appointmentId == null || String(appointmentId).trim() === "") {
      throw fail("invalid", "Choose a visit first.");
    }
    const appointment = find(String(appointmentId).trim());
    const classified = classifyReply(text);
    state.reply += 1;
    const reply = {
      id: `IN-${state.reply}`,
      appointmentId: appointment.id,
      text: classified.normalised,
      intent: classified.intent,
      outcome: "ignored",
      summary: "",
      at: state.now.toISOString(),
    };
    state.replies.push(reply);

    if (appointment.status === "cancelled") {
      reply.summary = `${appointment.clientName}'s visit is cancelled. No text was sent.`;
      return { ok: false, reason: "cancelled", notice: reply.summary };
    }
    if (!appointment.awaitingReply) {
      reply.summary = appointment.status === "confirmed" || appointment.status === "reschedule_requested"
        ? `${appointment.clientName} has already answered. No new text was sent.`
        : `No confirmation is waiting for a reply from ${appointment.clientName}.`;
      return {
        ok: false,
        reason: appointment.status === "confirmed" || appointment.status === "reschedule_requested"
          ? "already_answered"
          : "no_open_confirmation",
        notice: reply.summary,
      };
    }

    if (appointment.awaitingReply === "confirmation" && classified.intent === "confirm") {
      appointment.status = "confirmed";
      appointment.awaitingReply = null;
      recordSent(appointment, "confirmed_ack", "reply", state.now, false);
      reply.outcome = "confirmed";
      reply.summary = `${appointment.clientName} confirmed. Acknowledgement recorded.`;
      return { ok: true, notice: reply.summary };
    }

    if (appointment.awaitingReply === "confirmation" && classified.intent === "reschedule") {
      appointment.status = "reschedule_requested";
      appointment.awaitingReply = null;
      recordSent(appointment, "reschedule", "reply", state.now, false);
      addTask(appointment, "Client asked to reschedule by SMS. Contact them with new times.");
      reply.outcome = "reschedule_requested";
      reply.summary = `${appointment.clientName} asked to reschedule. A scheduler task is open, and the reschedule text is recorded.`;
      return { ok: true, notice: reply.summary };
    }

    if (appointment.awaitingReply === "rebook" && classified.intent === "confirm") {
      appointment.status = "reschedule_requested";
      appointment.awaitingReply = null;
      recordSent(appointment, "reschedule", "reply", state.now, false);
      addTask(appointment, "Client wants a new time after a missed visit. Contact them with new times.");
      reply.outcome = "rebook";
      reply.summary = `${appointment.clientName} wants a new time after the missed visit. A scheduler task is open.`;
      return { ok: true, notice: reply.summary };
    }

    if (appointment.awaitingReply === "rebook" && classified.intent === "reschedule") {
      appointment.awaitingReply = null;
      reply.outcome = "rebook_declined";
      reply.summary = `${appointment.clientName} does not want a new time. No further text was sent.`;
      return { ok: true, notice: reply.summary };
    }

    recordSent(appointment, "reply_unrecognised", "reply", state.now, false);
    reply.outcome = "clarify";
    reply.summary = `That reply was not a clear YES or NO. Sarah asked ${appointment.clientName} to reply YES or NO.`;
    return { ok: true, notice: reply.summary };
  }

  function sendTemplate(appointmentId, templateId) {
    if (appointmentId == null || String(appointmentId).trim() === "") {
      throw fail("invalid", "Choose a visit first.");
    }
    const appointment = find(String(appointmentId).trim());
    const template = getTemplate(templateId);
    if (!template.manual) {
      throw fail("invalid", `${template.name} is sent by Sarah's rule, not as a manual text.`);
    }
    if (appointment.smsOptIn === false) {
      return {
        ok: false,
        reason: "opted_out",
        notice: `${appointment.clientName} has not opted in to SMS. Nothing was sent.`,
      };
    }
    if (appointment.status === "cancelled") {
      return {
        ok: false,
        reason: "cancelled",
        notice: `${appointment.clientName}'s visit is cancelled. Nothing was sent.`,
      };
    }

    if (templateId === "reschedule") {
      dropQueued(
        appointment,
        "reschedule_started",
        "A scheduler started a reschedule, so the queued confirmation was dropped.",
      );
      appointment.status = "reschedule_requested";
      appointment.awaitingReply = null;
      addTask(appointment, "Scheduler started a reschedule from Sarah. Contact the client with new times.");
    }
    if (templateId === "technician_on_the_way" && appointment.status !== "completed" && appointment.status !== "missed") {
      appointment.status = "in_progress";
    }
    if (templateId === "job_complete") {
      appointment.status = "completed";
      appointment.awaitingReply = null;
    }

    recordSent(appointment, templateId, "agent", state.now, true);
    return {
      ok: true,
      notice: `Recorded ${template.name} to ${appointment.clientName}.`,
    };
  }

  function cancel(appointmentId) {
    const appointment = find(appointmentId);
    const alreadySent = appointment.confirmation?.decision === "sent";
    appointment.status = "cancelled";
    appointment.awaitingReply = null;
    const dropped = dropQueued(
      appointment,
      "cancelled",
      "Visit cancelled before the confirmation was due, so Sarah dropped the queued SMS.",
    );
    if (alreadySent && appointment.confirmation) {
      appointment.confirmation.detail = "Visit cancelled after the confirmation was sent. The text already recorded is not recalled.";
    }
    const notice = dropped > 0
      ? `${appointment.clientName}'s visit is cancelled. The queued confirmation was dropped.`
      : `${appointment.clientName}'s visit is cancelled.`;
    return { ok: true, notice };
  }

  function snapshot() {
    const nextMessage = nextQueuedMessage();
    const next = nextMessage ? new Date(nextMessage.sendAt) : null;
    const dueCount = state.messages.filter((message) => (
      message.status === "queued" && new Date(message.sendAt).getTime() <= state.now.getTime()
    )).length;
    return {
      now: state.now.toISOString(),
      nowLabel: formatStamp(state.now),
      rule: {
        summary: RULE_SUMMARY,
        confirmLeadHours: CONFIRM_LEAD_HOURS,
        minimumLeadHours: MIN_USEFUL_LEAD_HOURS,
      },
      labels: {
        status: STATUS_LABELS,
        decision: DECISION_LABELS,
        reason: REASON_LABELS,
        intent: INTENT_LABELS,
      },
      templates: TEMPLATES.map((template) => ({
        id: template.id,
        name: template.name,
        when: template.when,
        body: template.body,
        manual: template.manual,
      })),
      appointments: state.appointments.map((appointment) => {
        const fields = fieldsFor(appointment);
        const confirmation = structuredClone(appointment.confirmation);
        if (confirmation?.sendAt) confirmation.sendAtLabel = formatStamp(confirmation.sendAt);
        if (confirmation?.sentAt) confirmation.sentAtLabel = formatStamp(confirmation.sentAt);
        return {
          ...structuredClone(appointment),
          confirmation,
          windowLabel: fields.appointmentWindow,
          fields,
          previews: TEMPLATES.map((template) => {
            const body = renderTemplate(template.id, fields);
            return { templateId: template.id, body, ...segmentCount(body) };
          }),
        };
      }),
      messages: state.messages.map((message) => ({
        ...structuredClone(message),
        templateName: getTemplate(message.templateId).name,
        plannedLabel: formatStamp(message.sendAt),
        sentLabel: message.sentAt ? formatStamp(message.sentAt) : null,
      })),
      replies: state.replies.map((reply) => ({
        ...structuredClone(reply),
        atLabel: formatStamp(reply.at),
      })),
      tasks: state.tasks.map((task) => ({
        ...structuredClone(task),
        createdLabel: formatStamp(task.createdAt),
      })),
      nextSendAt: next ? next.toISOString() : null,
      nextSendLabel: next ? formatStamp(next) : null,
      nextSend: nextMessage ? {
        at: nextMessage.sendAt,
        label: formatStamp(nextMessage.sendAt),
        appointmentId: nextMessage.appointmentId,
        clientName: nextMessage.clientName,
        templateId: nextMessage.templateId,
        templateName: getTemplate(nextMessage.templateId).name,
      } : null,
      dueCount,
      recordedCount: mock.recorded().length,
    };
  }

  if (seed) seedDemo();

  return {
    schedule,
    dispatchDue,
    jumpToNextSend,
    applyReply,
    sendTemplate,
    cancel,
    reset() {
      seedDemo();
      return { ok: true, notice: `Demo reset to ${formatStamp(state.now)}.` };
    },
    snapshot,
    sender: mock,
  };
}
