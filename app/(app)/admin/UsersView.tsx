"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveStaff, type StaffForm } from "@/app/actions";
import { Head } from "@/components/claims";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/Toast";
import { ROLES, ROLE_LABEL, type Role } from "@/lib/rules";

export interface Staff extends StaffForm {
  id: string;
  email: string;
}

const BLANK: StaffForm = { email: "", fullName: "", role: "clinician", grade: "", esr: "", title: "", active: true };

export function UsersView({ staff, meId }: { staff: Staff[]; meId: string }) {
  const [editing, setEditing] = useState<StaffForm | null>(null);
  const [q, setQ] = useState("");
  const rows = staff.filter((s) => `${s.fullName} ${s.email} ${s.esr} ${s.grade}`.toLowerCase().includes(q.toLowerCase()));
  const n = (r: Role) => staff.filter((s) => s.role === r && s.active).length;
  return (
    <>
      <Head
        title="Users and roles"
        sub={`${n("clinician")} clinicians · ${n("primary_verifier")} primary · ${n("final_verifier")} final verifiers · ${n("admin")} admin`}
        right={
          <button className="btn" onClick={() => setEditing({ ...BLANK })}>
            <Icon name="plus" />
            Add user
          </button>
        }
      />
      <div className="tools" style={{ marginTop: 0 }}>
        <div className="search">
          <Icon name="search" />
          <input className="in" type="search" placeholder="Search name, email, ESR or grade" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search users" />
        </div>
      </div>
      <div className="tw">
        <table className="stack">
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Grade</th>
              <th>ESR</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} onClick={() => setEditing(s)}>
                <td>
                  <b>{s.fullName}</b>
                  <div className="sub">{s.email}</div>
                </td>
                <td data-l="Role">{ROLE_LABEL[s.role]}</td>
                <td data-l="Grade">{s.grade || s.title || "–"}</td>
                <td className="mono" data-l="ESR">
                  {s.esr || "–"}
                </td>
                <td>
                  {s.active ? (
                    <span className="st">
                      <span className="sd green" />
                      Active
                    </span>
                  ) : (
                    <span className="st sub">
                      <span className="sd" style={{ background: "var(--line2)" }} />
                      Deactivated
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="foot">Users are deactivated, never deleted, so the audit trail stays complete.</p>
      {editing && <StaffModal initial={editing} isMe={editing.id === meId} onClose={() => setEditing(null)} />}
    </>
  );
}

function StaffModal({ initial, isMe, onClose }: { initial: StaffForm; isMe: boolean; onClose: () => void }) {
  const [f, setF] = useState<StaffForm>(initial);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const isNew = !initial.id;
  const set = (k: keyof StaffForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value });
  const save = () =>
    start(async () => {
      const r = await saveStaff(f);
      if (!r.ok) return setError(r.error);
      toast(isNew ? `${f.fullName} added` : `${f.fullName} updated`);
      onClose();
      router.refresh();
    });
  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="box" role="dialog" aria-modal="true" aria-labelledby="stitle">
        <div className="bh">
          <h2 id="stitle">{isNew ? "Add user" : f.fullName}</h2>
          <p>{isNew ? "They can sign in as soon as they're added." : initial.email}</p>
        </div>
        <div className="bb">
          <div className="form" style={{ marginTop: 0 }}>
            {isNew && (
              <div className="full">
                <label htmlFor="s-email">Work email</label>
                <input className="in" id="s-email" type="email" value={f.email} onChange={set("email")} placeholder="name@nhs.net" />
              </div>
            )}
            <div className="full">
              <label htmlFor="s-name">Full name</label>
              <input className="in" id="s-name" value={f.fullName} onChange={set("fullName")} placeholder="Dr Jane Smith" />
            </div>
            <div className="full">
              <label htmlFor="s-role">Role</label>
              <select className="in" id="s-role" value={f.role} onChange={set("role")} disabled={isMe}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="s-grade">Grade</label>
              <input className="in" id="s-grade" value={f.grade} onChange={set("grade")} placeholder="Consultant, SAS, ST6…" />
            </div>
            <div>
              <label htmlFor="s-esr">ESR number</label>
              <input className="in" id="s-esr" inputMode="numeric" value={f.esr} onChange={set("esr")} />
            </div>
            <div className="full">
              <label htmlFor="s-title">Job title</label>
              <input className="in" id="s-title" value={f.title} onChange={set("title")} placeholder="Rota coordinator" />
            </div>
            {!isNew && !isMe && (
              <label className="toggle full">
                <input type="checkbox" checked={f.active} onChange={set("active")} /> Active (can sign in)
              </label>
            )}
          </div>
          {error && <div className="err">{error}</div>}
        </div>
        <div className="bf">
          {!isNew && (
            <a className="btn sec" href={`/api/my-data?user=${initial.id}`} style={{ marginRight: "auto" }}>
              Subject access export
            </a>
          )}
          <button className="btn sec" onClick={onClose}>
            Cancel
          </button>
          <button className="btn" onClick={save} disabled={pending}>
            {isNew ? "Add user" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
