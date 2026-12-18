"use client";
import Link from "next/link";
import { ClaimCards, Head, useClaimPanel } from "@/components/claims";
import { Icon } from "@/components/icons";
import type { ClaimView } from "@/lib/claims";
import { gbp } from "@/lib/format";
import type { Role, Status } from "@/lib/rules";

export function MineView({ viewer, claims }: { viewer: { id: string; role: Role }; claims: ClaimView[] }) {
  const { open, panel } = useClaimPanel(claims, viewer);
  const sorted = [...claims].sort((a, b) => Number(b.status === "queried") - Number(a.status === "queried") || b.workDate.localeCompare(a.workDate));
  const t = (sts: Status[]) => claims.filter((c) => sts.includes(c.status)).reduce((s, c) => s + c.amount, 0);
  return (
    <>
      <Head
        title="My claims"
        sub={
          <>
            <span className="mono">{gbp(t(["green"]))}</span> approved · <span className="mono">{gbp(t(["red", "amber", "queried"]))}</span> in progress
          </>
        }
        right={
          <Link className="btn" href="/new">
            <Icon name="plus" />
            New claim
          </Link>
        }
      />
      <ClaimCards claims={sorted} onOpen={open} />
      <p className="foot">Red: waiting for the rota team. Amber: primary verified. Green: final verified and sent to payroll. Violet: queried, needs your edit.</p>
      {panel}
    </>
  );
}
