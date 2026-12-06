export const PLACEHOLDERS = ["clientName", "appointmentWindow", "address", "jobType"];

export const TEMPLATES = [
  {
    id: "appointment_booked",
    name: "Appointment booked",
    manual: true,
    when: "Immediately, when the visit is more than 48 hours away. A scheduler can also send it by hand.",
    body: "Hi {clientName}, your {jobType} is booked for {appointmentWindow} at {address}. We'll text again to confirm.",
  },
  {
    id: "confirmation_48h",
    name: "48-hour confirmation",
    manual: false,
    when: "48 hours before the appointment start. The client replies YES or NO.",
    body: "Hi {clientName}, please confirm your {jobType} on {appointmentWindow} at {address}. Reply YES to confirm or NO to reschedule.",
  },
  {
    id: "confirmation_short_lead",
    name: "Shorter-lead confirmation",
    manual: false,
    when: "Immediately, when the visit starts in under 48 hours but at least 2 hours from now.",
    body: "Hi {clientName}, your {jobType} is coming up on {appointmentWindow} at {address}. Reply YES to confirm or NO to reschedule.",
  },
  {
    id: "confirmed_ack",
    name: "Confirmation received",
    manual: false,
    when: "After the client replies YES to a confirmation.",
    body: "Thanks {clientName}. Your {jobType} on {appointmentWindow} at {address} is confirmed.",
  },
  {
    id: "reschedule",
    name: "Reschedule",
    manual: true,
    when: "After the client replies NO, after a missed visit they want rebooked, or when a scheduler starts a reschedule.",
    body: "Hi {clientName}, we'll reschedule your {jobType} at {address}. It was booked for {appointmentWindow}. A scheduler will contact you with new times.",
  },
  {
    id: "technician_on_the_way",
    name: "Technician on the way",
    manual: true,
    when: "When the technician is travelling to the visit.",
    body: "Hi {clientName}, your technician is on the way for your {jobType} at {address}. Arrival window: {appointmentWindow}.",
  },
  {
    id: "job_complete",
    name: "Job complete",
    manual: true,
    when: "When the job is marked complete.",
    body: "Hi {clientName}, your {jobType} at {address} is complete. The visit was {appointmentWindow}. Thank you. Reply if you need anything else.",
  },
  {
    id: "missed_appointment",
    name: "Missed appointment",
    manual: true,
    when: "After a missed visit, so the client can ask for a new time.",
    body: "Hi {clientName}, we missed you for your {jobType} on {appointmentWindow} at {address}. Reply YES to arrange a new time.",
  },
  {
    id: "reply_unrecognised",
    name: "Reply not understood",
    manual: false,
    when: "When a reply is not a clear YES or NO.",
    body: "Hi {clientName}, please reply YES or NO about your {jobType} on {appointmentWindow} at {address}.",
  },
];

export function getTemplate(templateId) {
  const template = TEMPLATES.find((item) => item.id === templateId);
  if (!template) {
    const error = new Error(`Unknown template: ${templateId}`);
    error.code = "invalid";
    throw error;
  }
  return template;
}

export function renderTemplate(templateId, fields) {
  const template = getTemplate(templateId);
  const values = {};
  for (const key of PLACEHOLDERS) {
    const value = fields?.[key];
    if (value == null || String(value).trim() === "") {
      const error = new Error(`Missing placeholder value: ${key}`);
      error.code = "invalid";
      throw error;
    }
    values[key] = String(value).trim();
  }
  return template.body.replace(/\{(clientName|appointmentWindow|address|jobType)\}/g, (_, key) => values[key]);
}
