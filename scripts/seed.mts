/**
 * Seed demo users and sample claims (sample data only: no real staff).
 *
 *   SUPABASE_URL=...  SUPABASE_SERVICE_ROLE_KEY=...  DEMO_PASSWORD=...  \
 *   SUPABASE_PROJECT_REF=... (Management API)  or  DATABASE_OWNER_URL=... (direct)  npm run seed
 *
 * Users are created through the Supabase Auth admin API, so a profile is made
 * for each by the database trigger. Claims are written with the table owner
 * connection and walked through their real status transitions, so the
 * workflow guard checks every step and the audit trail is produced by the
 * trigger, back-dated to when each step happened in the story.
 *
 * Sample dates are written for 23 Nov 2026 and moved forward in whole weeks,
 * as in the prototype, so weekdays and "recent" still make sense later.
 * Refuses to run if claims already exist (claims can never be deleted).
 */
import { connectExec, lit, type Exec } from "./dbexec.mts";
import { DEMO_PEOPLE, type DemoPerson } from "../lib/demo.ts";
import { calculatePay, DEFAULT_SETTINGS, PRESETS, ukDate, addDays, dayOfWeek, daysBetween } from "../lib/rules.ts";

const env = (k: string, fallback?: string) => {
  const v = process.env[k] ?? fallback;
  if (!v) throw new Error(`Set ${k}`);
  return v;
};
const SUPABASE_URL = env("SUPABASE_URL").replace(/\/$/, "");
const SERVICE_KEY = env("SUPABASE_SERVICE_ROLE_KEY");
const DEMO_PASSWORD = env("DEMO_PASSWORD");
const DOMAIN = process.env.SEED_EMAIL_DOMAIN ?? "example.com";

type Seat = DemoPerson;
const PEOPLE = DEMO_PEOPLE;

async function authAdmin(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/${path}`, {
    ...init,
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Auth admin ${path}: ${res.status} ${JSON.stringify(body)}`);
  return body;
}

async function ensureUser(p: Seat, db: Exec): Promise<string> {
  const email = `${p.key}@${DOMAIN}`;
  const found = await db.run(`select id from bank.profiles where email = ${lit(email)}`);
  if (found.length) return String(found[0].id);
  const u = await authAdmin("users", {
    method: "POST",
    body: JSON.stringify({
      email,
      password: DEMO_PASSWORD,
      email_confirm: true,
      app_metadata: { role: p.role, full_name: p.name, grade: p.grade ?? null, esr_number: p.esr ?? null, job_title: p.title ?? null },
    }),
  });
  return u.id;
}

/* ---------- sample claims (ported from the prototype's seed) ---------- */
type Story = {
  id: number;
  who: string;
  activity: string;
  date: string;
  start: string;
  end: string;
  details: string;
  cost: string;
  submitted: string;
  pv?: string;
  fv?: string;
  query?: { at: string; text: string };
};

