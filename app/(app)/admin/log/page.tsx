import { Head } from "@/components/claims";
import { requireUser } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { niceStamp } from "@/lib/format";

const LABEL: Record<string, string> = {
  user_created: "User added",
  user_updated: "User updated",
  settings_updated: "Pay rules changed",
  payroll_export: "Payroll exported",
  subject_access_export: "Subject access export",
};

function describe(action: string, d: Record<string, unknown> | null, target: string | null, names: Map<string, string>) {
  const who = target ? (names.get(target) ?? "") : "";
  if (!d) return who;
  if (action === "user_updated") {
    const parts = Object.entries(d)
      .filter(([, v]) => Array.isArray(v) && JSON.stringify(v[0]) !== JSON.stringify(v[1]))
      .map(([k, v]) => `${k.replace("_", " ")}: ${(v as unknown[])[0] ?? "–"} → ${(v as unknown[])[1] ?? "–"}`);
    return [who, ...parts].filter(Boolean).join(" · ");
  }
  if (action === "user_created") return `${who} · ${String(d.role).replace("_", " ")}`;
  if (action === "payroll_export") return `${d.claims} claims`;
  if (action === "settings_updated") {
    const b = (d.before ?? {}) as Record<string, unknown>;
    const a = (d.after ?? {}) as Record<string, unknown>;
    const changed = Object.keys(a).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    return changed.length ? `Changed: ${changed.join(", ")}` : "No changes";
  }
  return who;
}

export default async function AdminLogPage() {
  const me = await requireUser(["admin"]);
  const { rows, names } = await asUser(me.id, async (tx) => {
    const rows = await tx`
      select a.id, a.action, a.target, a.detail, a.recorded_at, p.full_name as actor
      from bank.admin_events a left join bank.people p on p.id = a.actor_id
      order by a.id desc limit 300`;
    const people = await tx`select id, full_name from bank.people`;
    return { rows, names: new Map(people.map((p) => [String(p.id), String(p.full_name)])) };
  });
  return (
    <>
      <Head title="Admin log" sub="Role, pay rule, export and data access activity. Entries can't be edited or deleted." />
      <div className="tw">
        <table className="stack">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((r) => (
                <tr key={r.id} style={{ cursor: "default" }}>
                  <td className="nowrap mono">{niceStamp(r.recorded_at)}</td>
                  <td data-l="Who">{r.actor ?? "System"}</td>
                  <td>
                    <b>{LABEL[r.action] ?? r.action}</b>
                  </td>
                  <td className="sub wrap">{describe(r.action, r.detail, r.target, names)}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={4}>
                  <div className="empty">Nothing logged yet</div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
