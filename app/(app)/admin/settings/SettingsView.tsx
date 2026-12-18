"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveSettings } from "@/app/actions";
import { Head } from "@/components/claims";
import { useToast } from "@/components/Toast";
import { gbp } from "@/lib/format";
import { calculatePay, normaliseSettings, type Settings } from "@/lib/rules";

const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function SettingsView({ initial }: { initial: Settings }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [f, setF] = useState({
    stdRate: String(initial.stdRate),
    enhRate: String(initial.enhRate),
    enhStart: initial.enhStart,
    enhEnd: initial.enhEnd,
    weekendEnhanced: initial.weekendEnhanced,
    edSupRate: initial.edSupRate == null ? "" : String(initial.edSupRate),
    submitLimitDays: String(initial.submitLimitDays),
    longShiftHours: String(initial.longShiftHours),
    costCodes: initial.costCodes.join("\n"),
    bankHolidays: initial.bankHolidays.join("\n"),
    bankHolidayEnhanced: initial.bankHolidayEnhanced,
    gradeRates: Object.entries(initial.gradeRates)
      .map(([g, r]) => `${g}: ${r.std} / ${r.enh}`)
      .join("\n"),
    retentionMonths: String(initial.retentionMonths),
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });

  const gradeRates: Record<string, { std: number; enh: number }> = {};
  for (const l of lines(f.gradeRates)) {
    const m = l.match(/^(.+?):\s*([\d.]+)\s*\/\s*([\d.]+)$/);
    if (m) gradeRates[m[1].trim()] = { std: Number(m[2]), enh: Number(m[3]) };
  }
  const draft = {
    stdRate: Number(f.stdRate),
    enhRate: Number(f.enhRate),
    enhStart: f.enhStart,
    enhEnd: f.enhEnd,
    weekendEnhanced: f.weekendEnhanced,
    edSupRate: f.edSupRate.trim() === "" ? null : Number(f.edSupRate),
    submitLimitDays: Number(f.submitLimitDays),
    longShiftHours: Number(f.longShiftHours),
    costCodes: lines(f.costCodes),
    bankHolidays: lines(f.bankHolidays),
    bankHolidayEnhanced: f.bankHolidayEnhanced,
    gradeRates,
    retentionMonths: Number(f.retentionMonths),
  };
  const preview = normaliseSettings(draft);
  const example = calculatePay({ activity: "Weekday evening session", workDate: "2026-11-16", start: "18:00", end: "02:00" }, preview);

  const save = () =>
    start(async () => {
      const r = await saveSettings(draft);
      if (!r.ok) return toast(r.error);
      toast("Pay rules saved. New claims use them from now on.");
      router.refresh();
    });

  const num = (k: keyof typeof f, label: string, hint?: string, step = "1") => (
    <div>
      <label htmlFor={k}>{label}</label>
      <input className="in" id={k} type="number" min="0" step={step} value={f[k] as string} onChange={set(k)} />
      {hint && <div className="hint">{hint}</div>}
    </div>
  );

  return (
    <>
      <Head
        title="Pay rules and cost codes"
        sub="Changes apply to new and resubmitted claims. Claims already submitted keep the rates they were priced at."
        right={
          <button className="btn" onClick={save} disabled={pending}>
            Save changes
          </button>
        }
      />
      <div className="split">
        <div className="card formc">
          <h2>Rates</h2>
          <div className="form">
            {num("stdRate", "Standard rate (£/hr)", undefined, "0.01")}
            {num("enhRate", "Enhanced rate (£/hr)", undefined, "0.01")}
            <div>
              <label htmlFor="enhStart">Weekday enhanced from</label>
              <input className="in" id="enhStart" type="time" value={f.enhStart} onChange={set("enhStart")} />
            </div>
            <div>
              <label htmlFor="enhEnd">Until</label>
              <input className="in" id="enhEnd" type="time" value={f.enhEnd} onChange={set("enhEnd")} />
              <div className="hint">Wraps past midnight</div>
            </div>
            <label className="toggle full">
              <input type="checkbox" checked={f.weekendEnhanced} onChange={set("weekendEnhanced")} /> All Saturday and Sunday hours are enhanced
            </label>
            <div className="full">
              <label htmlFor="edSupRate">Educational supervision rate (£/hr)</label>
              <input className="in" id="edSupRate" type="number" min="0" step="0.01" value={f.edSupRate} onChange={set("edSupRate")} placeholder={`Blank = standard rate (£${preview.stdRate})`} />
              <div className="hint">Educational supervision is always paid at a flat rate, whatever the time or day.</div>
            </div>
            <div className="full">
              <label htmlFor="gradeRates">Grade-based rates (optional)</label>
              <textarea className="in" id="gradeRates" value={f.gradeRates} onChange={set("gradeRates")} placeholder={"Consultant: 120 / 180\nSAS: 105 / 157"} />
              <div className="hint">One per line: grade: standard / enhanced. Grades not listed use the rates above.</div>
            </div>
          </div>
          <h2 style={{ marginTop: 30 }}>Bank holidays</h2>
          <div className="form">
            <label className="toggle full">
              <input type="checkbox" checked={f.bankHolidayEnhanced} onChange={set("bankHolidayEnhanced")} /> Pay all bank holiday hours at the enhanced rate
            </label>
            <div className="full">
              <label htmlFor="bankHolidays">Bank holiday dates</label>
              <textarea className="in" id="bankHolidays" value={f.bankHolidays} onChange={set("bankHolidays")} placeholder={"2026-12-25\n2026-12-28"} />
              <div className="hint">One date per line, YYYY-MM-DD.</div>
            </div>
          </div>
          <h2 style={{ marginTop: 30 }}>Checks, cost codes and retention</h2>
          <div className="form">
            {num("submitLimitDays", "Submission limit (days after shift)")}
            {num("longShiftHours", "Flag shifts longer than (hours)", undefined, "0.5")}
            <div className="full">
              <label htmlFor="costCodes">Cost codes</label>
              <textarea className="in" id="costCodes" value={f.costCodes} onChange={set("costCodes")} style={{ minHeight: 120 }} />
              <div className="hint">One per line.</div>
            </div>
            {num("retentionMonths", "Keep claims for (months)", "UK GDPR storage limitation. Agree the period with the Trust's IG team.")}
          </div>
        </div>
        <aside className="card rcpt">
          <div className="top">
            <h3>Worked example · weekday 18:00–02:00</h3>
            <div className="readout">{gbp(example.amount)}</div>
            <div className="sub">With the rules on this page</div>
          </div>
          <div className="rows">
            <div className="r">
              <span>
                Standard · {example.stdHours}h × £{example.stdRate}
              </span>
              <span className="mono">{gbp(example.stdAmount)}</span>
            </div>
            <div className="r">
              <span>
                Enhanced · {example.enhHours}h × £{example.enhRate}
              </span>
              <span className="mono">{gbp(example.enhAmount)}</span>
            </div>
          </div>
          <div className="chks">
            <h3 style={{ marginBottom: 8 }}>Every change is logged</h3>
            <div className="sub">Saved changes are written to the admin log with who made them and the before and after values.</div>
          </div>
        </aside>
      </div>
    </>
  );
}
