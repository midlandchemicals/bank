import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { asUser } from "@/lib/db";
import { ukDate } from "@/lib/rules";

/**
 * UK GDPR subject access export as JSON. Anyone can download their own data;
 * admins can pass ?user=<id> for a staff member's request. Logged in the admin log.
 */
export async function GET(request: NextRequest) {
  const me = await getCurrentUser();
  if (!me) return new Response("Sign in first", { status: 401 });
  const target = request.nextUrl.searchParams.get("user") ?? me.id;
  if (!/^[0-9a-f-]{36}$/i.test(target)) return new Response("Bad user id", { status: 400 });
  try {
    const data = await asUser(me.id, async (tx) => (await tx`select bank.subject_access_export(${target}::uuid) as d`)[0].d);
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="bank-claims-data-${ukDate(new Date())}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return new Response("Not allowed", { status: 403 });
  }
}
