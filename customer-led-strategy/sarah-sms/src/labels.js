export const STATUS_LABELS = {
  scheduled: "Scheduled",
  confirmed: "Confirmed",
  reschedule_requested: "Reschedule requested",
  in_progress: "Technician on the way",
  completed: "Complete",
  missed: "Missed",
  cancelled: "Cancelled",
};

export const DECISION_LABELS = {
  queued: "Confirmation queued",
  sent: "Confirmation sent",
  skipped: "Confirmation skipped",
  send_now: "Sending now",
};

export const REASON_LABELS = {
  standard_48h: "48-hour rule",
  short_lead: "Shorter lead",
  too_soon: "Under 2 hours",
  already_started: "Already started",
  opted_out: "No SMS opt-in",
  cancelled: "Visit cancelled",
  reschedule_started: "Reschedule started",
  invalid_start: "Invalid start time",
};

export const INTENT_LABELS = {
  confirm: "YES",
  reschedule: "NO / reschedule",
  unrecognised: "Not YES or NO",
};
