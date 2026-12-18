/**
 * Apply supabase/migrations/*.sql to the Supabase database, then set the
 * bank_app login password the app server uses.
 *
 *   DATABASE_OWNER_URL=postgres://postgres.<ref>:<db-password>@aws-0-eu-west-2.pooler.supabase.com:5432/postgres \
 *   BANK_APP_DB_PASSWORD=<long random> npm run migrate
 *
 * Applied versions are recorded in supabase_migrations.schema_migrations, the
 * same table the Supabase CLI uses, so `supabase db push` stays compatible.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const url = process.env.DATABASE_OWNER_URL;
if (!url) throw new Error("Set DATABASE_OWNER_URL (the postgres user, session pooler or direct connection)");
const sql = postgres(url, { max: 1, prepare: false, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require", onnotice: () => {} });

const dir = join(import.meta.dirname, "../supabase/migrations");
try {
  await sql`create schema if not exists supabase_migrations`;
  await sql`create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text)`;
  const done = new Set((await sql`select version from supabase_migrations.schema_migrations`).map((r) => r.version));
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const [version, ...rest] = file.replace(/\.sql$/, "").split("_");
    if (done.has(version)) {
      console.log(`skip   ${file}`);
      continue;
    }
    const body = readFileSync(join(dir, file), "utf8");
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into supabase_migrations.schema_migrations (version, name, statements) values (${version}, ${rest.join("_")}, ${[body]})`;
    });
    console.log(`apply  ${file}`);
  }
  const pw = process.env.BANK_APP_DB_PASSWORD;
  if (pw) {
    if (pw.length < 24) throw new Error("BANK_APP_DB_PASSWORD should be at least 24 characters");
    await sql.unsafe(`alter role bank_app with login password '${pw.replace(/'/g, "''")}'`);
    console.log("bank_app login password set");
  }
} finally {
  await sql.end();
}
