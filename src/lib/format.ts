export const TZ = process.env.APP_TIMEZONE || "Asia/Kolkata";

export function fmtTime(d: Date, tz = TZ) {
  return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(d);
}

export function fmtDateTime(d: Date, tz = TZ) {
  return new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: tz,
  }).format(d);
}

function dayKey(d: Date, tz: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** "Today, Mon 7 Dec" / "Tomorrow, Tue 8 Dec" / "Wed 10 Dec" */
export function dayLabel(d: Date, now = new Date(), tz = TZ) {
  const base = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: tz }).format(d);
  const k = dayKey(d, tz);
  if (k === dayKey(now, tz)) return `Today, ${base}`;
  if (k === dayKey(new Date(now.getTime() + 86400_000), tz)) return `Tomorrow, ${base}`;
  if (k === dayKey(new Date(now.getTime() - 86400_000), tz)) return `Yesterday, ${base}`;
  return base;
}

export function groupByDay<T>(items: T[], get: (t: T) => Date, tz = TZ) {
  const groups = new Map<string, { date: Date; items: T[] }>();
  for (const it of items) {
    const d = get(it);
    const k = dayKey(d, tz);
    const g = groups.get(k) ?? { date: d, items: [] };
    g.items.push(it);
    groups.set(k, g);
  }
  return [...groups.values()];
}

/** "in 2 h 10 min", "5 min ago", "in 12 days" */
export function relative(d: Date, now = new Date()) {
  const diff = d.getTime() - now.getTime();
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60_000);
  let text: string;
  if (min < 1) text = "less than a minute";
  else if (min < 60) text = `${min} min`;
  else if (min < 24 * 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    text = m ? `${h} h ${m} min` : `${h} h`;
  } else {
    const days = Math.round(min / (24 * 60));
    text = `${days} day${days === 1 ? "" : "s"}`;
  }
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}

export function fmtBytes(n: number | null | undefined) {
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
