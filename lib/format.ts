/** Display formatting (UK). Kept apart from lib/rules.ts, which is business logic only. */

export const gbp = (n: number) => "£" + n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const gbp0 = (n: number) => "£" + Math.round(n).toLocaleString("en-GB");
export const hrs = (n: number) => String(Math.round(n * 100) / 100);
export const hhmm = (t: string) => t.slice(0, 5);

const dateFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** "Wed 18 Nov" for a calendar date "YYYY-MM-DD" */
export const niceDate = (iso: string) => dateFmt.format(new Date(iso.slice(0, 10) + "T12:00:00Z"));

const ukParts = (instant: string | Date) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/London",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(instant))
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

/** "Wed 18 Nov · 10:15" in UK time for a timestamp */
export const niceStamp = (instant: string | Date) => {
  const { date, time } = ukParts(instant);
  return `${niceDate(date)} · ${time}`;
};

/** "2026-11-18 10:15" in UK time, for exports */
export const ukStamp = (instant: string | Date) => {
  const { date, time } = ukParts(instant);
  return `${date} ${time}`;
};

export const initials = (name: string) =>
  name
    .replace(/^Dr /, "")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2);
