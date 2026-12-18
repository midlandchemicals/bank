/**
 * Business rules for anaesthetics bank claims.
 *
 * Pure TypeScript: no React, no Supabase, no Date.now(). Everything that
 * depends on "today" or on admin settings takes it as an argument, so the
 * same module can run in the browser (live receipt), on the server
 * (authoritative pay figures) and later inside a Power Apps code app.
 */

/* ------------------------------------------------------------------ */
/* Reference data                                                      */
/* ------------------------------------------------------------------ */

export const ACTIVITIES = [
  "Weekday extra session",
  "Weekday evening session",
  "Weekend WLI",
  "Educational supervision",
  "Other",
] as const;
export type Activity = (typeof ACTIVITIES)[number];

export const DEFAULT_COST_CODES = [
  "Waiting list specific",
  "Core anaesthetics",
  "Obstetric anaesthesia",
  "Education & training",
];

export interface Preset {
  label: string;
  activity: Activity;
  start: string;
  end: string;
}

export const PRESETS: readonly Preset[] = [
  { label: "AM session", activity: "Weekday extra session", start: "08:00", end: "13:00" },
  { label: "PM session", activity: "Weekday extra session", start: "13:00", end: "18:00" },
  { label: "All-day list", activity: "Weekday extra session", start: "08:00", end: "18:00" },
  { label: "Evening list", activity: "Weekday evening session", start: "18:00", end: "21:00" },
  { label: "Extended evening", activity: "Weekday evening session", start: "18:00", end: "02:00" },
  { label: "Weekend WLI", activity: "Weekend WLI", start: "08:00", end: "18:00" },
];

export type Status = "red" | "amber" | "green" | "queried";
export const STATUSES: readonly Status[] = ["red", "amber", "green", "queried"];
export const STATUS_LABEL: Record<Status, string> = {
  red: "Unverified",
  amber: "Primary verified",
  green: "Final verified",
  queried: "Queried",
};

export type Role = "clinician" | "primary_verifier" | "final_verifier" | "admin";
export const ROLES: readonly Role[] = ["clinician", "primary_verifier", "final_verifier", "admin"];
export const ROLE_LABEL: Record<Role, string> = {
  clinician: "Clinician",
  primary_verifier: "Primary verifier",
  final_verifier: "Final verifier",
  admin: "Admin",
};

/* ------------------------------------------------------------------ */
/* Settings (admin-editable, stored in the `settings` table)           */
/* ------------------------------------------------------------------ */

export interface RatePair {
  std: number;
  enh: number;
}

export interface Settings {
  /** £ per hour */
  stdRate: number;
  enhRate: number;
  /** Weekday enhanced window, "HH:MM". If start > end the window wraps midnight. */
  enhStart: string;
  enhEnd: string;
  /** Saturday and Sunday: all hours enhanced */
  weekendEnhanced: boolean;
  /** Educational supervision hourly rate. null = use the standard rate. */
  edSupRate: number | null;
  /** Bank holidays, "YYYY-MM-DD" */
  bankHolidays: string[];
  /** Treat bank holiday hours as enhanced (open question, off by default) */
  bankHolidayEnhanced: boolean;
  /** Optional per-grade rate overrides, e.g. { Consultant: { std: 120, enh: 180 } } */
  gradeRates: Record<string, RatePair>;
  /** Claims submitted more than this many days after the shift are flagged */
  submitLimitDays: number;
  /** Shifts longer than this many hours are flagged */
  longShiftHours: number;
  costCodes: string[];
  /** Retention period for claims, in months (UK GDPR storage limitation) */
  retentionMonths: number;
}

export const DEFAULT_SETTINGS: Settings = {
  stdRate: 105,
  enhRate: 157,
  enhStart: "19:00",
  enhEnd: "07:00",
  weekendEnhanced: true,
  edSupRate: null,
  bankHolidays: [],
  bankHolidayEnhanced: false,
  gradeRates: {},
  submitLimitDays: 30,
  longShiftHours: 12,
  costCodes: [...DEFAULT_COST_CODES],
  retentionMonths: 84,
};

