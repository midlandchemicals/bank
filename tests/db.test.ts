/**
 * Database rule tests. They build a fresh database from the migrations and
 * try to break the rules directly in SQL, as the app server role and as the
 * table owner.
 *
 * Run with a Postgres you can create databases on:
 *   TEST_DB_ADMIN_URL=postgres://postgres@127.0.0.1:54322/postgres npm run test:db
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, withUser, type Sql } from "../lib/db/core";

const ADMIN_URL = process.env.TEST_DB_ADMIN_URL;
const DB = "bank_rules_test";

let owner: Sql;
let app: Sql;
const U: Record<string, string> = {};

async function addUser(key: string, role: string, name: string) {
  const [u] = await owner`
    insert into auth.users (email, raw_app_meta_data)
    values (${key + "@example.nhs.uk"}, ${owner.json({ role, full_name: name, grade: role === "clinician" ? "ST6" : null })})
    returning id`;
  U[key] = u.id;
}

const as = <T>(who: string, fn: Parameters<typeof withUser<T>>[2]) => withUser<T>(app, U[who], fn);

async function submit(who: string, date = "2026-11-16", start = "08:00", end = "13:00", corrects: number | null = null): Promise<number> {
  return as(who, async (tx) => {
    const [r] = await tx`select bank.submit_claim('Weekday extra session', ${date}, ${start}, ${end}, 'Ortho list', 'Core anaesthetics', 5, 0, 105, 157, 525, ${corrects}) as id`;
    return Number(r.id);
  });
}
const verify = (who: string, id: number) => as(who, async (tx) => (await tx`select bank.verify_claim(${id}) as s`)[0].s as string);
const status = async (id: number) => (await owner`select status from bank.claims where id = ${id}`)[0].status;
const events = async (id: number) => (await owner`select action from bank.claim_events where claim_id = ${id} order by id`).map((r) => r.action);

describe.skipIf(!ADMIN_URL)("database rules", () => {
  beforeAll(async () => {
    const root = connect(ADMIN_URL!, { max: 1 });
    await root.unsafe(`drop database if exists ${DB} with (force)`);
    await root.unsafe(`create database ${DB}`);
    await root.end();

    const ownerUrl = ADMIN_URL!.replace(/\/[^/]*$/, `/${DB}`);
    owner = connect(ownerUrl, { max: 1 });
    await owner.unsafe(readFileSync(join(__dirname, "../supabase/local/supabase_stub.sql"), "utf8"));
    const dir = join(__dirname, "../supabase/migrations");
    for (const f of readdirSync(dir).sort()) await owner.unsafe(readFileSync(join(dir, f), "utf8"));
    await owner.unsafe(`alter role bank_app login password 'test'`);

    const u = new URL(ownerUrl);
    u.username = "bank_app";
    u.password = "test";
    app = connect(u.toString(), { max: 2 });

    await addUser("maya", "clinician", "Dr Maya Patel");
    await addUser("ben", "clinician", "Dr Ben Carter");
    await addUser("sam", "primary_verifier", "Sam Okafor");
    await addUser("sam2", "primary_verifier", "Pat Jones");
    await addUser("rhi", "final_verifier", "Dr Rhian Hughes");
    await addUser("admin", "admin", "Alex Admin");
  });

  afterAll(async () => {
    await app?.end();
    await owner?.end();
  });

  it("creates a profile with the role from app_metadata", async () => {
    const rows = await owner`select role::text from bank.profiles where id = ${U.sam}`;
    expect(rows[0].role).toBe("primary_verifier");
  });

  it("applies the role when Auth writes app_metadata after creating the user", async () => {
    const [u] = await owner`insert into auth.users (email) values ('late@example.nhs.uk') returning id`;
    expect((await owner`select role::text from bank.profiles where id = ${u.id}`)[0].role).toBe("clinician");
    await owner`update auth.users set raw_app_meta_data = ${owner.json({ provider: "email", role: "final_verifier", full_name: "Late Starter" })} where id = ${u.id}`;
    expect((await owner`select role::text, full_name from bank.profiles where id = ${u.id}`)[0]).toEqual({ role: "final_verifier", full_name: "Late Starter" });
    // once set, later app_metadata edits don't override the admin's choice
    await owner`update auth.users set raw_app_meta_data = ${owner.json({ role: "admin" })} where id = ${u.id}`;
    expect((await owner`select role::text from bank.profiles where id = ${u.id}`)[0].role).toBe("final_verifier");
    await owner`update bank.profiles set active = false where id = ${u.id}`;
  });

  it("submits a red claim and records the audit event", async () => {
    const id = await submit("maya");
    expect(await status(id)).toBe("red");
    expect(await events(id)).toEqual(["submitted"]);
  });

  it("only clinicians can submit", async () => {
    await expect(submit("sam")).rejects.toThrow(/cannot do this/);
  });

  it("rejects unknown cost codes", async () => {
    await expect(
      as("maya", (tx) => tx`select bank.submit_claim('Other', '2026-11-16', '08:00', '09:00', 'x', 'Made up', 1, 0, 105, 157, 105)`),
    ).rejects.toThrow(/Unknown cost code/);
  });

  it("shows clinicians only their own claims and verifiers all claims", async () => {
    const mine = await submit("maya", "2026-11-17");
    const bens = await submit("ben", "2026-11-17");
    const seenByMaya = await as("maya", (tx) => tx`select id from bank.claims`);
    expect(seenByMaya.map((r) => Number(r.id))).toContain(mine);
    expect(seenByMaya.map((r) => Number(r.id))).not.toContain(bens);
    const seenBySam = await as("sam", (tx) => tx`select id from bank.claims`);
    expect(seenBySam.map((r) => Number(r.id))).toEqual(expect.arrayContaining([mine, bens]));
    const evMaya = await as("maya", (tx) => tx`select claim_id from bank.claim_events`);
    expect(evMaya.map((r) => Number(r.claim_id))).not.toContain(bens);
  });

  it("keeps admins out of claims but lets them see users", async () => {
    expect(await as("admin", (tx) => tx`select id from bank.claims`)).toHaveLength(0);
    expect((await as("admin", (tx) => tx`select id from bank.profiles`)).length).toBeGreaterThan(4);
    expect(await as("maya", (tx) => tx`select id from bank.profiles`)).toHaveLength(1);
  });

  it("moves red → amber → green with the right people", async () => {
    const id = await submit("maya", "2026-11-18");
    await expect(verify("rhi", id)).rejects.toThrow(/cannot be verified/);
    expect(await verify("sam", id)).toBe("amber");
    await expect(verify("sam2", id)).rejects.toThrow(/cannot be verified/);
    expect(await verify("rhi", id)).toBe("green");
    expect(await events(id)).toEqual(["submitted", "primary_verified", "final_verified"]);
  });

  it("stops clinicians verifying anything", async () => {
    const id = await submit("ben", "2026-11-18");
    await expect(verify("maya", id)).rejects.toThrow(/cannot do this/);
  });

  it("two-person rule: the primary verifier cannot also give final verification", async () => {
    const id = await submit("maya", "2026-11-19");
    await verify("sam2", id);
    // sam2 is promoted to final verifier and tries to finish their own primary
    await as("admin", (tx) => tx`select bank.admin_update_profile(${U.sam2}, 'Pat Jones', 'final_verifier', null, null, null, true)`);
    await expect(verify("sam2", id)).rejects.toThrow(/Two-person rule/);
    // even the table owner cannot write it directly
    await expect(owner`update bank.claims set status = 'green', final_by = ${U.sam2}, final_at = now() where id = ${id}`).rejects.toThrow(/two_person_final/);
    await as("admin", (tx) => tx`select bank.admin_update_profile(${U.sam2}, 'Pat Jones', 'primary_verifier', null, null, null, true)`);
  });

  it("two-person rule: nobody verifies their own claim", async () => {
    // A claim belonging to a verifier (inserted directly as the owner)
    const [c] = await owner`
      insert into bank.claims (clinician_id, activity, work_date, start_time, end_time, details, cost_code, std_hours, enh_hours, std_rate, enh_rate, amount)
      values (${U.sam}, 'Other', '2026-11-16', '08:00', '09:00', 'x', 'Core anaesthetics', 1, 0, 105, 157, 105) returning id`;
    await expect(verify("sam", Number(c.id))).rejects.toThrow(/own claim/);
    await expect(owner`update bank.claims set status = 'amber', primary_by = ${U.sam}, primary_at = now() where id = ${c.id}`).rejects.toThrow(
      /two_person_primary/,
    );
  });

  it("locks green claims, even for the table owner", async () => {
    const id = await submit("maya", "2026-11-20");
    await verify("sam", id);
    await verify("rhi", id);
    await expect(owner`update bank.claims set amount = 1 where id = ${id}`).rejects.toThrow(/locked/);
    await expect(owner`update bank.claims set status = 'red', primary_by = null, primary_at = null, final_by = null, final_at = null where id = ${id}`).rejects.toThrow(/locked/);
    await expect(owner`delete from bank.claims where id = ${id}`).rejects.toThrow(/cannot be deleted/);
    await expect(as("rhi", (tx) => tx`select bank.query_claim(${id}, 'please check')`)).rejects.toThrow(/cannot be queried/);
  });

  it("allows corrections only as a new claim linked to your own green claim", async () => {
    const green = await submit("maya", "2026-11-21");
    await verify("sam", green);
    await verify("rhi", green);
    const fix = await submit("maya", "2026-11-21", "13:00", "14:00", green);
    expect(await status(fix)).toBe("red");
    const red = await submit("maya", "2026-11-22");
    await expect(submit("maya", "2026-11-22", "14:00", "15:00", red)).rejects.toThrow(/correction/);
    await expect(submit("ben", "2026-11-22", "14:00", "15:00", green)).rejects.toThrow(/correction/);
  });

  it("rejects pay figures that don't add up", async () => {
    await expect(
      as("maya", (tx) => tx`select bank.submit_claim('Other', '2026-11-16', '08:00', '09:00', 'x', 'Core anaesthetics', 1, 0, 105, 157, 5000)`),
    ).rejects.toThrow(/amount_matches_hours/);
  });

  it("rejects illegal transitions and pay edits outside resubmission", async () => {
    const id = await submit("maya", "2026-11-23");
    await expect(owner`update bank.claims set status = 'green', primary_by = ${U.sam}, primary_at = now(), final_by = ${U.rhi}, final_at = now() where id = ${id}`).rejects.toThrow(
      /cannot move from red to green/,
    );
    await expect(owner`update bank.claims set amount = 99999 where id = ${id}`).rejects.toThrow(/only change when a queried claim/);
  });

  it("gives the app role no direct write access", async () => {
    const id = await submit("maya", "2026-11-24");
    await expect(as("sam", (tx) => tx`update bank.claims set status = 'amber' where id = ${id}`)).rejects.toThrow(/permission denied/);
    await expect(
      as("maya", (tx) => tx`insert into bank.claims (clinician_id, activity, work_date, start_time, end_time, details, cost_code, std_hours, enh_hours, std_rate, enh_rate, amount)
                            values (${U.maya}, 'Other', '2026-11-16', '08:00', '09:00', 'x', 'Core anaesthetics', 1, 0, 105, 157, 105)`),
    ).rejects.toThrow(/permission denied/);
    await expect(as("maya", (tx) => tx`delete from bank.claims where id = ${id}`)).rejects.toThrow(/permission denied/);
    await expect(as("admin", (tx) => tx`update bank.profiles set role = 'admin' where id = ${U.maya}`)).rejects.toThrow(/permission denied/);
    await expect(as("maya", (tx) => tx`select * from auth.users`)).rejects.toThrow(/permission denied/);
  });

  it("keeps the audit trail append-only, even for the table owner", async () => {
    await expect(as("maya", (tx) => tx`update bank.claim_events set note = 'x'`)).rejects.toThrow(/permission denied/);
    await expect(as("maya", (tx) => tx`insert into bank.claim_events (claim_id, actor_id, action, at) values (1, ${U.maya}, 'submitted', now())`)).rejects.toThrow(/permission denied/);
    await expect(owner`update bank.claim_events set note = 'tampered'`).rejects.toThrow(/append-only/);
    await expect(owner`delete from bank.claim_events`).rejects.toThrow(/append-only/);
    await expect(owner`truncate bank.claim_events cascade`).rejects.toThrow(/append-only/);
    await expect(owner`delete from bank.admin_events`).rejects.toThrow(/append-only/);
  });

  it("exposes nothing to Supabase's public API roles", async () => {
    for (const role of ["anon", "authenticated"]) {
      const [r] = await owner`select has_schema_privilege(${role}, 'bank', 'usage') as s, has_table_privilege(${role}, 'bank.claims', 'select') as t`;
      expect(r).toEqual({ s: false, t: false });
    }
  });

  it("queries a red claim, clinician resubmits, back to red with primary cleared", async () => {
    const id = await submit("maya", "2026-11-25");
    await expect(as("rhi", (tx) => tx`select bank.query_claim(${id}, 'x')`)).rejects.toThrow(/cannot be queried/);
    await as("sam", (tx) => tx`select bank.query_claim(${id}, 'Overlaps your am session')`);
    const [q] = await owner`select status, query_text, primary_by from bank.claims where id = ${id}`;
    expect(q).toMatchObject({ status: "queried", query_text: "Overlaps your am session", primary_by: null });

    const resub = (who: string) =>
      as(who, (tx) => tx`select bank.resubmit_claim(${id}, 'Weekday extra session', '2026-11-25', '08:00', '12:00', 'Ortho list', 'Core anaesthetics', 4, 0, 105, 157, 420)`);
    await expect(resub("ben")).rejects.toThrow(/not found/);
    await resub("maya");
    const [r] = await owner`select status, amount, query_text from bank.claims where id = ${id}`;
    expect(r).toMatchObject({ status: "red", amount: "420.00", query_text: null });
    await expect(resub("maya")).rejects.toThrow(/Only a queried claim/);
    expect(await events(id)).toEqual(["submitted", "queried", "resubmitted"]);
  });

  it("final verifier queries an amber claim, which clears primary verification", async () => {
    const id = await submit("maya", "2026-11-26");
    await verify("sam", id);
    await expect(as("sam", (tx) => tx`select bank.query_claim(${id}, 'x')`)).rejects.toThrow(/cannot be queried/);
    await as("rhi", (tx) => tx`select bank.query_claim(${id}, 'Check finish time')`);
    const [q] = await owner`select status, primary_by, primary_at from bank.claims where id = ${id}`;
    expect(q).toMatchObject({ status: "queried", primary_by: null, primary_at: null });
  });

  it("notifies roles and people, and each person reads only their own inbox", async () => {
    const id = await submit("maya", "2026-11-27");
    const n = await as("maya", async (tx) => (await tx`select bank.notify(${id}, 'primary_verifier', null, 'New claim')`)[0].notify);
    expect(n).toBe(2);
    await as("sam", (tx) => tx`select bank.notify(${id}, null, ${U.maya}, 'Claim is amber')`);
    await expect(as("sam", (tx) => tx`select bank.notify(${id}, null, ${U.ben}, 'spam')`)).rejects.toThrow(/their own claim/);
    const samInbox = await as("sam", (tx) => tx`select text from bank.notifications`);
    expect(samInbox.map((r) => r.text)).toEqual(["New claim"]);
    await as("maya", (tx) => tx`update bank.notifications set read_at = now()`);
    const [unread] = await owner`select count(*)::int as n from bank.notifications where recipient_id = ${U.sam} and read_at is null`;
    expect(unread.n).toBe(1);
    await expect(as("maya", (tx) => tx`update bank.notifications set text = 'x'`)).rejects.toThrow(/permission denied/);
  });

  it("lets only admins change settings and roles, and logs it", async () => {
    await expect(as("maya", (tx) => tx`select bank.admin_update_settings('{"costCodes":["A"]}'::jsonb)`)).rejects.toThrow(/cannot do this/);
    await expect(as("maya", (tx) => tx`select bank.admin_update_profile(${U.maya}, 'M', 'admin', null, null, null, true)`)).rejects.toThrow(/cannot do this/);
    const [s] = await owner`select data from bank.settings`;
    await as("admin", (tx) => tx`select bank.admin_update_settings(${tx.json({ ...s.data, stdRate: 110 })})`);
    const logged = await as("admin", (tx) => tx`select action from bank.admin_events where action = 'settings_updated'`);
    expect(logged).toHaveLength(1);
    await expect(as("admin", (tx) => tx`select bank.admin_update_profile(${U.admin}, 'A', 'clinician', null, null, null, true)`)).rejects.toThrow(/own admin/);
    await as("admin", (tx) => tx`select bank.admin_update_settings(${tx.json(s.data)})`);
  });

  it("produces a subject access export for yourself but not for others", async () => {
    const mine = await as("maya", async (tx) => (await tx`select bank.subject_access_export(${U.maya}) as d`)[0].d);
    expect(mine.profile.email).toBe("maya@example.nhs.uk");
    expect(mine.claims.length).toBeGreaterThan(0);
    await expect(as("maya", (tx) => tx`select bank.subject_access_export(${U.ben})`)).rejects.toThrow(/Not allowed/);
    await as("admin", (tx) => tx`select bank.subject_access_export(${U.ben})`);
  });

  it("deactivated users lose access", async () => {
    await as("admin", (tx) => tx`select bank.admin_update_profile(${U.ben}, 'Dr Ben Carter', 'clinician', 'ST6', null, null, false)`);
    await expect(submit("ben", "2026-11-28")).rejects.toThrow(/Not signed in/);
    expect(await as("ben", (tx) => tx`select id from bank.settings`)).toHaveLength(0);
  });
});
