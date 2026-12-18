import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { asUser } from "@/lib/db";
import type { Role } from "@/lib/rules";
import { supabaseServer } from "@/lib/supabase/server";

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  grade: string | null;
  esr: string | null;
  title: string | null;
  provider: string;
}

export const homeFor = (role: Role) => (role === "clinician" ? "/home" : role === "admin" ? "/admin" : "/overview");

/** The signed-in user, verified with Supabase Auth on every request, with their profile. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const sb = await supabaseServer();
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user) return null;
  const rows = await asUser(user.id, (tx) => tx`select email, full_name, role::text, grade, esr_number, job_title, active from bank.profiles where id = ${user.id}`);
  const p = rows[0];
  if (!p || !p.active) return null;
  return {
    id: user.id,
    email: p.email,
    name: p.full_name,
    role: p.role as Role,
    grade: p.grade,
    esr: p.esr_number,
    title: p.job_title,
    provider: String(user.app_metadata?.provider ?? "email"),
  };
});

export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  if (roles && !roles.includes(u.role)) redirect(homeFor(u.role));
  return u;
}
