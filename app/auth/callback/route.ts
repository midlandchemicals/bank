import { NextResponse, type NextRequest } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

/** Magic link and Microsoft (Entra ID) sign-in both land here with a PKCE code. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const to = request.nextUrl.clone();
  to.search = "";
  if (code) {
    const sb = await supabaseServer();
    const { error } = await sb.auth.exchangeCodeForSession(code);
    if (!error) {
      to.pathname = "/";
      return NextResponse.redirect(to);
    }
  }
  to.pathname = "/login";
  to.searchParams.set("error", "link");
  return NextResponse.redirect(to);
}
