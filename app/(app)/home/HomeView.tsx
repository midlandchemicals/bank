"use client";
import Link from "next/link";
import { ClaimCards, Head, useClaimPanel } from "@/components/claims";
import { Icon } from "@/components/icons";
import type { ClaimView } from "@/lib/claims";
import { gbp, gbp0 } from "@/lib/format";
import { PRESETS, daysBetween, type Role, type Status } from "@/lib/rules";

export function HomeView({
  me,
  viewer,
  claims,
  today,
  rates,
}: {
  me: { name: string; grade: string | null; esr: string | null; how: string };
  viewer: { id: string; role: Role };
  claims: ClaimView[];
  today: string;
  rates: { std: number; enh: number; from: string; weekend: boolean };
}) {
  const { open, panel } = useClaimPanel(claims, viewer);
  const sum = (f: (c: ClaimView) => boolean) => claims.filter(f).reduce((s, c) => s + c.amount, 0);
  const appr = sum((c) => c.status === "green" && daysBetween(c.workDate, today) <= 30);
  const prog = sum((c) => c.status !== "green");
  const lights: [string, string, Status[], string][] = [
    ["red", "Awaiting verification", ["red", "queried"], "var(--red)"],
    ["amber", "Primary verified", ["amber"], "var(--amber)"],
    ["green", "Final verified", ["green"], "var(--green)"],
  ];
  const recent = [...claims].sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).slice(0, 4);

  return (
    <>
      <Head
        title={me.name}
        sub={
          <>
            {me.grade}
            {me.esr && (
              <>
                {" "}
                · ESR <span className="mono">{me.esr}</span>
              </>
            )}{" "}
            · {me.how}
          </>
        }
        right={
          <Link className="btn" href="/new">
            <Icon name="plus" />
            New claim
          </Link>
        }
      />
      <section className="card hero">
        <h3>Approved for payment · last 30 days</h3>
        <div className="readout">{gbp(appr)}</div>
        <div className="meta">
          <span>
            In progress <b>{gbp(prog)}</b>
          </span>
          <span>
            Claims <b>{claims.length}</b>
          </span>
        </div>
      </section>
      <div className="lights">
        {lights.map(([k, l, sts, col]) => (
          <Link key={k} className="card light" href="/mine">
            <span className="orb" style={{ background: col }} />
            <div>
              <div className="n">{claims.filter((c) => sts.includes(c.status)).length}</div>
              <div className="l">{l}</div>
            </div>
            <span className="v">{gbp0(sum((c) => sts.includes(c.status)))}</span>
          </Link>
        ))}
      </div>
      <section className="sect">
        <div className="hd">
          <h2>Quick claim</h2>
          <span className="sub">One tap fills the form</span>
        </div>
        <div className="presets">
          {PRESETS.map((p, i) => (
            <Link key={p.label} className="chip" href={`/new?preset=${i}`}>
              <b>{p.label}</b>
              <span>
                {p.start}–{p.end}
              </span>
            </Link>
          ))}
        </div>
      </section>
      <section className="sect">
        <div className="hd">
          <h2>Recent claims</h2>
          <Link className="btn sec" href="/mine">
            View all
          </Link>
        </div>
        <ClaimCards claims={recent} onOpen={open} />
      </section>
      <p className="foot">
        Sample clinicians and claims only. Current rates: £{rates.std}/hr standard, £{rates.enh}/hr after {rates.from}
        {rates.weekend ? " and at weekends" : ""}.
      </p>
      {panel}
    </>
  );
}
