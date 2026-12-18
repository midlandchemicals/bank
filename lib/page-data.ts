import "server-only";
import type { CurrentUser } from "@/lib/auth";
import { loadClaims, loadSettings } from "@/lib/claims";
import { asUser } from "@/lib/db";
import { ukDate } from "@/lib/rules";

/** Settings, visible claims and today's UK date for a page. */
export async function pageData(me: CurrentUser) {
  return asUser(me.id, async (tx) => {
    const settings = await loadSettings(tx);
    const claims = await loadClaims(tx, settings);
    return { settings, claims, today: ukDate(new Date()) };
  });
}

export const viewer = (me: CurrentUser) => ({ id: me.id, role: me.role });

export const signedInWith = (provider: string) => (provider === "azure" ? "signed in with NHS.net" : "signed in by email");
