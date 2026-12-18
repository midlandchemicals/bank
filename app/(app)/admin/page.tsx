import { requireUser } from "@/lib/auth";
import { asUser } from "@/lib/db";
import type { Role } from "@/lib/rules";
import { UsersView, type Staff } from "./UsersView";

export default async function AdminUsersPage() {
  const me = await requireUser(["admin"]);
  const rows = await asUser(me.id, (tx) => tx`select id, email, full_name, role::text, grade, esr_number, job_title, active from bank.profiles order by active desc, role, full_name`);
  const staff: Staff[] = rows.map((r) => ({
    id: r.id,
    email: r.email,
    fullName: r.full_name,
    role: r.role as Role,
    grade: r.grade ?? "",
    esr: r.esr_number ?? "",
    title: r.job_title ?? "",
    active: r.active,
  }));
  return <UsersView staff={staff} meId={me.id} />;
}
