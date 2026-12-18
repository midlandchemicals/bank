import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Refreshes the Supabase session cookie on each request and sends signed-out
 * visitors to the sign-in page. Pages still check the user themselves.
 */
export async function proxy(request: NextRequest) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next({ request });

  // Collect cookie writes and apply them only once we know the session is good.
  // A request that set off before a sign-in (a prefetch carrying the old,
  // revoked session) must not clear the cookie the newer sign-in just set.
  let pending: { name: string; value: string; options: CookieOptions }[] = [];
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list) => {
        pending = list;
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let response = NextResponse.next({ request });
  if (user && pending.length) {
    for (const { name, value } of pending) request.cookies.set(name, value);
    response = NextResponse.next({ request });
    for (const { name, value, options } of pending) response.cookies.set(name, value, options);
  }

  const path = request.nextUrl.pathname;
  const isPublic = path === "/login" || path.startsWith("/auth/");
  if (!user && !isPublic) {
    const to = request.nextUrl.clone();
    to.pathname = "/login";
    to.search = "";
    return NextResponse.redirect(to);
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|ico)$).*)"],
};
