"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { homeFor, requireUser } from "@/lib/auth";
import { loadClaims, loadSettings } from "@/lib/claims";
import { asUser } from "@/lib/db";
import { DEMO_PEOPLE, demoEmail } from "@/lib/demo";
import { env } from "@/lib/env";
import { Outbox } from "@/lib/notify";
import { ROLES, calculatePay, normaliseSettings, queueStatus, validateClaimInput, type ClaimInput, type Role } from "@/lib/rules";
import { createStaffUser } from "@/lib/supabase/admin";
import { supabaseServer } from "@/lib/supabase/server";

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** Turn database errors into messages people can act on, without leaking internals. */
function fail(e: unknown): { ok: false; error: string } {
  const err = e as { code?: string; message?: string; constraint_name?: string };
  if (err?.code && ["42501", "23514", "P0002", "P0001"].includes(err.code) && err.message && !/permission denied/.test(err.message)) {
    return { ok: false, error: err.message };
  }
  if (err?.constraint_name?.startsWith("two_person")) return { ok: false, error: "Two-person rule: you cannot verify this claim" };
  console.error(e);
  return { ok: false, error: "Something went wrong. Please try again." };
}

function refresh() {
  revalidatePath("/", "layout");
}

/* ------------------------------------------------------------------ */
/* Claims                                                              */
/* ------------------------------------------------------------------ */

export async function submitClaim(input: ClaimInput, opts: { editing?: number | null; corrects?: number | null } = {}): Promise<Result<{ id: number }>> {
  const me = await requireUser(["clinician"]);
  const outbox = new Outbox();
  try {
    const id = await asUser(me.id, async (tx) => {
      const settings = await loadSettings(tx);
      const problem = validateClaimInput(input, settings);
      if (problem) throw Object.assign(new Error(problem), { code: "P0001" });
      // Pay is always worked out here, from lib/rules.ts. Nothing the browser sends about pay is used.
      const pay = calculatePay({ activity: input.activity, workDate: input.workDate, start: input.start, end: input.end, grade: me.grade }, settings);
      const args = [input.activity, input.workDate, input.start, input.end, input.details.trim(), input.costCode, pay.stdHours, pay.enhHours, pay.stdRate, pay.enhRate, pay.amount] as const;

      if (opts.editing) {
        await tx`select bank.resubmit_claim(${opts.editing}::bigint, ${args[0]}::text, ${args[1]}::date, ${args[2]}::time, ${args[3]}::time, ${args[4]}::text, ${args[5]}::text, ${args[6]}::numeric, ${args[7]}::numeric, ${args[8]}::numeric, ${args[9]}::numeric, ${args[10]}::numeric)`;
        await outbox.notify(tx, { claimId: opts.editing, to: { role: "primary_verifier" }, text: `Claim #${opts.editing} resubmitted by ${me.name} after query` });
        return opts.editing;
      }
      const [r] = await tx`select bank.submit_claim(${args[0]}::text, ${args[1]}::date, ${args[2]}::time, ${args[3]}::time, ${args[4]}::text, ${args[5]}::text, ${args[6]}::numeric, ${args[7]}::numeric, ${args[8]}::numeric, ${args[9]}::numeric, ${args[10]}::numeric, ${opts.corrects ?? null}::bigint) as id`;
      const newId = Number(r.id);
      await outbox.notify(tx, { claimId: newId, to: { role: "primary_verifier" }, text: `New claim #${newId} from ${me.name} · ${input.activity}` });
      return newId;
    });
    await outbox.flush();
    refresh();
    return { ok: true, id };
  } catch (e) {
    return fail(e);
  }
}

async function verifyOne(me: Awaited<ReturnType<typeof requireUser>>, id: number, outbox: Outbox) {
  await asUser(me.id, async (tx) => {
    const [r] = await tx`select bank.verify_claim(${id}::bigint)::text as status`;
    const [c] = await tx`select clinician_id from bank.claims where id = ${id}`;
    if (r.status === "amber") {
      await outbox.notify(tx, { claimId: id, to: { role: "final_verifier" }, text: `#${id} primary verified by ${me.name} · ready for final verification` });
      await outbox.notify(tx, { claimId: id, to: { userId: c.clinician_id }, text: `Claim #${id} is amber · primary verified by ${me.name}` });
    } else {
      await outbox.notify(tx, { claimId: id, to: { userId: c.clinician_id }, text: `Claim #${id} is green · final verified and sent to payroll` });
    }
  });
}

export async function verifyClaim(id: number): Promise<Result<{ status: string }>> {
  const me = await requireUser(["primary_verifier", "final_verifier"]);
  const outbox = new Outbox();
  try {
    await verifyOne(me, id, outbox);
    await outbox.flush();
    refresh();
    return { ok: true, status: me.role === "primary_verifier" ? "amber" : "green" };
  } catch (e) {
    return fail(e);
  }
}

