"use client";
import Link from "next/link";
import { Head, useClaimPanel } from "@/components/claims";
import { Icon } from "@/components/icons";
import type { ClaimView } from "@/lib/claims";
import { gbp0, niceDate } from "@/lib/format";
import { ACTIVITIES, addDays, dayOfWeek, daysBetween, queueStatus, type Role } from "@/lib/rules";

export function OverviewView({ me, viewer, claims: all, today }: { me: { name: string; title: string | null }; viewer: { id: string; role: Role }; claims: ClaimView[]; today: string }) {
  const { open, panel } = useClaimPanel(all, viewer);
  const primary = viewer.role === "primary_verifier";
  const target = queueStatus(viewer.role);
  const waiting = all.filter((c) => c.status === target).length;
  const within = (c: ClaimView, n: number) => daysBetween(c.workDate, today) <= n;
  const appr = all.filter((c) => c.status === "green" && within(c, 30)).reduce((s, c) => s + c.amount, 0);
  const open_ = all.filter((c) => c.status !== "green");
  const pend = open_.reduce((s, c) => s + c.amount, 0);
  const durs = all
    .filter((c) => c.finalAt)
    .map((c) => (new Date(c.finalAt!).getTime() - new Date(c.submittedAt).getTime()) / 864e5)
    .sort((a, b) => a - b);
  const med = durs.length ? durs[Math.floor(durs.length / 2)] : 0;
  const flagged = open_.filter((c) => !c.clean);

  const monday = addDays(today, -((dayOfWeek(today) + 6) % 7));
  const weeks = Array.from({ length: 8 }, (_, i) => {
    const s = addDays(monday, -7 * (7 - i));
    const e = addDays(s, 7);
    const cs = all.filter((c) => c.workDate >= s && c.workDate < e);
    const by = (k: string[]) => cs.filter((c) => k.includes(c.status)).reduce((a, c) => a + c.amount, 0);
    return { s, g: by(["green"]), a: by(["amber"]), r: by(["red", "queried"]) };
  });
  const mx = Math.max(1, ...weeks.map((w) => w.g + w.a + w.r));
  const acts = ACTIVITIES.map((a) => ({ a, v: all.filter((c) => c.activity === a && within(c, 60)).reduce((s, c) => s + c.amount, 0) }))
    .filter((x) => x.v)
    .sort((a, b) => b.v - a.v);
  const amx = Math.max(1, ...acts.map((x) => x.v));

  return (
    <>
      <Head
        title="Department overview"
        sub={`${me.name}${me.title ? " · " + me.title : ""}`}
        right={
          <Link className={`btn ${primary ? "amb" : "grn"}`} href="/queue">
            <Icon name="queue" />
            Verify {waiting} claim{waiting === 1 ? "" : "s"}
          </Link>
        }
      />
      <div className="kpis">
        <div className="card kpi">
          <h3>Waiting for you</h3>
          <div className="v">{waiting}</div>
          <div className="s">{primary ? "Red claims to primary verify" : "Amber claims to final verify"}</div>
        </div>
        <div className="card kpi">
          <h3>Approved · 30 days</h3>
          <div className="v">{gbp0(appr)}</div>
          <div className="s">Final verified, sent to payroll</div>
        </div>
        <div className="card kpi">
          <h3>In the pipeline</h3>
          <div className="v">{gbp0(pend)}</div>
          <div className="s">{open_.length} claims not yet green</div>
        </div>
        <div className="card kpi">
          <h3>Median time to green</h3>
          <div className="v">
            {med.toFixed(1)}
            <span style={{ fontSize: ".5em", color: "var(--mute)" }}> days</span>
          </div>
          <div className="s">From submission to final sign-off</div>
        </div>
      </div>
      <div className="grid2">
        <section className="card pad wk">
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <h2>Bank spend by week worked</h2>
            <div className="leg" style={{ margin: 0 }}>
              <span>
                <i style={{ background: "var(--green)" }} />
                Final
              </span>
              <span>
                <i style={{ background: "var(--amber)" }} />
                Primary
              </span>
              <span>
                <i style={{ background: "var(--red)" }} />
                Unverified
              </span>
            </div>
          </div>
          <div className="chart" role="img" aria-label="Weekly bank spend for the last 8 weeks, by status">
            {weeks.map((w) => {
              const t = w.g + w.a + w.r;
              return (
                <div className="col" key={w.s} title={`Week of ${niceDate(w.s)}: ${gbp0(t)}`}>
                  <div className="tv">{t ? (t >= 1000 ? "£" + (t / 1000).toFixed(1) + "k" : gbp0(t)) : ""}</div>
                  <div className="stk" style={{ height: `${(t / mx) * 100}%` }}>
                    {(
                      [
                        ["g", "var(--green)"],
                        ["a", "var(--amber)"],
                        ["r", "var(--red)"],
                      ] as const
                    ).map(([k, col]) => (w[k] ? <i key={k} style={{ height: `${(w[k] / t) * 100}%`, background: col }} /> : null))}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="xl">
            {weeks.map((w) => (
              <span key={w.s}>{niceDate(w.s).split(" ").slice(1).join(" ")}</span>
            ))}
          </div>
        </section>
        <section className="card pad">
          <h2>Spend by activity · 60 days</h2>
          <div className="hb">
            {acts.map((x) => (
              <div className="row" key={x.a}>
                <span>{x.a}</span>
                <span className="mono">{gbp0(x.v)}</span>
                <div className="tr">
                  <i style={{ width: `${(x.v / amx) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <h2 style={{ marginTop: 26 }}>Needs attention</h2>
          <div className="flags">
            {flagged.length ? (
              flagged.map((c) => (
                <button className="flagrow" key={c.id} onClick={() => open(c.id)}>
                  <span className={`sd ${c.status}`} aria-hidden="true" />
                  <div style={{ flex: 1 }}>
                    <b>{c.clinicianName}</b> <span className="sub mono">#{c.id}</span>
                    <div className="sub">{c.checks.find((x) => x.level !== "ok")?.text}</div>
                  </div>
                </button>
              ))
            ) : (
              <div className="sub">No flagged claims</div>
            )}
          </div>
        </section>
      </div>
      <p className="foot">These figures come straight from the claims database.{viewer.role === "final_verifier" ? " The payroll export lives under Verify." : ""}</p>
      {panel}
    </>
  );
}