function stories(): Story[] {
  const base = "2026-11-23";
  const off = Math.max(0, Math.floor(daysBetween(base, ukDate(new Date())) / 7)) * 7;
  const sh = (s: string) => addDays(s.slice(0, 10), off) + s.slice(10);
  const docs = PEOPLE.filter((p) => p.role === "clinician");
  const list: Story[] = [];
  let r = 7;
  let id = 4060;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const lists = ["Ortho list", "General surgery", "Gynae WLI", "Endoscopy", "Urology list", "Duty session"];
  for (let back = 56; back >= 8; back--) {
    const ds = addDays(base, -back);
    const dow = dayOfWeek(ds);
    if (rnd() < 0.45) continue;
    const doc = docs[Math.floor(rnd() * docs.length)];
    const pick = dow === 0 || dow === 6 ? PRESETS[5] : PRESETS[Math.floor(rnd() * 5)];
    const s1 = addDays(ds, 1) + "T0" + (7 + Math.floor(rnd() * 3)) + ":1" + Math.floor(rnd() * 6);
    const p1 = addDays(ds, 2) + "T10:0" + Math.floor(rnd() * 9);
    const f1 = addDays(ds, 2 + Math.floor(rnd() * 3)) + "T15:2" + Math.floor(rnd() * 9);
    list.push({
      id: id++,
      who: doc.key,
      activity: pick.activity,
      date: ds,
      start: pick.start,
      end: pick.end,
      details: lists[Math.floor(rnd() * 6)],
      cost: pick.activity === "Weekday extra session" ? "Core anaesthetics" : "Waiting list specific",
      submitted: s1,
      pv: p1,
      fv: f1,
    });
  }
  const C = (id: number, who: string, activity: string, date: string, start: string, end: string, details: string, cost: string, submitted: string, extra: Partial<Story> = {}): Story =>
    ({ id, who, activity, date, start, end, details, cost, submitted, ...extra });
  list.push(
    C(4101, "maya.patel", "Weekday extra session", "2026-11-03", "08:00", "13:00", "Duty am session", "Core anaesthetics", "2026-11-03T14:10", { pv: "2026-11-04T09:02", fv: "2026-11-05T16:40" }),
    C(4103, "ben.carter", "Weekday extra session", "2026-11-18", "08:00", "18:00", "Doing a VA shift", "Core anaesthetics", "2026-11-18T19:20", { pv: "2026-11-19T08:30", fv: "2026-11-20T12:05" }),
    C(4104, "aisha.bello", "Weekday extra session", "2026-11-19", "08:00", "13:00", "DXT", "Core anaesthetics", "2026-11-19T12:40"),
    C(4105, "maya.patel", "Weekday evening session", "2026-11-18", "18:00", "02:00", "Lap evening, extended to 02:00", "Waiting list specific", "2026-11-19T04:12", { pv: "2026-11-20T10:15" }),
    C(4106, "owen.price", "Weekday evening session", "2026-11-19", "17:00", "20:00", "Lap evening", "Waiting list specific", "2026-11-19T06:55", { pv: "2026-11-20T10:16" }),
    C(4107, "ben.carter", "Weekday extra session", "2026-11-19", "17:00", "18:00", "IR list, always overruns", "Core anaesthetics", "2026-11-19T07:30"),
    C(4108, "lucy.hart", "Weekday extra session", "2026-11-20", "08:00", "13:00", "Duty am session", "Core anaesthetics", "2026-11-20T13:05"),
    C(4109, "sam.ngata", "Weekday extra session", "2026-11-20", "13:00", "18:00", "Duty pm session", "Core anaesthetics", "2026-11-20T18:44"),
    C(4110, "aisha.bello", "Weekend WLI", "2026-11-21", "08:00", "18:00", "Trauma WLI", "Waiting list specific", "2026-11-21T19:20"),
    C(4111, "tom.reid", "Weekend WLI", "2026-11-21", "08:00", "18:00", "ENT rostered list", "Waiting list specific", "2026-11-21T18:02"),
    C(4112, "maya.patel", "Weekend WLI", "2026-11-21", "09:00", "17:00", "PSU WLI Theatre 10, Mr Jones", "Waiting list specific", "2026-11-22T08:30"),
    C(4113, "owen.price", "Weekday extra session", "2026-10-14", "08:00", "13:00", "Duty am session", "Core anaesthetics", "2026-11-22T21:10"),
    C(4114, "lucy.hart", "Weekday extra session", "2026-11-20", "12:00", "17:00", "Cover for ortho list", "Core anaesthetics", "2026-11-21T09:00", {
      query: { at: "2026-11-22T11:30", text: "Overlaps your am duty session (#4108). Please check the times and resubmit." },
    }),
  );
  return list.map((c) => ({
    ...c,
    date: sh(c.date),
    submitted: sh(c.submitted),
    pv: c.pv && sh(c.pv),
    fv: c.fv && sh(c.fv),
    query: c.query && { ...c.query, at: sh(c.query.at) },
  }));
}

