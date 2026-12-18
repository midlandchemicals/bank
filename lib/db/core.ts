import postgres from "postgres";

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

/**
 * Connect to Postgres. In production this is the Supabase transaction
 * pooler (port 6543) logged in as the restricted `bank_app` role.
 */
export function connect(url: string, opts: { max?: number } = {}): Sql {
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
  return postgres(url, {
    prepare: false, // required by the Supabase transaction pooler
    max: opts.max ?? 3,
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: local ? false : "require",
    types: {
      // keep dates/times as strings; they are calendar values, not instants
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
    },
    transform: { undefined: null },
  });
}

/**
 * Run `fn` in a transaction as the given signed-in user. Every query inside
 * sees `bank.uid()` = userId, so row level security and the workflow
 * functions apply to that person.
 */
export async function withUser<T>(sql: Sql, userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("Invalid user id");
  return (await sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: userId, role: "authenticated" })}, true)`;
    return fn(tx);
  })) as T;
}
