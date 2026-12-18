import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS as S,
  PRESETS,
  applyPreset,
  calculatePay,
  canQuery,
  canResubmit,
  csvCell,
  dayOfWeek,
  isClean,
  normaliseSettings,
  payrollCsv,
  runChecks,
  shiftSpan,
  ukDate,
  validateClaimInput,
  verifyTarget,
  type CheckClaim,
  type Settings,
} from "./rules";

// Reference dates: 2026-11-16 is a Monday, 2026-11-21 a Saturday, 2026-11-22 a Sunday.
const MON = "2026-11-16";
const FRI = "2026-11-20";
const SAT = "2026-11-21";
const SUN = "2026-11-22";

const pay = (activity: string, workDate: string, start: string, end: string, s: Settings = S, grade?: string) =>
  calculatePay({ activity, workDate, start, end, grade }, s);

describe("dates", () => {
  it("knows the day of the week", () => {
    expect(dayOfWeek(MON)).toBe(1);
    expect(dayOfWeek(SAT)).toBe(6);
    expect(dayOfWeek(SUN)).toBe(0);
  });

  it("treats a finish at or before the start as past midnight", () => {
    expect(shiftSpan("18:00", "02:00")).toEqual({ from: 1080, to: 1560 });
    expect(shiftSpan("08:00", "08:00")).toEqual({ from: 480, to: 1920 });
  });

  it("gives the UK calendar date, not UTC", () => {
    // 23:30 UTC on 30 June is 00:30 BST on 1 July
    expect(ukDate(new Date("2026-06-30T23:30:00Z"))).toBe("2026-07-01");
    // In winter UK time equals UTC
    expect(ukDate(new Date("2026-12-18T23:30:00Z"))).toBe("2026-12-18");
  });
});

