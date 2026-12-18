import "server-only";
import { env } from "@/lib/env";

/** Supabase Auth admin API (service role). Server-only; used for inviting staff. */
async function call(path: string, init: RequestInit) {
  const res = await fetch(`${env.supabaseUrl}/auth/v1/${path}`, {
    ...init,
    cache: "no-store",
    headers: { apikey: env.serviceRoleKey, Authorization: `Bearer ${env.serviceRoleKey}`, "Content-Type": "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.msg || body.message || `Auth error ${res.status}`);
  return body;
}

export interface NewStaff {
  email: string;
  full_name: string;
  role: string;
  grade?: string | null;
  esr_number?: string | null;
  job_title?: string | null;
}

/** Create the auth user. The database trigger makes their profile from app_metadata. */
export async function createStaffUser(s: NewStaff): Promise<{ id: string }> {
  return call("admin/users", {
    method: "POST",
    body: JSON.stringify({ email: s.email, email_confirm: true, app_metadata: { ...s } }),
  });
}
