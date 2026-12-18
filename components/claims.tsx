"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { queryClaim, verifyClaim } from "@/app/actions";
import { gbp, hrs, niceDate, niceStamp } from "@/lib/format";
import type { ClaimView } from "@/lib/claims";
import { STATUS_LABEL, canQuery, verifyTarget, type Role, type Status } from "@/lib/rules";
import { useToast } from "./Toast";

export function Head({ title, sub, right }: { title: React.ReactNode; sub: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="head">
      <div>
        <h1>{title}</h1>
        <p>{sub}</p>
      </div>
      <div className="right">{right}</div>
    </div>
  );
}

export function StatusTag({ status }: { status: Status }) {
  return (
    <span className={`st ${status}`}>
      <span className="sd" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function ClaimCards({ claims, onOpen }: { claims: ClaimView[]; onOpen: (id: number) => void }) {
  if (!claims.length) return <div className="card empty">No claims yet</div>;
  return (
    <div className="card cl">
      {claims.map((c) => (
        <button key={c.id} className="ci" onClick={() => onOpen(c.id)}>
          <div>
            <div className="when">{niceDate(c.workDate)}</div>
            <div className="sub mono">
              {c.start}–{c.end}
            </div>
          </div>
          <div>
            {c.activity} <span className="sub">#{c.id}</span>
          </div>
          {c.status === "queried" ? (
            <span className="st queried">
              <span className="sd" />
              Queried: fix and resubmit
            </span>
          ) : (
            <StatusTag status={c.status} />
          )}
          <div className="amt">{gbp(c.amount)}</div>
        </button>
      ))}
    </div>
  );
}

export function Checks({ claim }: { claim: Pick<ClaimView, "checks"> }) {
  const flags = claim.checks.filter((k) => k.level !== "ok");
  if (!flags.length)
    return claim.checks.length ? (
      <div className="chk ok">
        <span className="d" />
        <span>All checks passed</span>
      </div>
    ) : null;
  return (
    <>
      {flags.map((k) => (
        <div key={k.code} className={`chk ${k.level}`}>
          <span className="d" />
          <span>{k.text}</span>
        </div>
      ))}
    </>
  );
}

const WAITING: Record<Status, string> = {
  red: "Waiting for primary verification by the rota team.",
  amber: "Primary verified. Waiting for final verification.",
  green: "Fully verified and included in the payroll export.",
  queried: "Returned to the clinician to correct and resubmit.",
};

/** Hook for pages that open the claim side panel. */
export function useClaimPanel(claims: ClaimView[], viewer: { id: string; role: Role }) {
  const [openId, setOpenId] = useState<number | null>(null);
  const claim = openId == null ? null : (claims.find((c) => c.id === openId) ?? null);
  const panel = claim ? <ClaimPanel claim={claim} viewer={viewer} onClose={() => setOpenId(null)} /> : null;
  return { open: setOpenId, panel };
}

export function ClaimPanel({ claim: c, viewer, onClose }: { claim: ClaimView; viewer: { id: string; role: Role }; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [pending, start] = useTransition();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !asking && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [asking, onClose]);

  const isClin = viewer.role === "clinician";
  const target = verifyTarget(viewer, { status: c.status, clinicianId: c.clinicianId, primaryBy: c.primaryById });

  const verify = () =>
    start(async () => {
      const r = await verifyClaim(c.id);
      if (!r.ok) return toast(r.error);
      toast(`Claim #${c.id} ${r.status === "green" ? "fully verified. Clinician notified" : "primary verified. Sent for final verification"}`);
      router.refresh();
    });

  let footer: React.ReactNode = null;
  if (!isClin) {
    if (target) {
      footer = (
        <>
          <button className="btn" style={{ flex: 1 }} onClick={verify} disabled={pending}>
            {target === "amber" ? "Confirm primary verification" : "Confirm final verification"}
          </button>
          {canQuery(viewer, { status: c.status, clinicianId: c.clinicianId }) && (
            <button className="btn sec" onClick={() => setAsking(true)} disabled={pending}>
              Query
            </button>
          )}
        </>
      );
    } else if (c.status === "amber" && viewer.role === "final_verifier" && c.primaryById === viewer.id) {
      footer = <span className="sub">You gave primary verification, so final verification must come from someone else.</span>;
    } else if (c.clinicianId === viewer.id) {
      footer = <span className="sub">This is your own claim, so someone else must verify it.</span>;
    } else {
      footer = <span className="sub">{WAITING[c.status]}</span>;
    }
  } else if (c.status === "queried") {
    footer = (
      <button className="btn" style={{ flex: 1 }} onClick={() => router.push(`/new?edit=${c.id}`)}>
        Fix and resubmit
      </button>
    );
  } else if (c.status === "green") {
    footer = (
      <>
        <span className="sub" style={{ flex: "1 1 200px" }}>
          Final verified and locked.
        </span>
        <button className="btn sec" onClick={() => router.push(`/new?correct=${c.id}`)}>
          Submit a correction
        </button>
      </>
    );
  }

  return (
    <>
      <div className="sheet" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <div className="pane" role="dialog" aria-modal="true" aria-label="Claim details">
          <div className="ph">
            <div>
              <div className="sub mono">Claim #{c.id}</div>
              <h2>{c.activity}</h2>
              <StatusTag status={c.status} />
            </div>
            <button className="x" onClick={onClose} aria-label="Close" ref={closeRef}>
              ×
            </button>
          </div>
          <div className="pb">
            {c.status === "queried" && c.queryText && (
              <div className="qbox">
                <b>Query from {c.queryBy}</b>
                <div>{c.queryText}</div>
              </div>
            )}
            <dl className="dl">
              <dt>Clinician</dt>
              <dd>
                {c.clinicianName}
                {c.grade ? ` · ${c.grade}` : ""}
              </dd>
              <dt>ESR</dt>
              <dd className="mono">{c.esr ?? "–"}</dd>
              <dt>Worked</dt>
              <dd>
                {niceDate(c.workDate)} ·{" "}
                <span className="mono">
                  {c.start}–{c.end}
                </span>
              </dd>
              <dt>Details</dt>
              <dd>{c.details}</dd>
              <dt>Cost code</dt>
              <dd>{c.costCode}</dd>
              <dt>Primary</dt>
              <dd>{c.primaryBy ?? <span className="sub">Pending</span>}</dd>
              <dt>Final</dt>
              <dd>{c.finalBy ?? <span className="sub">Pending</span>}</dd>
              {c.correctsClaimId && (
                <>
                  <dt>Corrects</dt>
                  <dd>Claim #{c.correctsClaimId}</dd>
                </>
              )}
            </dl>
            <div>
              <h3>Pay</h3>
              {c.stdHours > 0 && (
                <div className="r">
                  <span>
                    Standard · {hrs(c.stdHours)}h × £{c.stdRate}
                  </span>
                  <span className="mono">{gbp(c.stdAmount)}</span>
                </div>
              )}
              {c.enhHours > 0 && (
                <div className="r">
                  <span>
                    Enhanced · {hrs(c.enhHours)}h × £{c.enhRate}
                  </span>
                  <span className="mono">{gbp(c.enhAmount)}</span>
                </div>
              )}
              <div className="r">
                <b>Total</b>
                <b className="mono">{gbp(c.amount)}</b>
              </div>
            </div>
            <div>
              <h3>Checks</h3>
              <Checks claim={c} />
            </div>
            <div>
              <h3>Audit trail</h3>
              <div className="tlog">
                {c.events
                  .slice()
                  .reverse()
                  .map((l, i) => (
                    <div key={i}>
                      {l.text}
                      <small>
                        {l.by} · <span className="mono">{niceStamp(l.at)}</span>
                      </small>
                    </div>
                  ))}
              </div>
            </div>
          </div>
          {footer && <div className="pf">{footer}</div>}
        </div>
      </div>
      {asking && <QueryModal claim={c} onClose={() => setAsking(false)} />}
    </>
  );
}

function QueryModal({ claim: c, onClose }: { claim: ClaimView; onClose: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const send = () => {
    if (!text.trim()) {
      ref.current?.focus();
      return;
    }
    start(async () => {
      const r = await queryClaim(c.id, text);
      if (!r.ok) return setError(r.error);
      onClose();
      toast(`#${c.id} returned to ${c.clinicianName}`);
      router.refresh();
    });
  };

  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box" role="dialog" aria-modal="true" aria-labelledby="qtitle">
        <div className="bh">
          <h2 id="qtitle">
            Query claim <span className="mono">#{c.id}</span>
          </h2>
          <p>{c.clinicianName} will be asked to fix and resubmit it.</p>
        </div>
        <div className="bb">
          <label htmlFor="qtext" className="lbl2">
            What needs checking?
          </label>
          <textarea
            className="in"
            id="qtext"
            ref={ref}
            value={text}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            placeholder="Finish time doesn't match the theatre log"
            style={{ fontSize: 15, minHeight: 120 }}
          />
          {error && <div className="err">{error}</div>}
        </div>
        <div className="bf">
          <button className="btn sec" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" onClick={send} disabled={pending}>
            Send query
          </button>
        </div>
      </div>
    </div>
  );
}
