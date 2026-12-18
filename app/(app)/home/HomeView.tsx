"use client";
import Link from "next/link";
import { ClaimCards, Head, useClaimPanel } from "@/components/claims";
import { Icon } from "@/components/icons";
import type { ClaimView } from "@/lib/claims";
import { gbp } from "@/lib/format";
import { PRESETS, daysBetween, type Role, type Status } from "@/lib/rules";

export function HomeView({
  me,
  viewer,
  claims,
  today,
}: {
  me: { name: string; grade: string | null; esr: string | null };
  viewer: { id: string; role: Role };
  claims: ClaimView[];
  today: string;
}) {
  const { open, panel } = useClaimPanel(claims, viewer);
  const sum = (f: (c: ClaimView) => boolean) => claims.filter(f).reduce((s, c) => s + c.amount, 0);
  const appr = sum((c) => c.status === "green" && daysBetween(c.workDate, today) <= 30);
  const prog = sum((c) => c.status !== "green");
  const count = (sts: Status[]) => claims.filter((c) => sts.includes(c.status)).length;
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
                {me.grade ? " · " : ""}ESR <span className="mono">{me.esr}</span>
              </>
            )}
          </>
        }
        right={
          <Link className="btn" href="/new">
            <Icon name="plus" />
            New claim
          </Link>
        }
      />
      <section className="card">
        <div className="stats">
          <div className="stat">
            <h3>Approved for payment · last 30 days</h3>
            <div className="v">{gbp(appr)}</div>
          </div>
          <div className="stat">
            <h3>In progress</h3>
            <div className="v">{gbp(prog)}</div>
          </div>
        </div>
        <Link className="counts" href="/mine">
          <span>
            <span className="sd red" />
            <b>{count(["red"])}</b> awaiting verification
          </span>
          <span>
            <span className="sd amber" />
            <b>{count(["amber"])}</b> primary verified
          </span>
          <span>
            <span className="sd green" />
            <b>{count(["green"])}</b> final verified
          </span>
          {count(["queried"]) > 0 && (
            <span>
              <span className="sd queried" />
              <b>{count(["queried"])}</b> queried
            </span>
          )}
        </Link>
      </section>
      <section className="sect">
        <div className="hd">
          <h2>Quick claim</h2>
        </div>
        <div className="presets">
          {PRESETS.map((p, i) => (
            <Link key={p.label} className="chip" href={`/new?preset=${i}`}>
              {p.label}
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
          <Link className="link" href="/mine">
            View all
          </Link>
        </div>
        <ClaimCards claims={recent} onOpen={open} />
      </section>
      {panel}
    </>
  );
}
