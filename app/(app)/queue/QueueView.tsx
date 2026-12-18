"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { verifyClaims } from "@/app/actions";
import { Head, StatusTag, useClaimPanel } from "@/components/claims";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/Toast";
import type { ClaimView } from "@/lib/claims";
import { gbp, hrs, niceDate } from "@/lib/format";
import { daysBetween, queueStatus, type Role, type Status } from "@/lib/rules";

type Filter = "all" | Status;

export function QueueView({ viewer, claims: all, today }: { viewer: { id: string; role: Role }; claims: ClaimView[]; today: string }) {
  const { open, panel } = useClaimPanel(all, viewer);
  const router = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [exporting, setExporting] = useState(false);
  const [pending, start] = useTransition();

  const primary = viewer.role === "primary_verifier";
  const target = queueStatus(viewer.role)!;
  const count = (st: Status) => all.filter((c) => c.status === st).length;
  const selectable = (c: ClaimView) => c.status === target && c.clinicianId !== viewer.id;

  let rows = all.filter((c) => (filter === "all" ? c.status !== "green" || daysBetween(c.workDate, today) <= 14 : c.status === filter));
  if (q) {
    const needle = q.toLowerCase();
    rows = rows.filter((c) => `${c.clinicianName} ${c.activity} ${c.details} ${c.id} ${c.esr ?? ""}`.toLowerCase().includes(needle));
  }
  const order: Record<Status, number> = primary ? { red: 0, queried: 1, amber: 2, green: 3 } : { amber: 0, red: 1, queried: 2, green: 3 };
  rows = [...rows].sort((a, b) => order[a.status] - order[b.status] || a.workDate.localeCompare(b.workDate));

  const eligible = all.filter((c) => sel.has(c.id) && selectable(c) && c.clean);
  const cleanT = rows.filter((c) => selectable(c) && c.clean);
  const allOn = cleanT.length > 0 && cleanT.every((c) => sel.has(c.id));
  const toggle = (id: number, on: boolean) => {
    const n = new Set(sel);
    if (on) n.add(id);
    else n.delete(id);
    setSel(n);
  };

  const bulk = () =>
    start(async () => {
      const r = await verifyClaims(eligible.map((c) => c.id));
      if (!r.ok) return toast(r.error);
      setSel(new Set());
      toast(`${r.done} claim${r.done === 1 ? "" : "s"} → ${primary ? "amber" : "green"}${r.skipped ? ` · ${r.skipped} skipped` : ""}`);
      router.refresh();
    });

  const F: [Filter, string, string, number | null][] = [
    ["all", "All", "", null],
    ["red", "Unverified", "var(--red)", count("red")],
    ["amber", "Primary", "var(--amber)", count("amber")],
    ["green", "Final", "var(--green)", count("green")],
    ["queried", "Queried", "var(--violet)", count("queried")],
  ];
  const green = all.filter((c) => c.status === "green");

  return (
    <>
      <Head
        title={primary ? "Primary verification" : "Final verification"}
        sub={`${count(target)} claim${count(target) === 1 ? "" : "s"} waiting for you · ${primary ? "red to amber" : "amber to green"}`}
        right={
          viewer.role === "final_verifier" ? (
            <button className="btn sec" onClick={() => setExporting(true)}>
              <Icon name="dl" />
              Payroll export
            </button>
          ) : null
        }
      />
      <div className="seg" role="tablist" aria-label="Filter by status">
        {F.map(([k, l, col, n]) => (
          <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
            {col && <span className="dot" style={{ background: col }} />}
            {l}
            {n !== null && <span className="n">{n}</span>}
          </button>
        ))}
      </div>
      <div className="tools">
        <div className="search">
          <Icon name="search" />
          <input className="in" type="search" placeholder="Search clinician, ESR, list or claim #" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search claims" />
        </div>
        <button className={`btn ${primary ? "amb" : "grn"}`} disabled={!eligible.length || pending} onClick={bulk}>
          {primary ? "Primary" : "Final"} verify{eligible.length ? " " + eligible.length : ""} selected
        </button>
      </div>
      <div className="tw">
        <table className="stack">
          <thead>
            <tr>
              <th style={{ width: 44 }}>
                <input
                  type="checkbox"
                  className="cb"
                  aria-label="Select all clean claims"
                  checked={allOn}
                  onChange={(e) => {
                    const n = new Set(sel);
                    cleanT.forEach((c) => (e.target.checked ? n.add(c.id) : n.delete(c.id)));
                    setSel(n);
                  }}
                />
              </th>
              <th>Status</th>
              <th>Clinician</th>
              <th>Date worked</th>
              <th>Activity</th>
              <th>Checks</th>
              <th className="n">Hours</th>
              <th className="n">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((c) => {
                const flags = c.checks.filter((x) => x.level !== "ok");
                return (
                  <tr key={c.id} className={sel.has(c.id) ? "sel" : ""} onClick={() => open(c.id)}>
                    <td className="cbx" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="cb" checked={sel.has(c.id)} disabled={!selectable(c)} onChange={(e) => toggle(c.id, e.target.checked)} aria-label={`Select claim ${c.id}`} />
                    </td>
                    <td>
                      <StatusTag status={c.status} />
                    </td>
                    <td>
                      <b>{c.clinicianName}</b>
                      <div className="sub">
                        <span className="mono">#{c.id}</span>
                        {c.grade ? ` · ${c.grade}` : ""}
                      </div>
                    </td>
                    <td className="nowrap">
                      {niceDate(c.workDate)}
                      <div className="sub mono">
                        {c.start}–{c.end}
                      </div>
                    </td>
                    <td>
                      {c.activity}
                      <div className="sub">{c.details}</div>
                    </td>
                    <td>
                      {flags.length ? (
                        flags.map((x) => (
                          <span key={x.code} className={`tag ${x.level}`}>
                            {x.short}
                          </span>
                        ))
                      ) : (
                        <span className="tag clean">Clean</span>
                      )}
                    </td>
                    <td className="n mono" data-l="Hours">
                      {hrs(c.hours)}
                    </td>
                    <td className="n mono" data-l="Amount">
                      <b>{gbp(c.amount)}</b>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={8}>
                  <div className="empty">No claims match</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="foot">Only claims that pass every check can be verified in bulk. Flagged claims are opened and checked one by one.</p>
      {panel}
      {exporting && (
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setExporting(false)}>
          <div className="box" role="dialog" aria-modal="true" aria-labelledby="extitle">
            <div className="bh">
              <h2 id="extitle">Payroll export</h2>
              <p>
                {green.length} final-verified claims · <span className="mono">{gbp(green.reduce((s, c) => s + c.amount, 0))}</span>. Downloads as a CSV in the layout agreed with ESR payroll
                support. Each export is recorded in the admin log.
              </p>
            </div>
            <div className="bb">
              <div className="sub">Columns: ESR, Name, Grade, Date, Start, End, Activity, Standard hrs, Enhanced hrs, Amount, Cost code, Final verified by, Final verified at</div>
            </div>
            <div className="bf">
              <button className="btn sec" onClick={() => setExporting(false)}>
                Close
              </button>
              <a className="btn" href="/api/export" download onClick={() => setTimeout(() => setExporting(false), 300)}>
                <Icon name="dl" />
                Download CSV
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
