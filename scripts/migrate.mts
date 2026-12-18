/**
 * Apply supabase/migrations/*.sql, then set the bank_app login password the
 * app server uses. Runs through the Supabase Management API or a direct
 * owner connection (see scripts/dbexec.mts):
 *
 *   SUPABASE_PROJECT_REF=<ref> SUPABASE_ACCESS_TOKEN=<token> BANK_APP_DB_PASSWORD=<long random> npm run migrate
 *   DATABASE_OWNER_URL=postgres://postgres...:5432/postgres BANK_APP_DB_PASSWORD=... npm run migrate
 *
 * Applied versions are recorded in supabase_migrations.schema_migrations, the
 * same table the Supabase CLI uses, so `supabase db push` stays compatible.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { connectExec, lit } from "./dbexec.mts";

const db = connectExec();
const dir = join(import.meta.dirname, "../supabase/migrations");
try {
  await db.run(`create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);`);
  const done = new Set((await db.run(`select version from supabase_migrations.schema_migrations`)).map((r) => String(r.version)));
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    const [version, ...rest] = file.replace(/\.sql$/, "").split("_");
    if (done.has(version)) {
      console.log(`skip   ${file}`);
      continue;
    }
    const body = readFileSync(join(dir, file), "utf8");
    await db.run(`begin;
${body}
;
insert into supabase_migrations.schema_migrations (version, name, statements) values (${lit(version)}, ${lit(rest.join("_"))}, array[${lit(body)}]);
commit;`);
    console.log(`apply  ${file}`);
  }
  const pw = process.env.BANK_APP_DB_PASSWORD;
  if (pw) {
    if (pw.length < 24) throw new Error("BANK_APP_DB_PASSWORD should be at least 24 characters");
    await db.run(`alter role bank_app with login password ${lit(pw)}`);
    console.log("bank_app login password set");
  }
} finally {
  await db.end();
}
