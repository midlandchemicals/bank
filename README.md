# Bank Claims — Department of Anaesthetics

Claim and verify anaesthetics bank (additional hours) work. Built from the approved prototype in `prototype/index.html`. See `CLAUDE.md` for the product brief.

**Sample data only.** No real staff data until the Trust's IG/DPIA approval.

## How it fits together

| Part | Where |
| --- | --- |
| Business rules (pay, checks, presets, workflow, CSV) | `lib/rules.ts` — pure TypeScript, unit tested |
| Database schema, RLS, workflow guard, audit trail | `supabase/migrations/` |
| Server data access (as the signed-in user) | `lib/db/`, `lib/claims.ts` |
| Writes (submit, verify, query, admin) | `app/actions.ts` (server actions) |
| Notifications | `lib/notify.ts` — one `notify()`; Teams/email channels can be added |
| Screens | `app/(app)/…`, `components/` |
| Sign-in | Supabase Auth: email magic link, Microsoft Entra ID (Azure provider) ready |

### Security model

- All data lives in a private `bank` schema that Supabase's Data API does **not** expose. The browser never talks to the database; the public `anon`/`authenticated` roles have no access.
- The app server logs in as `bank_app`, a restricted role that can't bypass RLS or write to tables. For each request it sets the signed-in user's id (verified with Supabase Auth), so **row level security** decides what they see: clinicians only their own claims, verifiers all claims, admins users and settings.
- Claims only change through `SECURITY DEFINER` functions (`bank.submit_claim`, `verify_claim`, `query_claim`, `resubmit_claim`) that check the caller's role.
- The **two-person rule** is a `CHECK` constraint (`primary_by ≠ clinician`, `final_by ≠ clinician and ≠ primary_by`). The **green lock**, the allowed status transitions and "who may act" are enforced by a trigger. These hold even for the table owner.
- Pay is calculated on the server from `lib/rules.ts`; nothing the browser sends about pay is used. The database also checks hours × rates add up to the amount.
- `claim_events` (the audit trail) and `admin_events` are written only by triggers and reject `UPDATE`, `DELETE` and `TRUNCATE`, even from the owner.
- Role, settings, payroll export and subject access export activity are logged in `admin_events`.

`tests/db.test.ts` tries to break each of these rules directly in SQL.

## Tests

```bash
npm test             # lib/rules.ts unit tests (includes the £1,204 worked example)
```

```bash
npm run test:db      # database rule tests; needs a local Postgres (see below)
```

## Local development (no Supabase needed)

Uses a plain Postgres 16 plus `scripts/dev-auth.mts`, a small stand-in for Supabase Auth (magic links are printed to its console).

```bash
# Postgres on 127.0.0.1:54322 with a "postgres" superuser, then:
node scripts/dev-auth.mts &        # Supabase Auth stand-in on :54321
./scripts/local-db-reset.sh        # build the database from the migrations and seed it
# create .env.local with the values below
npm run dev
```

Local `.env.local`:

```
SUPABASE_URL=http://localhost:54321
SUPABASE_ANON_KEY=local-anon-key
SUPABASE_SERVICE_ROLE_KEY=local-service-role-key
DATABASE_URL=postgres://bank_app:local@127.0.0.1:54322/bank
SITE_URL=http://localhost:3000
DEMO_MODE=true
DEMO_PASSWORD=demo-password
```

## Deploying (Supabase London + Vercel London)

1. **Supabase**: create a project in **London (eu-west-2)**. In Authentication → Sign In / Providers: turn **off** "Allow new users to sign up" (staff are added by an admin). In URL Configuration set the Site URL and add `https://<your-domain>/auth/callback` (and the Vercel preview URL pattern) to Redirect URLs. Set up custom SMTP (e.g. NHS.net relay) before real use: the built-in email sender is heavily rate limited.
   Or with a Supabase access token and no database password, set `SUPABASE_PROJECT_REF=<ref>` (and `SUPABASE_ACCESS_TOKEN`) instead of `DATABASE_OWNER_URL` in the commands below; the scripts then run SQL through the Management API.
2. **Database**: run the migrations and set the `bank_app` password:
   ```bash
   DATABASE_OWNER_URL=... BANK_APP_DB_PASSWORD=... npm run migrate
   ```
3. **Seed** demo users and sample claims:
   ```bash
   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... DATABASE_OWNER_URL=... DEMO_PASSWORD=... npm run seed
   ```
   Add `SEED_EXTRA_ADMIN_EMAIL=you@nhs.net` to also create an admin you can sign in as by magic link.
4. **Vercel**: import the repository, set the variables from `.env.example` (not the script-only ones), deploy. Functions are pinned to London (`lhr1`) in `vercel.json`.

### Current demo deployment

- App: https://bank-claims.vercel.app (Vercel project `bank-claims`, team `midland-chems-projects`, functions in `lhr1`)
- Supabase project `uasqaejprevaeiodndhw` (London, eu-west-2); migrations 0001–0002 applied; seeded with sample people and claims; sign-ups disabled
- Secrets live only in Vercel's project settings (marked sensitive) and Supabase. To redeploy: `vercel deploy` from a linked checkout, or connect the GitHub repository in Vercel.

### Switching on NHS.net sign-in (Microsoft Entra ID)

Register an app in the Trust's Entra ID tenant with redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Add the client ID, secret and tenant URL to Supabase's **Azure** provider, then set `AZURE_AUTH_ENABLED=true`. Staff must already have an account (same email) created by an admin. MFA is then enforced by the Trust's Conditional Access policies.

## Demo accounts

All fictional, `@example.com`, password `DEMO_PASSWORD`. With `DEMO_MODE=true` the sign-in page and sidebar show a switcher for one user per role:

| Role | Account |
| --- | --- |
| Clinician | Dr Maya Patel (`maya.patel@example.com`), plus 6 sample clinicians |
| Primary verifier | Sam Okafor (`sam.okafor@example.com`) |
| Final verifier | Dr Rhian Hughes (`rhian.hughes@example.com`) |
| Admin | Chris Lowe (`chris.lowe@example.com`) |

Turn `DEMO_MODE` off before any real staff data is loaded.

## Design decisions to review

- **Overnight shifts**: each minute is priced on its own calendar day. A Friday 18:00 → Saturday 09:00 shift is enhanced from midnight; a Sunday night shift is standard from 07:00 Monday. (The prototype priced the whole shift by its start date.)
- **Overlap check** compares actual time ranges, so an overnight shift that runs into the next morning's session is flagged.
- **Query** clears primary verification (as in the prototype); resubmitting sets the claim back to red.
- **Corrections** to green claims are new claims linked with `corrects_claim_id`.
- **Admins** do not see claims (data minimisation); verifiers do not see admin screens.
- **Retention**: the retention period is a setting; automated deletion is not built yet, because claims and audit events are deliberately undeletable. That needs an agreed IG process.
