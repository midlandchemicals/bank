/**
 * Run SQL as the database owner for scripts, either through a direct
 * connection (DATABASE_OWNER_URL) or through the Supabase Management API
 * (SUPABASE_PROJECT_REF + SUPABASE_ACCESS_TOKEN), so no database password is needed.
 */
import postgres from "postgres";

export interface Exec {
  run(text: string): Promise<Record<string, unknown>[]>;
  end(): Promise<void>;
}

/** SQL literal. Assumes standard_conforming_strings (the default). */
export function lit(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("bad number");
    return String(v);
  }
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "object") return `${lit(JSON.stringify(v))}::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function connectExec(): Exec {
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (ref) {
    const token = process.env.SUPABASE_ACCESS_TOKEN ?? "proxy-injected";
    return {
      async run(text) {
        const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ query: text }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`SQL failed (${res.status}): ${body.message ?? JSON.stringify(body)}`);
        return Array.isArray(body) ? body : [];
      },
      async end() {},
    };
  }
  const url = process.env.DATABASE_OWNER_URL;
  if (!url) throw new Error("Set SUPABASE_PROJECT_REF (Management API) or DATABASE_OWNER_URL (direct connection)");
  const sql = postgres(url, { max: 1, prepare: false, ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require", onnotice: () => {} });
  return {
    async run(text) {
      const r = await sql.unsafe(text);
      const last = Array.isArray(r[0]) ? r[r.length - 1] : r;
      return [...(last as unknown as Record<string, unknown>[])];
    },
    end: () => sql.end(),
  };
}
