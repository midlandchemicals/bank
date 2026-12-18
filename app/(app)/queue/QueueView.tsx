"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { verifyClaims } from "@/app/actions";
import { Head, StatusTag, useClaimPanel } from "@/components/claims";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/Toast";
import type { ClaimView } from "@/lib/claims";
import { gbp, niceDate } from "@/lib/format";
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

  const F: [Filter, string, number | null][] = [
    ["all", "All", null],
    ["red", "Unverified", count("red")],
    ["amber", "Primary verified", count("amber")],
    ["green", "Final verified", count("green")],
    ["queried", "Queried", count("queried")],
  ];
  const green = all.filter((c) => c.status === "green");

  return (
    <>
      <Head
        title={primary ? "Primary verification" : "Final verification"}
        sub={`${count(target)} waiting for you`}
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
        {F.map(([k, l, n]) => (
          <button key={k} role="tab" aria-selected={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>
            {l}
            {n !== null && <span className="n">{n}</span>}
          </button>
        ))}
      </div>
      <div className="tools">
        <div className="search">
          <Icon name="search" />
          <input className="in" type="search" placeholder="Search name, ESR or claim number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search claims" />
        </div>
        <button className="btn" disabled={!eligible.length || pending} onClick={bulk} title="Only claims that pass every check can be verified together">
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
              <th>Clinician</th>
              <th>Date worked</th>
              <th>Activity</th>
              <th>Checks</th>
              <th>Status</th>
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
                      <input
                        type="checkbox"
                        className="cb"
                        checked={sel.has(c.id)}
                        disabled={!selectable(c) || !c.clean}
                        title={selectable(c) && !c.clean ? "Flagged: open the claim to check it" : undefined}
                        onChange={(e) => toggle(c.id, e.target.checked)}
                        aria-label={`Select claim ${c.id}`}
                      />
                    </td>
                    <td>
                      {c.clinicianName} <span className="sub mono">#{c.id}</span>
                    </td>
                    <td className="nowrap">
                      {niceDate(c.workDate)}{" "}
                      <span className="sub mono">
                        {c.start}–{c.end}
                      </span>
                    </td>
                    <td>{c.activity}</td>
                    <td>
                      {flags.length ? (
                        <span className={`flag ${flags.some((x) => x.level === "bad") ? "bad" : ""}`}>
                          {flags[0].short}
                          {flags.length > 1 ? ` +${flags.length - 1}` : ""}
                        </span>
                      ) : (
                        <span className="sub">–</span>
                      )}
                    </td>
                    <td>
                      <StatusTag status={c.status} />
                    </td>
                    <td className="n mono">{gbp(c.amount)}</td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7}>
                  <div className="empty">No claims match</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {panel}
      {exporting && (
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setExporting(false)}>
          <div className="box" role="dialog" aria-modal="true" aria-labelledby="extitle">
            <div className="bh">
              <h2 id="extitle">Payroll export</h2>
              <p>
                {green.length} final-verified claims, <span className="mono">{gbp(green.reduce((s, c) => s + c.amount, 0))}</span>. Downloads as a CSV for ESR payroll. Each export is recorded.
              </p>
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
