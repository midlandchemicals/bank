import "server-only";
import { env } from "@/lib/env";
import { connect, withUser, type Sql, type Tx } from "./core";

const g = globalThis as unknown as { __bankSql?: Sql };

export function db(): Sql {
  return (g.__bankSql ??= connect(env.databaseUrl));
}

/** Run queries as the signed-in user (RLS and workflow rules apply). */
export const asUser = <T>(userId: string, fn: (tx: Tx) => Promise<T>) => withUser<T>(db(), userId, fn);

export type { Tx };
