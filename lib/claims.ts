import "server-only";
import type { Tx } from "@/lib/db";
import { isClean, normaliseSettings, runChecks, ukDate, type Check, type CheckClaim, type Settings, type Status } from "@/lib/rules";

export interface ClaimEvent {
  text: string;
  by: string;
  at: string;
}

/** A claim as the screens need it. Plain data, safe to pass to client components. */
export interface ClaimView {
  id: number;
  clinicianId: string;
  clinicianName: string;
  grade: string | null;
  esr: string | null;
  activity: string;
  workDate: string;
  start: string;
  end: string;
  details: string;
  costCode: string;
  status: Status;
  stdHours: number;
  enhHours: number;
  hours: number;
  stdRate: number;
  enhRate: number;
  stdAmount: number;
  enhAmount: number;
  amount: number;
  submittedAt: string;
  primaryById: string | null;
  primaryBy: string | null;
  primaryAt: string | null;
  finalBy: string | null;
  finalAt: string | null;
  queryText: string | null;
  queryBy: string | null;
  queryAt: string | null;
  correctsClaimId: number | null;
  checks: Check[];
  clean: boolean;
  events: ClaimEvent[];
}

export async function loadSettings(tx: Tx): Promise<Settings> {
  const rows = await tx`select data from bank.settings`;
  return normaliseSettings(rows[0]?.data);
}

const EVENT_TEXT: Record<string, (note: string | null) => string> = {
  submitted: (n) => (n ? `Claim submitted · ${n}` : "Claim submitted"),
  primary_verified: () => "Primary verification",
  final_verified: () => "Final verification · clinician notified",
  queried: (n) => `Queried: ${n ?? ""}`,
  resubmitted: () => "Edited and resubmitted",
};

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));

/**
 * Load every claim the signed-in user may see (RLS decides), with names,
 * audit trail and automatic checks. Checks compare each claim with the same
 * clinician's other claims.
 */
export async function loadClaims(tx: Tx, settings: Settings): Promise<ClaimView[]> {
  const rows = await tx`
    select c.*, c.status::text as status,
           coalesce(p.full_name, pc.full_name) as clinician_name, p.grade, p.esr_number,
           pp.full_name as primary_name, pf.full_name as final_name, pq.full_name as query_name
    from bank.claims c
    left join bank.profiles p on p.id = c.clinician_id
    left join bank.people pc on pc.id = c.clinician_id
    left join bank.people pp on pp.id = c.primary_by
    left join bank.people pf on pf.id = c.final_by
    left join bank.people pq on pq.id = c.query_by
    order by c.submitted_at desc`;

  const ids = rows.map((r) => r.id);
  const events = ids.length
    ? await tx`
        select e.claim_id, e.action, e.note, e.at, pe.full_name
        from bank.claim_events e join bank.people pe on pe.id = e.actor_id
        where e.claim_id = any(${ids}::bigint[])
        order by e.at, e.id`
    : [];
  const byClaim = new Map<string, ClaimEvent[]>();
  for (const e of events) {
    const k = String(e.claim_id);
    if (!byClaim.has(k)) byClaim.set(k, []);
    byClaim.get(k)!.push({ text: EVENT_TEXT[e.action]?.(e.note) ?? e.action, by: e.full_name, at: iso(e.at)! });
  }

  const today = ukDate(new Date());
  const forChecks: CheckClaim[] = rows.map((r) => ({
    id: Number(r.id),
    clinicianId: r.clinician_id,
    activity: r.activity,
    workDate: r.work_date,
    start: r.start_time.slice(0, 5),
    end: r.end_time.slice(0, 5),
    submittedDate: ukDate(new Date(r.submitted_at)),
  }));

  return rows.map((r, i) => {
    const checks = runChecks(forChecks[i], forChecks, settings, today);
    const stdHours = Number(r.std_hours);
    const enhHours = Number(r.enh_hours);
    const stdRate = Number(r.std_rate);
    const enhRate = Number(r.enh_rate);
    const amount = Number(r.amount);
    const stdAmount = Math.round(stdHours * stdRate * 100) / 100;
    return {
      id: Number(r.id),
      clinicianId: r.clinician_id,
      clinicianName: r.clinician_name ?? "Unknown",
      grade: r.grade ?? null,
      esr: r.esr_number ?? null,
      activity: r.activity,
      workDate: r.work_date,
      start: r.start_time.slice(0, 5),
      end: r.end_time.slice(0, 5),
      details: r.details,
      costCode: r.cost_code,
      status: r.status as Status,
      stdHours,
      enhHours,
      hours: Math.round((stdHours + enhHours) * 100) / 100,
      stdRate,
      enhRate,
      stdAmount,
      enhAmount: Math.round((amount - stdAmount) * 100) / 100,
      amount,
      submittedAt: iso(r.submitted_at)!,
      primaryById: r.primary_by,
      primaryBy: r.primary_name ?? null,
      primaryAt: iso(r.primary_at),
      finalBy: r.final_name ?? null,
      finalAt: iso(r.final_at),
      queryText: r.query_text,
      queryBy: r.query_name ?? null,
      queryAt: iso(r.query_at),
      correctsClaimId: r.corrects_claim_id == null ? null : Number(r.corrects_claim_id),
      checks,
      clean: isClean(checks),
      events: byClaim.get(String(r.id)) ?? [],
    };
  });
}

export interface Notice {
  id: number;
  claimId: number | null;
  text: string;
  read: boolean;
  at: string;
}

export async function loadInbox(tx: Tx): Promise<Notice[]> {
  const rows = await tx`select id, claim_id, text, read_at, created_at from bank.notifications order by created_at desc, id desc limit 200`;
  return rows.map((r) => ({ id: Number(r.id), claimId: r.claim_id == null ? null : Number(r.claim_id), text: r.text, read: !!r.read_at, at: iso(r.created_at)! }));
}

/** Counts for the nav badges */
export async function loadBadges(tx: Tx, userId: string) {
  const [r] = await tx`
    select
      (select count(*)::int from bank.notifications where recipient_id = ${userId} and read_at is null) as unread,
      (select count(*)::int from bank.claims where clinician_id = ${userId} and status = 'queried') as queried,
      (select count(*)::int from bank.claims where status = 'red') as red,
      (select count(*)::int from bank.claims where status = 'amber') as amber`;
  return r as { unread: number; queried: number; red: number; amber: number };
}