/** Bulk verify: only claims at your stage that pass every automatic check (re-checked here). */
export async function verifyClaims(ids: number[]): Promise<Result<{ done: number; skipped: number }>> {
  const me = await requireUser(["primary_verifier", "final_verifier"]);
  const target = queueStatus(me.role);
  try {
    const wanted = new Set(ids.map(Number));
    const eligible = await asUser(me.id, async (tx) => {
      const claims = await loadClaims(tx, await loadSettings(tx));
      return claims.filter((c) => wanted.has(c.id) && c.status === target && c.clean).map((c) => c.id);
    });
    const outbox = new Outbox();
    let done = 0;
    for (const id of eligible) {
      try {
        await verifyOne(me, id, outbox);
        done++;
      } catch {
        /* reported as skipped */
      }
    }
    await outbox.flush();
    refresh();
    return { ok: true, done, skipped: wanted.size - done };
  } catch (e) {
    return fail(e);
  }
}

export async function queryClaim(id: number, text: string): Promise<Result> {
  const me = await requireUser(["primary_verifier", "final_verifier"]);
  const t = String(text ?? "").trim().slice(0, 1000);
  if (!t) return { ok: false, error: "Say what needs checking" };
  const outbox = new Outbox();
  try {
    await asUser(me.id, async (tx) => {
      await tx`select bank.query_claim(${id}::bigint, ${t}::text)`;
      const [c] = await tx`select clinician_id from bank.claims where id = ${id}`;
      await outbox.notify(tx, { claimId: id, to: { userId: c.clinician_id }, text: `Claim #${id} was queried by ${me.name}: ${t}` });
    });
    await outbox.flush();
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function markAllRead(): Promise<Result> {
  const me = await requireUser();
  try {
    await asUser(me.id, (tx) => tx`update bank.notifications set read_at = now() where recipient_id = ${me.id} and read_at is null`);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/* ------------------------------------------------------------------ */
/* Sign-in                                                             */
/* ------------------------------------------------------------------ */

export async function sendMagicLink(_: unknown, form: FormData): Promise<{ sent?: string; error?: string }> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "Enter your work email address" };
  const sb = await supabaseServer();
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: false, emailRedirectTo: `${env.siteUrl}/auth/callback` },
  });
  // Same answer whether or not the address is registered, so the form can't be used to find staff.
  if (error && !/signups not allowed|not found|otp_disabled/i.test(error.message + (error.code ?? ""))) {
    if (/rate limit/i.test(error.message)) return { error: "Too many sign-in emails. Wait a minute and try again." };
    console.error("magic link", error.message);
  }
  return { sent: email };
}

export async function signInWithMicrosoft() {
  if (!env.azureEnabled) redirect("/login");
  const sb = await supabaseServer();
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: "azure",
    options: { scopes: "email openid profile", redirectTo: `${env.siteUrl}/auth/callback` },
  });
  if (error || !data.url) redirect("/login?error=sso");
  redirect(data.url);
}

/** Demo switcher (DEMO_MODE only): sign in as one of the fictional seeded accounts. */
export async function demoSignIn(key: string) {
  if (!env.demoMode || !DEMO_PEOPLE.some((p) => p.key === key)) redirect("/login");
  const sb = await supabaseServer();
  await sb.auth.signOut();
  const { error } = await sb.auth.signInWithPassword({ email: demoEmail(key), password: env.demoPassword });
  if (error) redirect("/login?error=demo");
  const role = DEMO_PEOPLE.find((p) => p.key === key)!.role;
  redirect(homeFor(role));
}

export async function signOut() {
  const sb = await supabaseServer();
  await sb.auth.signOut();
  redirect("/login");
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

export interface StaffForm {
  id?: string;
  email?: string;
  fullName: string;
  role: Role;
  grade: string;
  esr: string;
  title: string;
  active: boolean;
}

function checkStaff(s: StaffForm): string | null {
  if (!s.fullName?.trim()) return "Add their name";
  if (!ROLES.includes(s.role)) return "Choose a role";
  if (s.esr && !/^\d{6,12}$/.test(s.esr.trim())) return "ESR numbers are 6 to 12 digits";
  return null;
}

export async function saveStaff(s: StaffForm): Promise<Result> {
  const me = await requireUser(["admin"]);
  const problem = checkStaff(s);
  if (problem) return { ok: false, error: problem };
  try {
    let id = s.id;
    if (!id) {
      const email = String(s.email ?? "").trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Enter their work email address" };
      const u = await createStaffUser({ email, full_name: s.fullName.trim(), role: s.role, grade: s.grade || null, esr_number: s.esr || null, job_title: s.title || null });
      id = u.id;
    }
    await asUser(me.id, (tx) => tx`select bank.admin_update_profile(${id!}, ${s.fullName}, ${s.role}::bank.app_role, ${s.grade}, ${s.esr}, ${s.title}, ${s.active})`);
    refresh();
    return { ok: true };
  } catch (e) {
    const msg = (e as Error).message;
    if (/already been registered|email_exists/i.test(msg)) return { ok: false, error: "Someone with that email already has an account" };
    return fail(e);
  }
}

export async function saveSettings(raw: unknown): Promise<Result> {
  const me = await requireUser(["admin"]);
  const s = normaliseSettings(raw);
  try {
    await asUser(me.id, (tx) => tx`select bank.admin_update_settings(${tx.json(JSON.parse(JSON.stringify(s)))})`);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
