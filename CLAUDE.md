# Bank Claims — Department of Anaesthetics

A web app for claiming and verifying anaesthetics bank (additional hours) work. It replaces an MS Form + SharePoint list. We are building it as a product to sell to NHS Trusts.

`prototype/index.html` is the approved clickable prototype (single file, sample data, no backend). **Match its wording and behaviour.** The look has since been simplified (see Design below); follow that, not the prototype's styling. Open it in a browser and use the user switcher in the sidebar to see all three roles.

## Goal for this build

Turn the prototype into a real working app: real sign-in, a real database, roles enforced on the server, an audit trail that can't be altered, and the same screens. Use sample data only. No real staff data until the Trust's IG/DPIA approval.

## Stack

- Next.js (App Router) + TypeScript + Tailwind
- Supabase: Postgres, Auth, Row Level Security. Create the project in the **London (eu-west-2)** region.
- Sign-in: email magic link for the demo, built so Microsoft Entra ID (NHS.net SSO) can be switched on through Supabase's Azure provider.
- Deploy: Vercel, functions pinned to London (`lhr1`).
- Keep business rules in one pure TypeScript module (`lib/rules.ts`) with unit tests (Vitest). The UI may later move into a Power Apps code app, so keep rules separate from UI and data access.

## Roles

| Role | Can do |
| --- | --- |
| clinician | Submit claims, see only their own, edit and resubmit a queried claim |
| primary_verifier | See all claims; move red → amber; query a red claim |
| final_verifier | See all claims; move amber → green; query an amber claim; payroll export |
| admin | Manage users and roles, rates and cost codes |

**Two-person rule:** primary and final verification must be different people, and nobody can verify their own claim. Enforce this in the database (RLS policies or a Postgres function), not only in the UI.

## Statuses (traffic light)

- `red` Unverified: submitted, waiting for primary verification
- `amber` Primary verified
- `green` Final verified: locked, sent to payroll export
- `queried` returned to the clinician with a comment. Resubmitting sets it back to `red` and clears primary verification.

Green claims can never be edited. Corrections are made as a new linked claim.

## Pay rules (current; must be admin-editable)

- Standard rate £105/hr. Enhanced rate £157/hr.
- Weekdays: hours from 19:00 to 07:00 are enhanced; other hours are standard.
- Saturday and Sunday: all hours are enhanced.
- Educational supervision: all hours at the standard rate.
- A finish time earlier than or equal to the start time means the shift runs past midnight.
- Worked example: weekday 18:00–02:00 = 1h × £105 + 7h × £157 = £1,204.00.
- Open questions (make these configurable): grade-based rates, bank holidays, educational supervision rate.

## Activities and presets

Activities: Weekday extra session, Weekday evening session, Weekend WLI, Educational supervision, Other.

Presets (one tap fills activity, start, end): AM session 08:00–13:00 · PM session 13:00–18:00 · All-day list 08:00–18:00 · Evening list 18:00–21:00 · Extended evening 18:00–02:00 · Weekend WLI 08:00–18:00 (moves the date to the last Saturday if today is a weekday).

Cost codes: Waiting list specific, Core anaesthetics, Obstetric anaesthesia, Education & training.

## Automatic checks (shown on the form and in the verifier queue)

- `bad`: submitted more than 30 days after the shift
- `bad`: shift date in the future
- `warn`: Weekend WLI claimed on a weekday
- `warn`: shift longer than 12 hours
- `bad`: overlaps another claim by the same clinician on the same date

Only claims with no warnings can be verified in bulk.

## Data model (suggested)

- `profiles`: id (auth user), full_name, email, role, grade, esr_number
- `claims`: id, clinician_id, activity, work_date, start_time, end_time, details, cost_code, status, std_hours, enh_hours, amount, submitted_at, primary_by, primary_at, final_by, final_at, query_text, query_by, query_at
- `claim_events`: id, claim_id, actor_id, action, note, created_at. **Append-only:** revoke update/delete; write events from database triggers or security-definer functions, never from the client.
- `notifications`: id, recipient_id or recipient_role, claim_id, text, read_at, created_at
- `settings`: rates, enhanced window, 30-day limit, cost codes

Compute hours and amount on the server from `lib/rules.ts`; never trust amounts sent by the client.

## Notifications

In-app inbox now (as in the prototype). Design a single `notify()` function so Teams and NHS.net email (Microsoft Graph) can be added later. Keep pay amounts out of message text.

- Submitted or resubmitted → primary verifiers
- Primary verified → final verifiers
- Final verified, or queried → the clinician

## Screens (see prototype)

- Clinician: Home (approved in last 30 days, in progress, counts by status, quick-claim presets, recent claims), New claim (form + live pay receipt + checks), My claims, Inbox
- Verifiers: Overview (waiting for you, approved 30 days, in pipeline, median time to green, weekly spend chart by status, spend by activity, needs attention), Verify queue (filters, search, select clean claims, bulk verify, claim side panel with pay, checks, audit trail, verify/query), Inbox
- Payroll export (final verifier): CSV columns `ESR, Name, Grade, Date, Start, End, Activity, Standard hrs, Enhanced hrs, Amount, Cost code, Final verified by, Final verified at` — a real file download

## Design

Clean, simple and clinical; keep each screen to what the user needs to act. White surfaces on a cool light grey background `#f6f7f8`, white sidebar, hairline borders `#e7eaed`, ink `#1b2228`, muted `#6c7680`. One accent: teal `#0d8a80`, used for every primary action and the active nav item. Font: Public Sans; headings semibold, not bold (page title 24px). Status is a small coloured dot plus a word, never a filled pill or coloured border: red `#c8414d`, amber `#d39200`, green `#2e8b57`, queried `#6b52b8`. Charts use a teal ramp (darker = further verified). No shadows on cards, glows, gradients, monospace numbers or explanatory footnotes. Demo user switching is a single dropdown. Phone layout uses a bottom tab bar.

## Compliance to design for

UK GDPR (data minimisation, no patient identifiers, retention period setting, subject access export), MFA via SSO, encryption, append-only audit log, UK data residency. Trusts will ask for DSPT, Cyber Essentials Plus and possibly ISO 27001 from us as supplier.

## Definition of done for tonight

1. Sign in, and see the right screens for each role (seed one user per role plus sample clinicians)
2. Submit, check, verify (red → amber → green), query and resubmit, all saved in Supabase
3. Two-person rule and green-lock enforced in the database
4. Audit trail recorded and shown in the claim panel
5. Payroll CSV downloads
6. `lib/rules.ts` unit tests pass, including the £1,204 worked example
7. Deployed to a Vercel preview URL