/* ------------------------------------------------------------------ */
/* Date and time helpers (calendar dates only, no time zones)          */
/* ------------------------------------------------------------------ */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isTime(s: unknown): s is string {
  return typeof s === "string" && TIME_RE.test(s);
}

/** "HH:MM" (or "HH:MM:SS") → minutes since midnight */
export function toMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

function dateToDayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

function dayNumberToDate(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function dayOfWeek(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function isWeekend(iso: string): boolean {
  const d = dayOfWeek(iso);
  return d === 0 || d === 6;
}

export function addDays(iso: string, days: number): string {
  return dayNumberToDate(dateToDayNumber(iso) + days);
}

/** Whole days from a to b (b − a) */
export function daysBetween(a: string, b: string): number {
  return dateToDayNumber(b) - dateToDayNumber(a);
}

/** The calendar date in the UK for a given instant. */
export function ukDate(instant: Date): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** Start and finish as minutes from midnight of the work date. A finish at or before the start runs past midnight. */
export function shiftSpan(start: string, end: string): { from: number; to: number } {
  const from = toMinutes(start);
  let to = toMinutes(end);
  if (to <= from) to += 1440;
  return { from, to };
}

/* ------------------------------------------------------------------ */
/* Pay                                                                 */
/* ------------------------------------------------------------------ */

export interface ShiftInput {
  activity: string;
  workDate: string;
  start: string;
  end: string;
  grade?: string | null;
}

export interface Pay {
  stdMinutes: number;
  enhMinutes: number;
  stdHours: number;
  enhHours: number;
  hours: number;
  /** £/hr applied to standard and enhanced hours */
  stdRate: number;
  enhRate: number;
  /** £, rounded to the penny; amount = stdAmount + enhAmount */
  stdAmount: number;
  enhAmount: number;
  amount: number;
  /** Why enhanced hours were enhanced, for the receipt */
  enhReason: EnhReason | null;
  /** Every reason that applied, in the order first met during the shift */
  enhReasons: EnhReason[];
}
export type EnhReason = "weekend" | "after hours" | "bank holiday";

const ZERO_PAY: Pay = {
  stdMinutes: 0,
  enhMinutes: 0,
  stdHours: 0,
  enhHours: 0,
  hours: 0,
  stdRate: 0,
  enhRate: 0,
  stdAmount: 0,
  enhAmount: 0,
  amount: 0,
  enhReason: null,
  enhReasons: [],
};

export function ratesFor(grade: string | null | undefined, s: Settings): RatePair {
  const g = grade ? s.gradeRates[grade] : undefined;
  return g ? { std: g.std, enh: g.enh } : { std: s.stdRate, enh: s.enhRate };
}

function inEnhancedWindow(minuteOfDay: number, s: Settings): boolean {
  const a = toMinutes(s.enhStart);
  const b = toMinutes(s.enhEnd);
  if (a === b) return false;
  return a > b ? minuteOfDay >= a || minuteOfDay < b : minuteOfDay >= a && minuteOfDay < b;
}

const pence = (minutes: number, ratePerHour: number) => Math.round((minutes * ratePerHour * 100) / 60);
const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Split a shift into standard and enhanced minutes and price it.
 *
 * Each minute is judged on its own calendar day, so a Friday night shift
 * that runs into Saturday is enhanced from midnight, and a Sunday shift
 * that runs into Monday morning is enhanced only until the weekday window
 * closes.
 */
export function calculatePay(shift: ShiftInput, s: Settings = DEFAULT_SETTINGS): Pay {
  if (!isIsoDate(shift.workDate) || !isTime(shift.start) || !isTime(shift.end)) return { ...ZERO_PAY };

  const { from, to } = shiftSpan(shift.start, shift.end);
  const rates = ratesFor(shift.grade, s);
  const flat = shift.activity === "Educational supervision";
  const baseDay = dateToDayNumber(shift.workDate);
  const holidays = new Set(s.bankHolidays);

  let std = 0;
  let enh = 0;
  const reasons = new Set<EnhReason>();

  for (let t = from; t < to; t++) {
    if (flat) {
      std++;
      continue;
    }
    const day = baseDay + Math.floor(t / 1440);
    const iso = dayNumberToDate(day);
    const dow = new Date(day * 86_400_000).getUTCDay();
    const weekend = s.weekendEnhanced && (dow === 0 || dow === 6);
    const holiday = s.bankHolidayEnhanced && holidays.has(iso);
    const window = inEnhancedWindow(t % 1440, s);
    if (weekend || holiday || window) {
      enh++;
      reasons.add(weekend ? "weekend" : holiday ? "bank holiday" : "after hours");
    } else {
      std++;
    }
  }

  const stdRate = flat ? (s.edSupRate ?? rates.std) : rates.std;
  const enhRate = rates.enh;
  const stdP = pence(std, stdRate);
  const enhP = pence(enh, enhRate);

  return {
    stdMinutes: std,
    enhMinutes: enh,
    stdHours: round2(std / 60),
    enhHours: round2(enh / 60),
    hours: round2((std + enh) / 60),
    stdRate,
    enhRate,
    stdAmount: stdP / 100,
    enhAmount: enhP / 100,
    amount: (stdP + enhP) / 100,
    enhReason: reasons.has("weekend") ? "weekend" : reasons.has("bank holiday") ? "bank holiday" : reasons.size ? "after hours" : null,
    enhReasons: [...reasons],
  };
}

/* ------------------------------------------------------------------ */
/* Automatic checks                                                    */
/* ------------------------------------------------------------------ */

export type CheckLevel = "ok" | "warn" | "bad";
export type CheckCode = "age" | "future" | "wli-weekday" | "long" | "overlap";

export interface Check {
  level: CheckLevel;
  code: CheckCode;
  text: string;
  /** Short label for queue tags */
  short: string;
}

export interface CheckClaim {
  id?: number | null;
  clinicianId: string;
  activity: string;
  workDate: string;
  start: string;
  end: string;
  /** UK calendar date the claim was submitted; omit for a draft (uses today) */
  submittedDate?: string | null;
}

const fmtHours = (n: number) => String(Math.round(n * 100) / 100);

/**
 * Run the automatic checks for a claim.
 * `others` should contain the clinician's other claims (any status); claims
 * by other clinicians and the claim itself are ignored.
 */
export function runChecks(claim: CheckClaim, others: readonly CheckClaim[], s: Settings, today: string): Check[] {
  const out: Check[] = [];
  if (!isIsoDate(claim.workDate) || !isTime(claim.start) || !isTime(claim.end)) return out;

  const submitted = claim.submittedDate ?? today;
  const age = daysBetween(claim.workDate, submitted);
  const limit = s.submitLimitDays;
  if (age < 0) {
    out.push({ level: "bad", code: "future", text: "Shift date is in the future", short: "Shift date is in the future" });
  } else if (age > limit) {
    out.push({ level: "bad", code: "age", text: `Submitted ${age} days after the shift (limit ${limit})`, short: `Submitted ${age} days after the shift` });
  } else {
    out.push({ level: "ok", code: "age", text: `Within ${limit}-day limit (${age} day${age === 1 ? "" : "s"} after shift)`, short: "Within limit" });
  }

  if (claim.activity === "Weekend WLI" && !isWeekend(claim.workDate)) {
    out.push({ level: "warn", code: "wli-weekday", text: "Weekend WLI claimed on a weekday", short: "Weekend WLI claimed on a weekday" });
  }

  const { from, to } = shiftSpan(claim.start, claim.end);
  const hours = (to - from) / 60;
  if (hours > s.longShiftHours) {
    out.push({ level: "warn", code: "long", text: `Long shift: ${fmtHours(hours)} hours`, short: `Long shift: ${fmtHours(hours)} hours` });
  }

  const clash = findOverlap(claim, others);
  if (clash) {
    out.push({
      level: "bad",
      code: "overlap",
      text: `Overlaps claim #${clash.id} (${clash.start}–${clash.end})`,
      short: "Overlaps claim",
    });
  } else {
    out.push({ level: "ok", code: "overlap", text: "No overlapping claims for this clinician", short: "No overlap" });
  }
  return out;
}

/** Absolute minute range of a shift, so shifts that cross midnight are compared correctly. */
function absoluteSpan(c: Pick<CheckClaim, "workDate" | "start" | "end">) {
  const base = dateToDayNumber(c.workDate) * 1440;
  const { from, to } = shiftSpan(c.start, c.end);
  return { from: base + from, to: base + to };
}

export function findOverlap(claim: CheckClaim, others: readonly CheckClaim[]): CheckClaim | undefined {
  const a = absoluteSpan(claim);
  return others.find((o) => {
    if (o.clinicianId !== claim.clinicianId) return false;
    if (claim.id != null && o.id === claim.id) return false;
    if (!isIsoDate(o.workDate) || !isTime(o.start) || !isTime(o.end)) return false;
    const b = absoluteSpan(o);
    return a.from < b.to && b.from < a.to;
  });
}

/** A claim with no warnings or failures can be verified in bulk. */
export function isClean(checks: readonly Check[]): boolean {
  return checks.every((c) => c.level === "ok");
}

/* ------------------------------------------------------------------ */
/* Workflow (mirrors the database rules; the database is authoritative) */
/* ------------------------------------------------------------------ */

export interface WorkflowClaim {
  status: Status;
  clinicianId: string;
  primaryBy?: string | null;
}

export interface Actor {
  id: string;
  role: Role;
}

/** Status the claim moves to when this actor verifies it, or null if they can't. */
export function verifyTarget(actor: Actor, c: WorkflowClaim): Status | null {
  if (actor.id === c.clinicianId) return null;
  if (actor.role === "primary_verifier" && c.status === "red") return "amber";
  if (actor.role === "final_verifier" && c.status === "amber" && c.primaryBy !== actor.id) return "green";
  return null;
}

export function canQuery(actor: Actor, c: WorkflowClaim): boolean {
  if (actor.id === c.clinicianId) return false;
  return (actor.role === "primary_verifier" && c.status === "red") || (actor.role === "final_verifier" && c.status === "amber");
}

export function canResubmit(actor: Actor, c: WorkflowClaim): boolean {
  return actor.id === c.clinicianId && c.status === "queried";
}

/** The status a verifier works on */
export function queueStatus(role: Role): Status | null {
  return role === "primary_verifier" ? "red" : role === "final_verifier" ? "amber" : null;
}

/* ------------------------------------------------------------------ */
/* Presets                                                             */
/* ------------------------------------------------------------------ */

/** Apply a preset to a draft. Weekend WLI moves a weekday date back to the last Saturday. */
export function applyPreset<T extends { activity: string; workDate: string; start: string; end: string }>(draft: T, p: Preset): T {
  let workDate = draft.workDate;
  if (p.activity === "Weekend WLI" && isIsoDate(workDate) && !isWeekend(workDate)) {
    workDate = addDays(workDate, -((dayOfWeek(workDate) + 1) % 7));
  }
  return { ...draft, activity: p.activity, start: p.start, end: p.end, workDate };
}

/* ------------------------------------------------------------------ */
/* Claim input validation (same rules in the browser and on the server) */
/* ------------------------------------------------------------------ */

export interface ClaimInput {
  activity: string;
  workDate: string;
  start: string;
  end: string;
  details: string;
  costCode: string;
}

export const DETAILS_MAX = 500;

export function validateClaimInput(input: Partial<ClaimInput>, s: Settings): string | null {
  if (!input.workDate || !input.start || !input.end) return "Add the date, start and finish times";
  if (!isIsoDate(input.workDate)) return "Enter a valid date";
  if (!isTime(input.start) || !isTime(input.end)) return "Enter valid start and finish times";
  if (!input.activity || !(ACTIVITIES as readonly string[]).includes(input.activity)) return "Choose an activity";
  if (!input.details || !input.details.trim()) return "Add the list, theatre or consultant";
  if (input.details.length > DETAILS_MAX) return `Keep details under ${DETAILS_MAX} characters`;
  if (!input.costCode || !s.costCodes.includes(input.costCode)) return "Choose a cost code";
  return null;
}

/* ------------------------------------------------------------------ */
/* Payroll export                                                      */
/* ------------------------------------------------------------------ */

export const PAYROLL_COLUMNS = [
  "ESR",
  "Name",
  "Grade",
  "Date",
  "Start",
  "End",
  "Activity",
  "Standard hrs",
  "Enhanced hrs",
  "Amount",
  "Cost code",
  "Final verified by",
  "Final verified at",
] as const;

export interface PayrollRow {
  esr: string | null;
  name: string;
  grade: string | null;
  workDate: string;
  start: string;
  end: string;
  activity: string;
  stdHours: number;
  enhHours: number;
  amount: number;
  costCode: string;
  finalBy: string | null;
  finalAt: string | null;
}

/** Quote a CSV cell, and neutralise spreadsheet formulas (CSV injection). */
export function csvCell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function payrollCsv(rows: readonly PayrollRow[]): string {
  const lines = [PAYROLL_COLUMNS.map(csvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.esr,
        r.name,
        r.grade,
        r.workDate,
        r.start.slice(0, 5),
        r.end.slice(0, 5),
        r.activity,
        r.stdHours.toFixed(2),
        r.enhHours.toFixed(2),
        r.amount.toFixed(2),
        r.costCode,
        r.finalBy,
        r.finalAt,
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}

/* ------------------------------------------------------------------ */
/* Settings parsing (database row ↔ Settings)                          */
/* ------------------------------------------------------------------ */

/** Merge a partial/untrusted settings object over the defaults, dropping invalid values. */
export function normaliseSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, d: number, min = 0, max = 10_000) => (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : d);
  const d = DEFAULT_SETTINGS;
  const gradeRates: Record<string, RatePair> = {};
  if (r.gradeRates && typeof r.gradeRates === "object") {
    for (const [g, v] of Object.entries(r.gradeRates as Record<string, unknown>)) {
      const p = v as Partial<RatePair> | null;
      if (p && typeof p.std === "number" && typeof p.enh === "number" && p.std >= 0 && p.enh >= 0) gradeRates[g] = { std: p.std, enh: p.enh };
    }
  }
  const strList = (v: unknown, fallback: string[]) =>
    Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]).map((x) => x.trim()).filter(Boolean) : fallback;
  const costCodes = strList(r.costCodes, d.costCodes);
  return {
    stdRate: num(r.stdRate, d.stdRate),
    enhRate: num(r.enhRate, d.enhRate),
    enhStart: isTime(r.enhStart) ? r.enhStart : d.enhStart,
    enhEnd: isTime(r.enhEnd) ? r.enhEnd : d.enhEnd,
    weekendEnhanced: typeof r.weekendEnhanced === "boolean" ? r.weekendEnhanced : d.weekendEnhanced,
    edSupRate: r.edSupRate === null || r.edSupRate === undefined ? null : num(r.edSupRate, d.stdRate),
    bankHolidays: strList(r.bankHolidays, []).filter(isIsoDate),
    bankHolidayEnhanced: typeof r.bankHolidayEnhanced === "boolean" ? r.bankHolidayEnhanced : d.bankHolidayEnhanced,
    gradeRates,
    submitLimitDays: Math.round(num(r.submitLimitDays, d.submitLimitDays, 1, 365)),
    longShiftHours: num(r.longShiftHours, d.longShiftHours, 1, 48),
    costCodes: costCodes.length ? costCodes : d.costCodes,
    retentionMonths: Math.round(num(r.retentionMonths, d.retentionMonths, 1, 600)),
  };
}