describe("calculatePay", () => {
  it("prices the worked example: weekday 18:00–02:00 = £1,204.00", () => {
    const p = pay("Weekday evening session", MON, "18:00", "02:00");
    expect(p.stdHours).toBe(1);
    expect(p.enhHours).toBe(7);
    expect(p.stdAmount).toBe(105);
    expect(p.enhAmount).toBe(1099);
    expect(p.amount).toBe(1204);
  });

  it("pays a weekday daytime session at the standard rate", () => {
    const p = pay("Weekday extra session", MON, "08:00", "13:00");
    expect(p).toMatchObject({ stdHours: 5, enhHours: 0, amount: 525 });
  });

  it("pays a weekday all-day list 08:00–18:00 at standard", () => {
    expect(pay("Weekday extra session", MON, "08:00", "18:00").amount).toBe(1050);
  });

  it("enhances weekday hours before 07:00", () => {
    const p = pay("Other", MON, "05:00", "09:00");
    expect(p).toMatchObject({ stdHours: 2, enhHours: 2, amount: 2 * 105 + 2 * 157 });
  });

  it("enhances from exactly 19:00", () => {
    const p = pay("Weekday evening session", MON, "18:00", "21:00");
    expect(p).toMatchObject({ stdHours: 1, enhHours: 2, amount: 105 + 314 });
    expect(p.enhReason).toBe("after hours");
  });

  it("pays every Saturday and Sunday hour enhanced", () => {
    expect(pay("Weekend WLI", SAT, "08:00", "18:00")).toMatchObject({ stdHours: 0, enhHours: 10, amount: 1570, enhReason: "weekend" });
    expect(pay("Weekend WLI", SUN, "09:00", "17:00")).toMatchObject({ enhHours: 8, amount: 1256 });
  });

  it("judges each hour on its own day across midnight", () => {
    // Friday 18:00 → Saturday 09:00: 1h std (18–19), then all enhanced
    expect(pay("Other", FRI, "18:00", "09:00")).toMatchObject({ stdHours: 1, enhHours: 14, enhReasons: ["after hours", "weekend"] });
    // Sunday 20:00 → Monday 09:00: enhanced until 07:00 Monday, then 2h standard
    expect(pay("Other", SUN, "20:00", "09:00")).toMatchObject({ stdHours: 2, enhHours: 11 });
  });

  it("pays educational supervision at the standard rate, even at night and at weekends", () => {
    expect(pay("Educational supervision", SAT, "18:00", "22:00")).toMatchObject({ stdHours: 4, enhHours: 0, amount: 420 });
    expect(pay("Educational supervision", MON, "18:00", "02:00")).toMatchObject({ stdHours: 8, amount: 840 });
  });

  it("uses a configurable educational supervision rate", () => {
    const s = { ...S, edSupRate: 90 };
    expect(pay("Educational supervision", MON, "09:00", "11:00", s)).toMatchObject({ stdRate: 90, amount: 180 });
  });

  it("uses admin-edited rates and enhanced window", () => {
    const s = { ...S, stdRate: 100, enhRate: 150, enhStart: "20:00", enhEnd: "08:00" };
    expect(pay("Other", MON, "18:00", "02:00", s)).toMatchObject({ stdHours: 2, enhHours: 6, amount: 200 + 900 });
  });

  it("supports a daytime (non-wrapping) enhanced window", () => {
    const s = { ...S, enhStart: "12:00", enhEnd: "14:00" };
    expect(pay("Other", MON, "11:00", "15:00", s)).toMatchObject({ stdHours: 2, enhHours: 2 });
  });

  it("can switch weekend enhancement off", () => {
    expect(pay("Weekend WLI", SAT, "08:00", "18:00", { ...S, weekendEnhanced: false }).enhHours).toBe(0);
  });

  it("enhances bank holidays only when configured", () => {
    const bh = "2026-12-28"; // Monday
    expect(pay("Other", bh, "08:00", "13:00", { ...S, bankHolidays: [bh] }).enhHours).toBe(0);
    expect(pay("Other", bh, "08:00", "13:00", { ...S, bankHolidays: [bh], bankHolidayEnhanced: true })).toMatchObject({
      enhHours: 5,
      enhReason: "bank holiday",
    });
  });

  it("applies grade-based rates when configured", () => {
    const s = { ...S, gradeRates: { Consultant: { std: 120, enh: 180 } } };
    expect(pay("Weekday extra session", MON, "08:00", "13:00", s, "Consultant").amount).toBe(600);
    expect(pay("Weekday extra session", MON, "08:00", "13:00", s, "ST6").amount).toBe(525);
  });

  it("rounds to the penny and keeps the total equal to the sum of the lines", () => {
    const p = pay("Other", MON, "18:50", "19:07"); // 10 min std, 7 min enh
    expect(p.stdAmount).toBe(17.5);
    expect(p.enhAmount).toBe(18.32);
    expect(p.amount).toBe(35.82);
    expect(p.stdHours).toBe(0.17);
  });

  it("returns zero for incomplete input", () => {
    expect(pay("Other", "", "08:00", "13:00").amount).toBe(0);
    expect(pay("Other", MON, "8am", "13:00").amount).toBe(0);
    expect(pay("Other", "2026-02-30", "08:00", "13:00").amount).toBe(0);
  });
});

