"use client";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { submitClaim } from "@/app/actions";
import { Checks, Head } from "@/components/claims";
import { useToast } from "@/components/Toast";
import { gbp, hrs } from "@/lib/format";
import { ACTIVITIES, PRESETS, applyPreset, calculatePay, runChecks, validateClaimInput, type CheckClaim, type Settings } from "@/lib/rules";

export interface Draft {
  activity: string;
  workDate: string;
  start: string;
  end: string;
  details: string;
  costCode: string;
}

export function NewClaimForm(props: {
  initial: Draft;
  initialPreset: number;
  editing: number | null;
  correcting: number | null;
  settings: Settings;
  grade: string | null;
  userId: string;
  others: CheckClaim[];
  today: string;
}) {
  const { editing, correcting, settings: s } = props;
  const router = useRouter();
  const toast = useToast();
  const [d, setD] = useState<Draft>(props.initial);
  const [preset, setPreset] = useState(props.initialPreset);
  const [pending, start] = useTransition();
  const detailsRef = useRef<HTMLTextAreaElement>(null);

  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setPreset(-1);
    setD({ ...d, [k]: e.target.value });
  };

  const pay = calculatePay({ ...d, grade: props.grade }, s);
  const checks = d.workDate && d.start && d.end ? runChecks({ ...d, id: editing, clinicianId: props.userId }, props.others, s, props.today) : [];
  const w = pay.hours ? (pay.stdHours / pay.hours) * 100 : 0;
  const why = pay.enhReasons.map((r) => (r === "after hours" ? `after ${s.enhStart}` : r)).join(", ");
  const costCodes = s.costCodes.includes(d.costCode) ? s.costCodes : [d.costCode, ...s.costCodes];

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const problem = validateClaimInput(d, s);
    if (problem) {
      toast(problem);
      if (problem.startsWith("Add the list")) detailsRef.current?.focus();
      return;
    }
    start(async () => {
      const r = await submitClaim(d, { editing, corrects: correcting });
      if (!r.ok) return toast(r.error);
      toast(editing ? `#${r.id} resubmitted · rota team notified` : `Claim #${r.id} submitted · rota team notified`);
      router.push("/mine");
    });
  };

  return (
    <>
      <Head
        title={
          editing ? (
            <>
              Fix claim <span className="mono" style={{ color: "var(--mute)" }}>#{editing}</span>
            </>
          ) : correcting ? (
            <>
              Correct claim <span className="mono" style={{ color: "var(--mute)" }}>#{correcting}</span>
            </>
          ) : (
            "New claim"
          )
        }
        sub={
          editing
            ? "Make the change and resubmit. It goes back to the rota team."
            : correcting
              ? "Final-verified claims are locked. This sends a new claim, linked to the original, for verification."
              : "Pay and checks update as you type. The rota team is notified when you submit."
        }
        right={
          editing || correcting ? (
            <button className="btn sec" onClick={() => router.push("/mine")}>
              Cancel
            </button>
          ) : null
        }
      />
      <div className="split">
        <form className="card formc" onSubmit={onSubmit} noValidate>
          <h3>Start from a preset</h3>
          <div className="presets" style={{ marginTop: 10 }}>
            {PRESETS.map((p, i) => (
              <button
                key={p.label}
                type="button"
                className={`chip${preset === i ? " on" : ""}`}
                onClick={() => {
                  setPreset(i);
                  setD(applyPreset(d, p));
                }}
              >
                <b>{p.label}</b>
                <span>
                  {p.start}–{p.end}
                </span>
              </button>
            ))}
          </div>
          <div className="form">
            <div className="full">
              <label htmlFor="activity">Activity</label>
              <select className="in" id="activity" value={d.activity} onChange={set("activity")}>
                {ACTIVITIES.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </div>
            <div className="full">
              <label htmlFor="date">Date worked</label>
              <input className="in" type="date" id="date" value={d.workDate} onChange={set("workDate")} />
            </div>
            <div>
              <label htmlFor="start">Start</label>
              <input className="in" type="time" id="start" value={d.start} onChange={set("start")} />
            </div>
            <div>
              <label htmlFor="end">Finish</label>
              <input className="in" type="time" id="end" value={d.end} onChange={set("end")} />
              <div className="hint">Past midnight is handled</div>
            </div>
            <div className="full">
              <label htmlFor="details">List, theatre or consultant</label>
              <textarea className="in" id="details" ref={detailsRef} maxLength={500} placeholder="PSU WLI, Theatre 10, Mr Jones" value={d.details} onChange={set("details")} />
              <div className="hint">No patient names or identifiers.</div>
            </div>
            <div className="full">
              <label htmlFor="cost">Cost code</label>
              <select className="in" id="cost" value={d.costCode} onChange={set("costCode")}>
                {costCodes.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </div>
            <div className="full">
              <button className="btn" type="submit" style={{ width: "100%", height: 50, fontSize: 16 }} disabled={pending}>
                {editing ? "Resubmit claim" : correcting ? "Submit correction" : "Submit claim"}
              </button>
            </div>
          </div>
        </form>
        <aside className="card rcpt" aria-live="polite">
          <div className="top">
            <h3>You&apos;ll be paid</h3>
            <div className="readout">{gbp(pay.amount)}</div>
            <div className="sub">{hrs(pay.hours)} hours · calculated automatically</div>
            <div className="meter">
              <i style={{ width: `${w}%`, background: "var(--blue)" }} />
              <i style={{ width: `${100 - w}%`, background: "var(--teal)" }} />
            </div>
            <div className="leg">
              <span>
                <i style={{ background: "var(--blue)" }} />
                Standard {hrs(pay.stdHours)}h
              </span>
              <span>
                <i style={{ background: "var(--teal)" }} />
                Enhanced {hrs(pay.enhHours)}h
              </span>
            </div>
          </div>
          <div className="rows">
            <div className="r">
              <span>
                Standard · {hrs(pay.stdHours)}h × £{pay.stdRate || s.stdRate}
              </span>
              <span className="mono">{gbp(pay.stdAmount)}</span>
            </div>
            <div className="r">
              <span>
                Enhanced · {hrs(pay.enhHours)}h × £{pay.enhRate || s.enhRate} <span className="sub">{why}</span>
              </span>
              <span className="mono">{gbp(pay.enhAmount)}</span>
            </div>
            <div className="r">
              <b>Total</b>
              <b className="mono">{gbp(pay.amount)}</b>
            </div>
          </div>
          <div className="chks">
            <h3 style={{ marginBottom: 8 }}>Checked before it&apos;s sent</h3>
            <Checks claim={{ checks }} />
          </div>
        </aside>
      </div>
    </>
  );
}
