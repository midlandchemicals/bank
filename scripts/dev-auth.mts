/**
 * LOCAL DEVELOPMENT ONLY: a tiny stand-in for Supabase Auth (GoTrue) so the
 * app can run end to end against a plain local Postgres. It implements just
 * the endpoints this app uses: password and PKCE magic-link sign-in, refresh,
 * get user, sign out, and the admin create/list/update user calls.
 * Magic links are printed to the console instead of emailed.
 *
 *   DATABASE_OWNER_URL=postgres://postgres@127.0.0.1:54322/bank DEV_JWT_SECRET=... node scripts/dev-auth.mts
 */
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import postgres from "postgres";

const PORT = Number(process.env.DEV_AUTH_PORT ?? 54321);
const SECRET = process.env.DEV_JWT_SECRET ?? "local-dev-secret-not-for-production";
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "local-service-role-key";
const sql = postgres(process.env.DATABASE_OWNER_URL ?? "postgres://postgres@127.0.0.1:54322/bank", { max: 2 });

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
function jwt(payload: object) {
  const head = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64(JSON.stringify(payload));
  return `${head}.${body}.${b64(createHmac("sha256", SECRET).update(`${head}.${body}`).digest())}`;
}
function verifyJwt(token: string): { sub: string; exp: number } | null {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) return null;
  const want = b64(createHmac("sha256", SECRET).update(`${h}.${p}`).digest());
  if (want.length !== s.length || !timingSafeEqual(Buffer.from(want), Buffer.from(s))) return null;
  const claims = JSON.parse(Buffer.from(p, "base64url").toString());
  return claims.exp * 1000 > Date.now() ? claims : null;
}
const hashPw = (pw: string) => {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(pw, salt, 32).toString("hex")}`;
};
const checkPw = (pw: string, stored: string | null) => {
  if (!stored?.startsWith("scrypt$")) return false;
  const [, salt, hash] = stored.split("$");
  return timingSafeEqual(Buffer.from(hash, "hex"), scryptSync(pw, salt, 32));
};

type Row = { id: string; email: string; raw_app_meta_data: object; raw_user_meta_data: object; created_at: Date; email_confirmed_at: Date | null };
const toUser = (u: Row) => ({
  id: u.id,
  aud: "authenticated",
  role: "authenticated",
  email: u.email,
  email_confirmed_at: u.email_confirmed_at,
  app_metadata: { provider: "email", ...u.raw_app_meta_data },
  user_metadata: u.raw_user_meta_data,
  created_at: u.created_at,
  updated_at: u.created_at,
});

const refreshTokens = new Map<string, string>(); // token -> user id
const authCodes = new Map<string, { userId: string; challenge: string; method: string }>();
const otps = new Map<string, { email: string; challenge?: string; method?: string; redirect: string }>();

async function session(userId: string) {
  const [u] = await sql<Row[]>`select * from auth.users where id = ${userId}`;
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const refresh = randomBytes(24).toString("hex");
  refreshTokens.set(refresh, userId);
  await sql`update auth.users set last_sign_in_at = now() where id = ${userId}`;
  return {
    access_token: jwt({ sub: userId, aud: "authenticated", role: "authenticated", email: u.email, exp, iat: exp - 3600 }),
    token_type: "bearer",
    expires_in: 3600,
    expires_at: exp,
    refresh_token: refresh,
    user: toUser(u),
  };
}

const read = (req: IncomingMessage) =>
  new Promise<Record<string, unknown>>((resolve) => {
    let d = "";
    req.on("data", (c) => (d += c));
    req.on("end", () => {
      try {
        resolve(d ? JSON.parse(d) : {});
      } catch {
        resolve({});
      }
    });
  });

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(body));
}
const err = (res: ServerResponse, status: number, msg: string, code = "error") => send(res, status, { code: status, error_code: code, msg, message: msg });

const bearer = (req: IncomingMessage) => (req.headers.authorization ?? "").replace(/^Bearer /i, "");
const isService = (req: IncomingMessage) => bearer(req) === SERVICE_KEY;

createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" });
      return res.end();
    }
    const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
    const path = url.pathname.replace(/^\/auth\/v1/, "");

    if (path === "/token" && req.method === "POST") {
      const body = await read(req);
      const grant = url.searchParams.get("grant_type");
      if (grant === "password") {
        const [u] = await sql<(Row & { encrypted_password: string })[]>`select * from auth.users where email = ${String(body.email).toLowerCase()}`;
        if (!u || !checkPw(String(body.password ?? ""), u.encrypted_password)) return err(res, 400, "Invalid login credentials", "invalid_credentials");
        return send(res, 200, await session(u.id));
      }
      if (grant === "refresh_token") {
        const uid = refreshTokens.get(String(body.refresh_token));
        if (!uid) return err(res, 400, "Invalid Refresh Token", "refresh_token_not_found");
        refreshTokens.delete(String(body.refresh_token));
        return send(res, 200, await session(uid));
      }
      if (grant === "pkce") {
        const c = authCodes.get(String(body.auth_code));
        if (!c) return err(res, 400, "invalid flow state", "flow_state_not_found");
        const verifier = String(body.code_verifier ?? "");
        const ok = c.method === "s256" ? b64(createHash("sha256").update(verifier).digest()) === c.challenge : verifier === c.challenge;
        authCodes.delete(String(body.auth_code));
        if (!ok) return err(res, 400, "code challenge does not match", "bad_code_verifier");
        return send(res, 200, await session(c.userId));
      }
      return err(res, 400, "unsupported grant type");
    }

    if (path === "/otp" && req.method === "POST") {
      const body = await read(req);
      const email = String(body.email ?? "").toLowerCase();
      const [u] = await sql`select id from auth.users where email = ${email}`;
      if (!u) return err(res, 422, "Signups not allowed for otp", "otp_disabled");
      const token = randomBytes(16).toString("hex");
      const redirect = url.searchParams.get("redirect_to") ?? (body.options as { emailRedirectTo?: string })?.emailRedirectTo ?? "http://localhost:3000/auth/callback";
      otps.set(token, { email, challenge: body.code_challenge as string | undefined, method: body.code_challenge_method as string | undefined, redirect });
      console.log(`\n[dev-auth] magic link for ${email}:\n  http://localhost:${PORT}/auth/v1/verify?token=${token}&type=magiclink\n`);
      return send(res, 200, {});
    }

    if (path === "/verify" && req.method === "GET") {
      const o = otps.get(url.searchParams.get("token") ?? "");
      if (!o) return err(res, 403, "Email link is invalid or has expired", "otp_expired");
      otps.delete(url.searchParams.get("token")!);
      const [u] = await sql`select id from auth.users where email = ${o.email}`;
      const code = randomUUID();
      authCodes.set(code, { userId: u.id, challenge: o.challenge ?? "", method: (o.method ?? "plain").toLowerCase() });
      const to = new URL(o.redirect);
      to.searchParams.set("code", code);
      res.writeHead(303, { Location: to.toString() });
      return res.end();
    }

    if (path === "/user" && req.method === "GET") {
      const claims = verifyJwt(bearer(req));
      if (!claims) return err(res, 401, "invalid JWT", "bad_jwt");
      const [u] = await sql<Row[]>`select * from auth.users where id = ${claims.sub}`;
      return u ? send(res, 200, toUser(u)) : err(res, 404, "User not found", "user_not_found");
    }

    if (path === "/logout" && req.method === "POST") {
      res.writeHead(204);
      return res.end();
    }

    if (path.startsWith("/admin/users") || path === "/invite") {
      if (!isService(req)) return err(res, 401, "This endpoint requires a valid service role key", "not_admin");
      const id = path.split("/")[3];
      if (req.method === "GET" && !id) {
        const users = await sql<Row[]>`select * from auth.users order by created_at`;
        return send(res, 200, { users: users.map(toUser), aud: "authenticated" });
      }
      if (req.method === "POST") {
        const body = await read(req);
        const email = String(body.email ?? "").toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err(res, 400, "Unable to validate email address: invalid format", "validation_failed");
        const exists = await sql`select 1 from auth.users where email = ${email}`;
        if (exists.length) return err(res, 422, "A user with this email address has already been registered", "email_exists");
        const [u] = await sql<Row[]>`
          insert into auth.users (email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
          values (${email}, ${body.password ? hashPw(String(body.password)) : null}, now(),
                  ${sql.json((body.app_metadata ?? {}) as object)}, ${sql.json((body.user_metadata ?? body.data ?? {}) as object)})
          returning *`;
        if (path === "/invite") console.log(`[dev-auth] invited ${email} (sign in with a magic link)`);
        return send(res, 200, toUser(u));
      }
      if (req.method === "PUT" && id) {
        const body = await read(req);
        if (body.app_metadata) await sql`update auth.users set raw_app_meta_data = raw_app_meta_data || ${sql.json(body.app_metadata as object)} where id = ${id}`;
        if (body.password) await sql`update auth.users set encrypted_password = ${hashPw(String(body.password))} where id = ${id}`;
        const [u] = await sql<Row[]>`select * from auth.users where id = ${id}`;
        return send(res, 200, toUser(u));
      }
    }

    err(res, 404, `dev-auth: ${req.method} ${path} not implemented`);
  } catch (e) {
    console.error(e);
    err(res, 500, "dev-auth internal error");
  }
}).listen(PORT, () => console.log(`[dev-auth] Supabase Auth stand-in on http://localhost:${PORT}`));