async function main() {
  const db = connectExec();
  try {
    const ids: Record<string, string> = {};
    for (const p of PEOPLE) {
      ids[p.key] = await ensureUser(p, db);
      // Make sure the demo profile matches, whatever order Auth wrote app_metadata in.
      await db.run(`update bank.profiles set full_name = ${lit(p.name)}, role = ${lit(p.role)}::bank.app_role, grade = ${lit(p.grade ?? null)},
        esr_number = ${lit(p.esr ?? null)}, job_title = ${lit(p.title ?? null)}
        where id = ${lit(ids[p.key])} and (full_name, role::text, grade, esr_number, job_title) is distinct from
              (${lit(p.name)}, ${lit(p.role)}, ${lit(p.grade ?? null)}, ${lit(p.esr ?? null)}, ${lit(p.title ?? null)})`);
      console.log(`user  ${p.role.padEnd(16)} ${p.key}@${DOMAIN}`);
    }
    if (process.env.SEED_EXTRA_ADMIN_EMAIL) {
      const email = process.env.SEED_EXTRA_ADMIN_EMAIL.toLowerCase();
      const found = await db.run(`select id from bank.profiles where email = ${lit(email)}`);
      if (!found.length) {
        await authAdmin("users", { method: "POST", body: JSON.stringify({ email, email_confirm: true, app_metadata: { role: "admin", full_name: "Demo admin" } }) });
      }
      console.log(`user  admin            ${email}`);
    }

    const [{ n }] = await db.run(`select count(*)::int as n from bank.claims`);
    if (Number(n) > 0) {
      console.log(`claims: ${n} already exist, leaving them alone`);
      return;
    }

    const grade = Object.fromEntries(PEOPLE.map((p) => [p.key, p.grade]));
    const ts = (s: string) => `(${lit(s)}::timestamp at time zone 'Europe/London')`;
    const sam = lit(ids["sam.okafor"]);
    const rhi = lit(ids["rhian.hughes"]);
    const out: string[] = ["begin;"];
    const all = stories();
    for (const c of all) {
      const p = calculatePay({ activity: c.activity, workDate: c.date, start: c.start, end: c.end, grade: grade[c.who] }, DEFAULT_SETTINGS);
      out.push(`insert into bank.claims (id, clinician_id, activity, work_date, start_time, end_time, details, cost_code, std_hours, enh_hours, std_rate, enh_rate, amount, submitted_at, created_at)
        values (${c.id}, ${lit(ids[c.who])}, ${lit(c.activity)}, ${lit(c.date)}, ${lit(c.start)}, ${lit(c.end)}, ${lit(c.details)}, ${lit(c.cost)}, ${p.stdHours}, ${p.enhHours}, ${p.stdRate}, ${p.enhRate}, ${p.amount}, ${ts(c.submitted)}, ${ts(c.submitted)});`);
      if (c.pv) out.push(`update bank.claims set status = 'amber', primary_by = ${sam}, primary_at = ${ts(c.pv)} where id = ${c.id};`);
      if (c.fv) out.push(`update bank.claims set status = 'green', final_by = ${rhi}, final_at = ${ts(c.fv)} where id = ${c.id};`);
      if (c.query) out.push(`update bank.claims set status = 'queried', query_by = ${sam}, query_at = ${ts(c.query.at)}, query_text = ${lit(c.query.text)} where id = ${c.id};`);
    }
    out.push(`select setval(pg_get_serial_sequence('bank.claims', 'id'), (select max(id) from bank.claims));`);

    const at = (id: number, k: "submitted" | "pv" | "fv") => all.find((c) => c.id === id)![k]!;
    const notes: [string, number, string, string][] = [
      ["primary_verifier", 4113, at(4113, "submitted"), "New claim #4113 from Dr Owen Price · Weekday extra session"],
      ["primary_verifier", 4112, at(4112, "submitted"), "New claim #4112 from Dr Maya Patel · Weekend WLI"],
      ["final_verifier", 4106, at(4106, "pv"), "#4106 primary verified by Sam Okafor · ready for final verification"],
      ["final_verifier", 4105, at(4105, "pv"), "#4105 primary verified by Sam Okafor · ready for final verification"],
      ["maya.patel", 4105, at(4105, "pv"), "Claim #4105 is amber · primary verified by Sam Okafor"],
      ["maya.patel", 4101, at(4101, "fv"), "Claim #4101 is green · final verified and sent to payroll"],
    ];
    for (const [to, claim, when, text] of notes) {
      const read = claim === 4101 ? ts(when) : "null";
      if (to.includes("."))
        out.push(`insert into bank.notifications (recipient_id, claim_id, text, created_at, read_at) values (${lit(ids[to])}, ${claim}, ${lit(text)}, ${ts(when)}, ${read});`);
      else
        out.push(`insert into bank.notifications (recipient_id, claim_id, text, created_at) select id, ${claim}, ${lit(text)}, ${ts(when)} from bank.profiles where role = ${lit(to)}::bank.app_role;`);
    }
    out.push("commit;");
    await db.run(out.join("\n"));
    const [{ c, e }] = await db.run(`select (select count(*)::int from bank.claims) as c, (select count(*)::int from bank.claim_events) as e`);
    console.log(`claims: ${c} created, ${e} audit events`);
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
