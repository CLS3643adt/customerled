const YES = /^(y|yes|yeah|yep|yup|ok|okay|confirm|confirmed)\b/i;
const NO = /^(n|no|nope|nah)\b/i;
const RESCHEDULE = /\b(reschedul\w*|re-schedul\w*|another time|different time|cannot make|can't make|not available)\b/i;

export function classifyReply(text) {
  const normalised = String(text ?? "").trim().replace(/\s+/g, " ");
  if (!normalised) return { intent: "unrecognised", normalised };

  const asksToMove = RESCHEDULE.test(normalised);
  if (YES.test(normalised) && !NO.test(normalised) && !asksToMove) {
    return { intent: "confirm", normalised };
  }
  if (NO.test(normalised) || asksToMove) {
    return { intent: "reschedule", normalised };
  }
  return { intent: "unrecognised", normalised };
}