describe("runChecks", () => {
  const today = "2026-11-23";
  const base: CheckClaim = { id: 1, clinicianId: "maya", activity: "Weekday extra session", workDate: FRI, start: "08:00", end: "13:00" };

  it("passes a clean recent claim", () => {
    const c = runChecks(base, [], S, today);
    expect(c.map((x) => x.text)).toEqual(["Within 30-day limit (3 days after shift)", "No overlapping claims for this clinician"]);
    expect(isClean(c)).toBe(true);
  });

  it("uses singular day", () => {
    expect(runChecks({ ...base, workDate: "2026-11-22", activity: "Other" }, [], S, today)[0].text).toBe("Within 30-day limit (1 day after shift)");
  });

  it("flags a claim submitted more than 30 days after the shift", () => {
    const c = runChecks({ ...base, workDate: "2026-10-14", submittedDate: "2026-11-22" }, [], S, today);
    expect(c[0]).toMatchObject({ level: "bad", text: "Submitted 39 days after the shift (limit 30)" });
    expect(isClean(c)).toBe(false);
  });

  it("allows exactly 30 days", () => {
    expect(runChecks({ ...base, workDate: "2026-10-24" }, [], S, today)[0].level).toBe("ok");
    expect(runChecks({ ...base, workDate: "2026-10-23" }, [], S, today)[0].level).toBe("bad");
  });

  it("uses the configured limit", () => {
    expect(runChecks({ ...base, workDate: "2026-11-10" }, [], { ...S, submitLimitDays: 7 }, today)[0].level).toBe("bad");
  });

  it("flags a shift date in the future", () => {
    expect(runChecks({ ...base, workDate: "2026-11-24" }, [], S, today)[0]).toMatchObject({ level: "bad", text: "Shift date is in the future" });
  });

  it("warns about Weekend WLI on a weekday", () => {
    const c = runChecks({ ...base, activity: "Weekend WLI" }, [], S, today);
    expect(c.find((x) => x.code === "wli-weekday")?.level).toBe("warn");
    expect(runChecks({ ...base, activity: "Weekend WLI", workDate: SAT }, [], S, today).some((x) => x.code === "wli-weekday")).toBe(false);
  });

  it("warns about shifts longer than 12 hours, not exactly 12", () => {
    expect(runChecks({ ...base, start: "08:00", end: "20:00" }, [], S, today).some((x) => x.code === "long")).toBe(false);
    expect(runChecks({ ...base, start: "08:00", end: "20:30" }, [], S, today).find((x) => x.code === "long")?.text).toBe("Long shift: 12.5 hours");
  });

  it("flags an overlap with the same clinician's claim", () => {
    const other: CheckClaim = { id: 4108, clinicianId: "maya", activity: "Other", workDate: FRI, start: "12:00", end: "17:00" };
    const c = runChecks(base, [other], S, today);
    expect(c.find((x) => x.code === "overlap")).toMatchObject({ level: "bad", text: "Overlaps claim #4108 (12:00–17:00)" });
  });

  it("ignores back-to-back shifts, other clinicians and the claim itself", () => {
    const others: CheckClaim[] = [
      { id: 2, clinicianId: "maya", activity: "Other", workDate: FRI, start: "13:00", end: "18:00" },
      { id: 3, clinicianId: "ben", activity: "Other", workDate: FRI, start: "08:00", end: "13:00" },
      { ...base },
    ];
    expect(isClean(runChecks(base, others, S, today))).toBe(true);
  });

  it("catches an overnight shift that overlaps the next morning", () => {
    const night: CheckClaim = { id: 9, clinicianId: "maya", activity: "Other", workDate: "2026-11-19", start: "18:00", end: "09:00" };
    expect(runChecks(base, [night], S, today).find((x) => x.code === "overlap")?.level).toBe("bad");
  });

  it("checks a new draft (no id) against all the clinician's claims", () => {
    const draft = { ...base, id: null };
    expect(runChecks(draft, [{ ...base }], S, today).find((x) => x.code === "overlap")?.level).toBe("bad");
  });
});

describe("workflow", () => {
  const clin = { id: "maya", role: "clinician" as const };
  const pv = { id: "sam", role: "primary_verifier" as const };
  const fv = { id: "rhi", role: "final_verifier" as const };

  it("moves red → amber for a primary verifier and amber → green for a final verifier", () => {
    expect(verifyTarget(pv, { status: "red", clinicianId: "maya" })).toBe("amber");
    expect(verifyTarget(fv, { status: "amber", clinicianId: "maya", primaryBy: "sam" })).toBe("green");
  });

  it("does not let a verifier act out of turn", () => {
    expect(verifyTarget(pv, { status: "amber", clinicianId: "maya" })).toBeNull();
    expect(verifyTarget(fv, { status: "red", clinicianId: "maya" })).toBeNull();
    expect(verifyTarget(fv, { status: "green", clinicianId: "maya" })).toBeNull();
    expect(verifyTarget(clin, { status: "red", clinicianId: "ben" })).toBeNull();
  });

  it("enforces the two-person rule", () => {
    expect(verifyTarget(pv, { status: "red", clinicianId: "sam" })).toBeNull();
    expect(verifyTarget(fv, { status: "amber", clinicianId: "rhi", primaryBy: "sam" })).toBeNull();
    expect(verifyTarget(fv, { status: "amber", clinicianId: "maya", primaryBy: "rhi" })).toBeNull();
  });

  it("lets verifiers query only the claims they are working on", () => {
    expect(canQuery(pv, { status: "red", clinicianId: "maya" })).toBe(true);
    expect(canQuery(pv, { status: "amber", clinicianId: "maya" })).toBe(false);
    expect(canQuery(fv, { status: "amber", clinicianId: "maya" })).toBe(true);
    expect(canQuery(fv, { status: "green", clinicianId: "maya" })).toBe(false);
  });

  it("lets only the clinician resubmit a queried claim", () => {
    expect(canResubmit(clin, { status: "queried", clinicianId: "maya" })).toBe(true);
    expect(canResubmit(clin, { status: "red", clinicianId: "maya" })).toBe(false);
    expect(canResubmit(pv, { status: "queried", clinicianId: "maya" })).toBe(false);
  });
});

