const ADELAIDE = "Australia/Adelaide";

function parts(iso, options) {
  const date = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Unrecognised time: ${iso}`);
  }
  const bag = {};
  for (const part of new Intl.DateTimeFormat("en-AU", {
    timeZone: ADELAIDE,
    ...options,
  }).formatToParts(date)) {
    if (part.type !== "literal") bag[part.type] = part.value;
  }
  return bag;
}

function dayLabel(iso) {
  const part = parts(iso, { weekday: "short", day: "numeric", month: "short" });
  return `${part.weekday} ${part.day} ${part.month}`;
}

function clockLabel(iso) {
  const part = parts(iso, { hour: "numeric", minute: "2-digit", hour12: true });
  return `${part.hour}:${part.minute} ${String(part.dayPeriod).toLowerCase()}`;
}

export function formatWindow(startIso, endIso) {
  if (dayLabel(startIso) === dayLabel(endIso)) {
    return `${dayLabel(startIso)}, ${clockLabel(startIso)} to ${clockLabel(endIso)}`;
  }
  return `${dayLabel(startIso)}, ${clockLabel(startIso)} to ${dayLabel(endIso)}, ${clockLabel(endIso)}`;
}

export function formatStamp(iso) {
  const part = parts(iso, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  });
  return `${part.weekday} ${part.day} ${part.month} ${part.year}, ${part.hour}:${part.minute} ${String(part.dayPeriod).toLowerCase()} ${part.timeZoneName}`;
}

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

export function formatDuration(ms) {
  const totalMinutes = Math.floor(Math.abs(ms) / 60000);
  if (totalMinutes === 0) return "less than a minute";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes - hours * 60;
  const bits = [];
  if (hours) bits.push(plural(hours, "hour"));
  if (minutes) bits.push(plural(minutes, "minute"));
  return bits.join(" ");
}

export function segmentCount(body) {
  const ascii = /^[\n\r\x20-\x7E]*$/.test(body);
  const single = ascii ? 160 : 70;
  const multi = ascii ? 153 : 67;
  const length = Array.from(body).length;
  const segments = length === 0 ? 0 : length <= single ? 1 : Math.ceil(length / multi);
  return {
    length,
    segments,
    encoding: ascii ? "GSM-7" : "Unicode",
  };
}