describe("presets", () => {
  it("has the six presets from the prototype", () => {
    expect(PRESETS.map((p) => `${p.label} ${p.start}–${p.end}`)).toEqual([
      "AM session 08:00–13:00",
      "PM session 13:00–18:00",
      "All-day list 08:00–18:00",
      "Evening list 18:00–21:00",
      "Extended evening 18:00–02:00",
      "Weekend WLI 08:00–18:00",
    ]);
  });

  it("fills activity, start and end", () => {
    const d = applyPreset({ activity: "Other", workDate: MON, start: "", end: "" }, PRESETS[4]);
    expect(d).toEqual({ activity: "Weekday evening session", workDate: MON, start: "18:00", end: "02:00" });
  });

  it("moves Weekend WLI back to the last Saturday on a weekday", () => {
    const wli = PRESETS[5];
    expect(applyPreset({ activity: "", workDate: MON, start: "", end: "" }, wli).workDate).toBe("2026-11-14");
    expect(applyPreset({ activity: "", workDate: FRI, start: "", end: "" }, wli).workDate).toBe("2026-11-14");
    expect(applyPreset({ activity: "", workDate: SUN, start: "", end: "" }, wli).workDate).toBe(SUN);
    expect(applyPreset({ activity: "", workDate: SAT, start: "", end: "" }, wli).workDate).toBe(SAT);
  });
});

describe("validateClaimInput", () => {
  const ok = { activity: "Other", workDate: MON, start: "08:00", end: "13:00", details: "Ortho list", costCode: "Core anaesthetics" };
  it("accepts a complete claim", () => expect(validateClaimInput(ok, S)).toBeNull());
  it("rejects missing details", () => expect(validateClaimInput({ ...ok, details: "  " }, S)).toBe("Add the list, theatre or consultant"));
  it("rejects missing times", () => expect(validateClaimInput({ ...ok, end: "" }, S)).toBe("Add the date, start and finish times"));
  it("rejects unknown activity and cost code", () => {
    expect(validateClaimInput({ ...ok, activity: "Golf" }, S)).toBe("Choose an activity");
    expect(validateClaimInput({ ...ok, costCode: "Nope" }, S)).toBe("Choose a cost code");
  });
});

describe("payroll CSV", () => {
  it("writes the agreed columns", () => {
    const csv = payrollCsv([
      {
        esr: "28106022",
        name: "Dr Maya Patel",
        grade: "ST6",
        workDate: "2026-11-03",
        start: "18:00:00",
        end: "02:00:00",
        activity: "Weekday evening session",
        stdHours: 1,
        enhHours: 7,
        amount: 1204,
        costCode: "Education & training",
        finalBy: "Dr Rhian Hughes",
        finalAt: "2026-11-05 16:40",
      },
    ]);
    const [head, row] = csv.trim().split("\r\n");
    expect(head).toBe("ESR,Name,Grade,Date,Start,End,Activity,Standard hrs,Enhanced hrs,Amount,Cost code,Final verified by,Final verified at");
    expect(row).toBe("28106022,Dr Maya Patel,ST6,2026-11-03,18:00,02:00,Weekday evening session,1.00,7.00,1204.00,Education & training,Dr Rhian Hughes,2026-11-05 16:40");
  });

  it("quotes commas and quotes, and blocks formula injection", () => {
    expect(csvCell('Smith, "Jo"')).toBe('"Smith, ""Jo"""');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell(null)).toBe("");
  });
});

describe("normaliseSettings", () => {
  it("falls back to defaults for missing or bad values", () => {
    expect(normaliseSettings(null)).toEqual(S);
    const s = normaliseSettings({ stdRate: -5, enhRate: 160, enhStart: "25:00", costCodes: [], bankHolidays: ["2026-12-25", "junk"] });
    expect(s.stdRate).toBe(105);
    expect(s.enhRate).toBe(160);
    expect(s.enhStart).toBe("19:00");
    expect(s.costCodes).toEqual(S.costCodes);
    expect(s.bankHolidays).toEqual(["2026-12-25"]);
  });
});
