# OPFC Connect — Claude Code Project Brief

## What This Is
A full-stack Progressive Web App for **Oasis Pailles Football Club** (Pailles, Mauritius).
Built for the club's daily operations AND as a Year 3 BSc dissertation project.

**Student:** Amyaaz Aumeer | ID: 2400223  
**Supervisor:** Dr Santally  
**Dissertation Title:** "Developing a Progressive Web Application for Football Academy Management with Role-Based Access Control"  
**Submission:** 5 April 2027

---

## Live URLs
- **Production:** https://opfc-connect-9mlf.vercel.app
- **GitHub:** https://github.com/amyaaz22/Mobile-Applications---LLC2071Y---OPFC-Connect
- **Supabase Project:** https://vesfyvzahggbckpnoteh.supabase.co

## Deployment
- Push to GitHub main → Vercel auto-deploys (takes ~1 min)
- Always run `npm run build` locally before pushing to catch errors
- Environment variables are set in Vercel dashboard (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY)
- **Before this deploys correctly, run `schema_v3_additions.sql` through `schema_v17_additions.sql` in the Supabase SQL Editor**, in order (all additive — safe on the live DB, and all already applied on the live project as of this writing). v3 adds expenses/income/inventory tables, fixes a profile role-escalation hole, widens payments.type, converts point_rules/global_awards category columns to arrays. v4 frees players.position / announcements.tag / inventory_items.condition from their old CHECK constraints (Club Settings → Dropdown Lists now owns those lists), seeds the new dropdown-list keys, and adds profiles.permissions for granular admin access. v5 adds the field_sheets table (Field Sheets feature). v6 adds payments.reference (optional transaction ref), income.receipt_url, a private `receipts` storage bucket for expense/income attachments, and seeds categories/fees/club_info if missing. v7 adds the `audit_log` table (Super Admin panel's Activity Log). v8 adds income.donor_profile_id (optional link from a donation to the parent who made it, for the Statement of Account). v9 extends `handle_new_user` to also log new signups into `audit_log` (self-registration doesn't go through the app's own `logAudit()`). v10 adds `players.enrollment_status` ('trial'|'active') for the trial-session onboarding flow. v11 fixes two production bugs found in a code audit: `protect_profile_role` was keyed on `auth.uid()`, which is NULL for service-role requests — this silently reverted the role/permissions set by `/api/staff/invite` (a service-role route) back to the trigger's "no admin found, keep old value" branch, so every invited coach landed back on the default `parent` role until manually promoted again; the trigger now also allows `auth.role() = 'service_role'` through. It also adds the missing `income` RLS SELECT policy for `donor_profile_id = auth.uid()` — without it, a parent's Statement of Account silently showed Rs 0 in donations with no error, because the only existing `income` policy was the admin/coach "manage all" one. v12 promotes `assigned_categories`/`permissions` from a UI-level convenience to a real RLS boundary — see RBAC notes below for the design and its two SQL helper functions (`has_area_permission`, `in_category_scope`). v13 adds `player_applications`/`player_application_children` (public self-service registration — see "Player Registration" below) with public insert-only RLS and coach-read/coach-write policies gated by the new `registrations` permission area. v14 adds the Drill Library (phase 1 — see "Drill Library" below): `drills`, plus `training_materials`/`material_chunks` for a future AI-assisted extraction phase, all gated by the new `drill_library` permission area; read stays broad for any coach/admin, writes require the area. v15 adds `session_drills` (Session Plan — assigning Drill Library entries to a specific training session, in order), gated by the `sessions` permission area, not `drill_library`, since assigning is part of session planning done from the session detail page. v16 adds the `registration_window_open()`/`registration_window_status()` helper functions (an optional opens_at/closes_at window on a public form, enforced at the RLS layer, not just hidden client-side — see "Registration Windows" below), tightens `player_applications`/`player_application_children`'s public-insert policies to require the window, and adds `coach_applications` (public self-service "apply to coach" — see "Coach Applications" below) with the same window-gated public-insert pattern. v17 fixes four RLS policies found broader than any real call site needs, caught by an external security review querying the live, deployed `pg_policies` directly rather than reading the schema files — see "Security Fixes (v17)" below for the full writeup: `attendance` INSERT had no check at all (`with_check: true`, literally "anyone"); `training_sessions` had an unauthenticated, unused read-by-scan-token policy that leaked every live scan token in plaintext; `profiles` SELECT let any signed-in parent/player enumerate every other user's email/name/permissions; `fan_card` SELECT was a redundant broad-read on top of two policies that already covered every real reader.
- Coach/parent invites (Staff & Parents page — "Invite Coach"/"Invite Parent", "Grant Access"/"Send Invite to Selected", "Approve & Invite") are sent via **Resend**, not Supabase Auth's own built-in email (which stayed rate-limited on the default SMTP — see the TODO history below for the earlier Brevo plan this replaces). `/api/staff/invite` still creates the account the same way as before, via `admin.auth.admin.generateLink({ type: 'invite', ... })` instead of `inviteUserByEmail()` — functionally the same GoTrue invite flow (same unconfirmed-user + magic-link mechanics), but `generateLink()` only *returns* the action link instead of also emailing it, so Supabase's own rate-limited email is never sent at all; `src/lib/resend.ts` sends a branded email with that link instead. **Requires `RESEND_API_KEY`** to be set in Vercel's environment variables (get one from resend.com → API Keys) — without it, the invite still creates the account and sets the role, but the route returns a `warning` with the raw invite link to share manually instead of silently failing. Optional `RESEND_FROM_EMAIL` overrides the sender once a real domain is verified in the Resend dashboard (defaults to Resend's shared sandbox sender, which needs no domain verification but has best-effort deliverability — fine for the admin-only usage so far, but verify a real domain before parent invites go out at volume). Implemented but not yet tested against a live Resend key/account — same "decided but not yet wired up to a real account" status the Brevo plan was in before this.

---

## Tech Stack
| Layer | Technology |
|---|---|
| Frontend | Next.js 14 (App Router), TypeScript, Tailwind CSS |
| Backend | Supabase (PostgreSQL + Auth + Storage + RLS) |
| Hosting | Vercel (free tier) |
| Charts | Recharts |
| PDF | jsPDF + html2canvas |
| QR | html5-qrcode + qrcode |
| Excel | SheetJS (xlsx) |
| PWA | Custom service worker in public/sw.js |

---

## Design System
- **Primary bg:** `#0D1B2A` (navy)
- **Accent:** `#4EC6C6` (teal)
- **Font:** Inter (body), Barlow Condensed (headings/numbers)
- CSS classes: `card`, `card-hover`, `btn-primary`, `btn-secondary`, `btn-danger`, `input`, `label`, `badge`, `section-title`, `page-title` — all defined in globals.css

---

## Architecture Decisions (CRITICAL)
1. **All auth is 100% client-side** — middleware.ts does NOT check sessions server-side (caused cookie issues with Vercel). All role checking happens in `CoachGuard`, `ParentGuard`, `PlayerGuard` client components.
2. **All dashboard pages are `'use client'`** — no server components for data fetching. Use `createClient()` from `@/lib/supabase/client` everywhere.
3. **After login:** `window.location.href = '/'` — hard reload, not router.push
4. **Server client** (`@/lib/supabase/server`) is ONLY used in API routes.
   Its cookie adapter MUST use the `get`/`set`/`remove` shape, not
   `getAll`/`setAll` — see the critical bug writeup at the top of "Current
   Known Issues / TODO" below before touching this file; the two shapes
   look equally plausible but only one actually works with the
   `@supabase/ssr` version this project has pinned.
5. **Never include `ovr` in player_stats upsert** — it's a GENERATED ALWAYS column.

---

## User Roles
| Role | Access | Dashboard |
|---|---|---|
| `admin` | Everything, incl. Staff & Parents page | /coach/* |
| `coach` | Club data (see note below) | /coach/* |
| `parent` | Their child only | /parent/* |
| `player` | Their own data | /player/* |

**To set the first admin:** `UPDATE public.profiles SET role = 'admin' WHERE email = 'aumeeramyaaz@gmail.com';` — after that, use **Staff & Parents** (`/coach/staff`, admin-only) to invite or promote further coaches; no more manual SQL needed.

**RBAC notes (relevant to the dissertation writeup):**
- `profiles.role` is protected by a `BEFORE UPDATE` trigger (`protect_profile_role`, added in `schema_v3_additions.sql`) — a signed-in user cannot grant themselves a higher role by calling `supabase.from('profiles').update({ role: 'admin' })` directly; only an existing admin's update is honored. This closed a real self-escalation hole that existed in `schema_v2.sql`. The trigger also honors `auth.role() = 'service_role'` (added in `schema_v11_additions.sql`) — `auth.uid()` is NULL for requests made with the service-role key (no user JWT), so before v11 the trigger was silently reverting the role/permissions changes made by service-role API routes like `/api/staff/invite`. Any future server-side route that updates `role`/`permissions` with the service-role client relies on this.
- `profiles.assigned_categories` (text[]) scopes *which categories' data* a coach sees — soft UI filtering via `useScopedCategories()` (`src/hooks/useScopedCategories.ts`, wired into Players, Sessions list/create, Attendance, Points, Announcements: filter chips/lists + narrowed "create" dropdowns, "All" hidden once scoped) **and**, since schema v12, a real RLS boundary. Null/empty = unrestricted (default for every account). A row is in scope if the viewer is unscoped, the row's own category is null/`'All'`, or it's literally in the viewer's `assigned_categories` — see `in_category_scope(row_category text)` / `in_player_category_scope(player_id uuid)` in `schema_v12_additions.sql`, which mirror `useScopedCategories()`'s `inScope()` exactly. Applied to `players`, `guardians` (via their player), `training_sessions`, `announcements` (SELECT + every write), and `attendance` (SELECT only — see below). **Deliberately left unscoped:** `point_rules`/`player_points`/`global_awards` (the leaderboard is club-wide by design — scoping it would break that feature for every viewer, not just the acting coach) and `player_stats` (only ever touched from the already-`players`-gated player detail page, no separate scoping surface exists in the UI for it).
- `profiles.permissions` (text[], v4, greatly expanded in v7) is granular **feature/page access control** — *which areas of the app* an account can reach at all — and, since v7, applies to **both `admin` and `coach`** accounts (originally admin-only). See `src/lib/permissions.ts` for the full area list (`PERMISSION_AREAS`, 18 areas — one per page/module: players, registrations, sessions, attendance, field_sheets, drill_library, analytics, leaderboard, points, announcements, finance, payments, income, expenses, inventory, settings, staff, system) and `hasPermission()`. Null/empty = unrestricted (the default — every existing account, admin or coach, keeps full access until deliberately narrowed). `staff` and `system` are hard-locked to `role==='admin'` in `hasPermission()` regardless of the permissions list — a coach can never be granted staff management or the Super Admin panel. Only an *unrestricted admin* can change anyone's `role` or `permissions` at all — including narrowing a coach — enforced by the same `protect_profile_role` trigger (extended in v4); a narrowed account can never grant itself (or anyone) more access. Enforced client-side via `usePermissionGuard(area)` at the top of every gated page, plus a matching filter in both `Sidebar.tsx` and `MobileNav.tsx` — **and, since schema v12, at the RLS layer too** via the SQL equivalent `has_area_permission(area text)` (keep the two in sync if `PERMISSION_AREAS` or its admin-only areas ever change).
  - **Self-lockout guard:** the Staff & Parents permission chips are disabled on the viewer's own row (`c.id === viewerId`), and `togglePermission()` itself refuses a self-target — an unrestricted admin narrowing *themselves* would otherwise instantly lock them out of Staff & Parents with no in-app recovery path (this happened once in production; recovered via direct Supabase access, see git history around the fix).
- **RLS boundary design (schema v12):** mapped against every actual read/write call site in the app before writing a single policy (findings below), rather than gating tables symmetrically by area — a uniform "SELECT and write both require the area" rule would have broken real features. The rules that came out of that trace:
  - **Read stays broad**, gated only by `role in ('admin','coach')` (plus category scope where it applies) — never by a specific permission area. Several pages legitimately read across feature boundaries: Finance reads payments+income+expenses, Analytics reads attendance+players, Field Sheets reads players for its roster picker, Staff & Parents' Export Contacts reads guardians. `permissions` in this app is about *which pages/actions* an account can reach, not information-hiding between staff, so gating SELECT by area would only break things, not add security.
  - **Write (insert/update/delete) is gated by `has_area_permission(area)`** — this is where the real gap was: a restricted account could previously still mutate any table via a raw API call regardless of what the UI hid from them (the exact class of bug schema v11 fixed for `/api/staff/invite` specifically, generalized here to every table).
  - **Attendance writes are deliberately ungated** by area or category: the two real write paths are the QR scanner (`/scan`, `/scan/live` — intentionally ungated by any permission area today) and the Sessions-detail register (gated by `sessions`, not `attendance` — the dedicated Attendance page is read-only analytics). Gating attendance writes by an area no write path actually requires would only break scanning/session management.
  - **A few tables have a narrow OR-fallback** where one page's write genuinely spans two areas: `payments` insert also allows a `players`-permitted account to create only the `type='entry'` row that player registration/import/trial-conversion auto-creates; `player_points` delete also allows a `players`-permitted account to remove a one-off award from the player detail page; `guardians` writes allow either `players` (player edit page) or `staff` (Staff & Parents' contact management); `profiles` update allows a `players`-permitted account to complete the "auto-link parent account" step (see "How Parent Linking Works") — but *only* by setting `role` to `'parent'` on a row whose role is already `'parent'`, so it can never actually change anyone's role (the `protect_profile_role` trigger's own admin-only check still independently guards every real role/permissions change).
  - Validated by impersonation testing directly against production (`set local role authenticated` + `set_config('request.jwt.claim.sub', ...)`, wrapped in `begin`/`rollback`) against a real narrowed coach account, a real unrestricted admin, and a real parent account before calling it done — not just read from the policy source.
- **Activity log (`audit_log` table, v7):** append-only trail of significant actions (`src/lib/audit.ts`'s `logAudit()`), admin-only readable via RLS. Covers create/update/delete/invite/promote/demote/award across players, sessions, field sheets, point rules/awards, payments, expenses, income, inventory, announcements, settings, and staff changes. Deliberately *not* logged: individual QR attendance scans (already carry `scanned_by`/`scanned_at` on the row itself), Field Sheet per-cell autosaves, routine session status toggles, category-scope toggles, and one-off point-award deletions — kept out to avoid drowning the log in low-signal noise. Viewed in the **Super Admin** panel (`/coach/admin`, area `system`, admin-only) alongside an Accounts tab (every profile + `last_sign_in_at`/`email_confirmed_at` pulled from Supabase Auth via `/api/admin/users`, a service-role API route).

---

## Key File Structure
```
src/
  app/
    (auth)/login, register, forgot-password
    apply/                 — Public, no-login player registration form (see "Player Registration" below) — replaces the club's old Google Form. Gated by the player_registration window (see "Registration Windows" below)
    apply/coach/            — Public, no-login coach application form (see "Coach Applications" below). Gated by the coach_registration window
    coach/
      page.tsx              — Dashboard
      players/page.tsx      — Player list, category filter, Excel export, "Download All Cards" (bulk PDF), "Trial" badge for trial players
      players/[id]/page.tsx — Player detail + stats editor + QR + "Convert to Full Member" banner for trial players
      players/[id]/edit/    — Edit player + guardian
      players/new/          — Register new player (3-step) — optional "trial session" checkbox skips the entry fee until converted
      players/import/       — Bulk Excel import, optional Photo URL column (direct image link or Google Drive share link — auto-converted, fetched, and re-uploaded like a normal photo upload)
      registrations/         — Review queue (area 'registrations') for public /apply submissions — edit, approve (creates the real player+guardian, optional trial), or reject each child individually. See "Player Registration" below
      sessions/page.tsx     — Sessions list
      sessions/[id]/        — Session detail + Session Plan (assign/reorder drills from the Drill Library) + attendance register
      sessions/new/         — Create session
      drills/               — Field Sheets: drill worksheets (roster + custom columns), fillable in-app, Excel + printable PDF export
      drill-library/        — Drill Library (phase 1, area 'drill_library'): shared, searchable drill database — browse/filter, add/edit/delete. See "Drill Library" below for the planned AI-assisted extraction phase
      attendance/           — Attendance overview
      analytics/            — Analytics dashboard (charts)
      leaderboard/          — Points leaderboard
      points/               — Award points (rule-based batch + one-off custom) + manage rules
      payments/             — Fee tracking (By Player grid + full ledger, Record Payment modal — status can be Paid/Pending/Overdue, and the month picker lets you create a standalone due for any past month)
      finance/              — Bird's-eye money dashboard: fees + income − expenses, trend chart
      income/               — Donations / sponsorships / fundraising income
      expenses/             — Club expenses (referee fees, transport, equipment, …)
      inventory/            — Kit/equipment tracking, low-stock alerts
      staff/                — Admin-only: invite/promote coaches, manage parent contacts (edit guardian info inline, grant/revoke a parent's account access per child, bulk-select guardians for Export Selected / Send Invite to Selected — see "Parent Account Management" below), granular permission chips per coach/admin, "Export Contacts" (.vcf) for bulk-importing parent numbers into coaching staff phones, Applications tab (area 'staff') to review/approve/reject public /apply/coach submissions — see "Coach Applications" below
      announcements/        — Post/delete announcements
      settings/             — Club settings (logo, categories, fees) + Public Registration Links (opens_at/closes_at window for /apply and /apply/coach, see "Registration Windows" below) + Dropdown Lists (positions, guardian relationships, announcement tags, payment methods, expense/income/inventory categories, inventory conditions — every dropdown in the app that used to be hardcoded)
      admin/                — Super Admin panel (area 'system', admin-only): Accounts tab (every profile + last sign-in/email-confirmed from Supabase Auth) + Activity Log tab (audit_log, filterable by entity)
      profile/              — Coach profile
    parent/
      page.tsx              — Parent dashboard (incl. points total)
      card/                 — Pass card + Fan card
      schedule/             — Training schedule
      attendance/           — Attendance history + chart
      leaderboard/          — Club leaderboard (own player highlighted)
      statement/            — Statement of Account: outstanding balance, all payments (entry/monthly/other) for their child, their own linked donations, Excel export
    player/
      page.tsx              — Player dashboard (incl. points total)
      card/                 — Player card view
      schedule/             — Schedule
      attendance/           — Attendance
      leaderboard/          — Club leaderboard (own player highlighted)
    scan/
      page.tsx              — QR scanner (requires login). Caches the session list + active roster to localStorage on every successful online load and falls back to that cache when offline — the service worker deliberately never caches supabase.co requests, so without this the session picker (and player lookup during a scan) went permanently blank with no connectivity. Offline scans queue in IndexedDB and are de-duplicated against the queue itself before being added (mirroring the online path's existing-row check); the foreground sync loop removes each record from the queue once it syncs successfully or permanently fails (e.g. its session was deleted, a Postgres FK violation), rather than only the service worker's background `sync` event doing so — that event isn't supported on every browser (iOS Safari has no Background Sync API at all), so already-synced scans used to keep getting re-submitted forever
      live/page.tsx         — Live scanner (NO login, token-based) — note: does not yet have the same offline cache fallback as page.tsx above
    api/
      attendance/sync/      — Offline sync endpoint
      scan/verify/          — Live scanner token verification
      staff/invite/         — Admin-only: service-role invite (creates auth user + sets role)
      admin/users/           — area 'system'-only: service-role account list (profiles + Supabase Auth last_sign_in_at/email_confirmed_at)
  components/
    RegistrationGate.tsx    — useRegistrationWindow() hook + RegistrationClosedNotice — shared by /apply and /apply/coach to check/display the registration_window_status() RPC result, see "Registration Windows" below
    Leaderboard.tsx         — Shared leaderboard (used by coach/parent/player pages)
    ReceiptLink.tsx         — Opens an expense/income receipt via a short-lived signed URL (private `receipts` bucket)
    layout/
      Sidebar.tsx           — Desktop sidebar nav (full list), filters every item by hasPermission() (admin AND coach)
      MobileNav.tsx         — Mobile bottom nav: a short "quick access" bar (4 items, per src/lib/navItems.ts's *PrimaryHrefs) plus a "More" sheet — a full-screen grid of every permitted page, same filtering as Sidebar. Both Sidebar and MobileNav read from the same src/lib/navItems.ts nav lists so they can't drift apart again (MobileNav used to hardcode its own short list independent of Sidebar's, silently falling behind every time a page was added — by the time this was caught, most of the app, worst for an unrestricted admin with every area, was unreachable on mobile with no way to navigate to it at all)
      OnboardingGate.tsx    — Blocking install-app + enable-notifications step shown once per browser right after a user first reaches their dashboard (any role). See "Onboarding Gate" below
      CoachGuard.tsx        — Auth guard for coach pages
      ParentGuard.tsx       — Auth guard for parent pages
      PlayerGuard.tsx       — Auth guard for player pages
    cards/
      PassCard.tsx          — Club pass card (front + QR back) PDF — also reused off-screen for the bulk "Download All Cards" export
      FanCard.tsx           — Parent-customisable fan card
      PlayerCard.tsx        — FIFA-style card (kept for reference)
    charts/
      AttendanceChart.tsx   — Recharts bar chart
    scanner/
      QRScanner.tsx         — Camera QR scanner component
    ListEditor.tsx          — Reusable add/rename/remove chip list editor, used by every Dropdown Lists section in Club Settings
    PWAInit.tsx             — Registers service worker
  lib/
    supabase/
      client.ts             — Browser client (use everywhere)
      server.ts             — Server client (API routes only)
    navItems.ts             — Single source of truth for every role's nav (coachNav/adminOnlyNav/parentNav/playerNav + coach/parent/playerPrimaryHrefs for MobileNav's quick-access bar) — shared by Sidebar.tsx and MobileNav.tsx so they can't drift apart
    permissions.ts          — PERMISSION_AREAS (18 areas) + hasPermission() for admin AND coach granular access (see RBAC notes)
    audit.ts                — logAudit() — fire-and-forget insert into audit_log, used across most mutating actions
  hooks/
    usePWA.ts               — Online/offline + install prompt
    useConfigList.ts         — Fetches one admin-configurable dropdown list from club_settings
    useScopedCategories.ts   — assigned_categories UI scoping (visibleCategories/scopedCategories/inScope)
    usePermissionGuard.ts    — Redirects an account (admin or coach) away from a page their `permissions` doesn't cover
  types/
    database.ts             — TypeScript types
  middleware.ts             — Minimal: no redirects, just passes through
public/
  sw.js                     — Service worker (PWA offline)
  manifest.json             — PWA manifest
  icon-192.png, icon-512.png
supabase/
  schema_v2.sql             — Base schema (already applied — run once on a fresh project)
  schema_v3_additions.sql   — Additive migration: money/inventory tables, RBAC fix, multi-category (run in Supabase SQL Editor)
  schema_v4_additions.sql   — Additive migration: frees position/tag/condition columns for Dropdown Lists, seeds them, adds profiles.permissions (run AFTER v3)
  schema_v5_additions.sql   — Additive migration: field_sheets table (run AFTER v4)
  schema_v6_additions.sql   — Additive migration: payments.reference, income.receipt_url, private `receipts` storage bucket, seeds categories/fees/club_info if missing (run AFTER v5)
  schema_v7_additions.sql   — Additive migration: audit_log table (append-only, admin-only read) for the Super Admin panel's Activity Log (run AFTER v6)
  schema_v8_additions.sql   — Additive migration: income.donor_profile_id, optional link from a donation to the parent's account (run AFTER v7)
  schema_v9_additions.sql   — Additive migration: handle_new_user also logs new signups into audit_log (run AFTER v8)
  schema_v10_additions.sql  — Additive migration: players.enrollment_status ('trial'|'active') for trial-session onboarding (run AFTER v9)
  schema_v11_additions.sql  — Additive migration: protect_profile_role trigger now also honors auth.role()='service_role' (fixes invite role reversion), adds the missing income RLS SELECT policy for donor_profile_id (run AFTER v10)
  schema_v12_additions.sql  — Additive migration: promotes assigned_categories/permissions from UI convenience to a real RLS boundary — has_area_permission()/in_category_scope()/in_player_category_scope() helpers, rewritten write-access policies across ~15 tables, search_path hardening on 4 pre-existing functions, and revokes the new helpers' implicit PUBLIC execute grant (run AFTER v11; see RBAC notes for the full design)
  schema_v13_additions.sql  — Additive migration: player_applications/player_application_children tables for public self-service registration — public insert-only RLS (no SELECT for anon/authenticated), coach/admin read+write gated by the new `registrations` permission area (run AFTER v12; see "Player Registration" below)
  schema_v14_additions.sql  — Additive migration: Drill Library phase 1 — drills, training_materials, material_chunks tables, all gated by the new `drill_library` permission area (run AFTER v13; see "Drill Library" below)
  schema_v15_additions.sql  — Additive migration: session_drills — assigns Drill Library entries to a specific training session, in order (Session Plan), gated by the `sessions` permission area (run AFTER v14; see "Drill Library" below)
  schema_v16_additions.sql  — Additive migration: registration_window_open()/registration_window_status() helpers (opens_at/closes_at window on a public form, enforced via RLS), tightens player_applications/player_application_children's public-insert policies to require the window, and adds coach_applications (public self-service "apply to coach") with the same pattern (run AFTER v15; see "Registration Windows" and "Coach Applications" below)
  schema_v17_additions.sql  — Corrective migration: fixes four over-broad RLS policies found by an external security review of the live, deployed policies (run AFTER v16; see "Security Fixes (v17)" below)
```

---

## Database Tables
| Table | Purpose |
|---|---|
| `profiles` | Auth users + roles. `assigned_categories` (text[]) = soft coach scoping (see RBAC notes above) |
| `players` | Player records (player_code auto-generates as OPFC-001). `enrollment_status` (v10, `'trial'|'active'`, default `'active'`) — a trial player skips the auto-created entry fee until converted from their detail page (see Key File Structure) |
| `guardians` | Parent/guardian linked to player (no unique constraint on player_id — always check-then-write, never upsert on it) |
| `player_stats` | Monthly ratings PAC/SHO/PAS/DRI/DEF/PHY + OVR (generated) |
| `training_sessions` | Sessions with scan_token for live scanner |
| `attendance` | QR scan records |
| `payments` | `type` in `entry` / `monthly` / `other`; has `method` column and an optional `reference` (bank transfer ref / Juice transaction ID / etc, freeform, never required). Entry-fee row auto-created (status `pending`) on player registration and import |
| `expenses` | Club spending: referee fees, transport, equipment, etc. `receipt_url` (optional) is an object path in the private `receipts` storage bucket, not a public URL — view via `ReceiptLink` (signed URL) |
| `income` | Donations, sponsorships, fundraising — anything that isn't a player fee. Same optional `receipt_url` convention as `expenses`. `donor_profile_id` (v8, optional) links a donation to the parent's account so it shows on their Statement of Account — set via a select in the Record Income form when a parent profile exists. RLS: admin/coach have full access, and (since v11) a parent can `select` their own linked donations via `donor_profile_id = auth.uid()` |
| `inventory_items` | Kit/equipment: quantity, condition, `min_stock` drives the low-stock flag, optional `assigned_to` player |
| `announcements` | Club-wide messages |
| `club_settings` | Dynamic config: categories (plain string array, e.g. `["U9","U13"]` — never `{name: ...}` objects), fees, club_info (logo_url), `player_registration`/`coach_registration` (v16, `{opens_at, closes_at}` ISO timestamps or null — see "Registration Windows" below) |
| `point_rules` | Definable point-earning rules. `category` is `text[]` — always an array, e.g. `['All']` or `['U9','U13']` |
| `player_points` | Individual point awards — rule-based or one-off (`rule_id` null, `note` holds the reason) |
| `global_awards` | Club-wide point events. `target_category` is `text[]`, same convention as `point_rules.category` |
| `fan_card` | Parent-customisable card data |
| `field_sheets` | On-field drill worksheets. `columns` (jsonb `[{key,label}]`) + `player_ids` (uuid[], ordered) define the grid; `data` (jsonb, `{player_id: {col_key: value}}`) holds the filled-in cells — one row per sheet, not a normalized cell table |
| `audit_log` | Append-only activity trail for the Super Admin panel. `actor_id`/`actor_name`/`actor_role`, `action` (create/update/delete/invite/promote/demote/award), `entity` (…/`account` for new signups, logged directly by the `handle_new_user` trigger since self-registration never goes through the app's `logAudit()`) + `entity_id`, human-readable `summary`, optional `metadata` jsonb. Admin-only read via RLS; any coach/admin (or the trigger, running as a security-definer function) can insert |
| `player_applications` | Guardian info from a public `/apply` submission (guardian_name, relationship, phone_primary/secondary, email, address_line1/2). One row per household submission, covering however many children were added. RLS: public insert gated by the `player_registration` window (v16, see "Registration Windows" below), SELECT/write restricted to admin/coach — see "Player Registration" below |
| `player_application_children` | One row per child on a `player_applications` submission (full_name, date_of_birth, school_grade, medical_conditions, takes_medication, `status` pending/approved/rejected, `resolved_player_id` once approved, `reviewed_by`/`reviewed_at`/`review_note`). Same public-insert RLS shape as `player_applications`; UPDATE/DELETE gated by the `registrations` permission area |
| `coach_applications` | A public `/apply/coach` submission (full_name, email, phone, date_of_birth, address, categories_interested text[], qualifications, experience, availability, motivation, `status` pending/approved/rejected, `reviewed_by`/`reviewed_at`/`review_note`, `resolved_profile_id` once approved). RLS: public insert gated by the `coach_registration` window (v16); SELECT/UPDATE/DELETE gated by the `staff` permission area, not read-broad like `player_applications` — see "Coach Applications" below |
| `drills` | Drill Library (v14): name, `categories`/`tags` (text[], same array convention as `point_rules.category`), `game_format` (Dropdown-List key `drill_game_formats`), `team_setup` (jsonb, freeform shape — not yet surfaced in the UI, reserved for the extraction phase), min/max players, duration, equipment, field_dimensions, description/setup_instructions/coaching_points, `source_material_id`/`source_page_range` (provenance once extraction lands), `status` draft/published (manual entries publish immediately; extraction will land as draft for review). Read: any coach/admin. Write: `drill_library` permission area |
| `training_materials` | Drill Library (v14): one row per source PDF for the planned extraction phase — title, total_pages, `status` pending/processing/done, processed_pages. Nothing writes to this yet (phase 1 ships the schema only) |
| `session_drills` | Join table (v15) assigning `drills` to a specific `training_sessions` row — the Session Plan a coach builds on the session detail page. `sort_order` (int) is the plan order (reorderable via up/down arrows); `unique(session_id, drill_id)` so the same drill can't be added twice to one session. Read: any coach/admin. Write: `sessions` permission area (not `drill_library` — assigning happens from session planning, same split as attendance writes being gated by `sessions`) |
| `material_chunks` | Drill Library (v14): one row per page-range of a `training_materials` PDF handed to a model for extraction — the "already gone through" tracker that makes re-running extraction resumable instead of repeating a chunk. Nothing writes to this yet |

---

## Current Known Issues / TODO
**Critical fix, found live in production:** every server-side API route
that gates on "is this caller signed in" — chiefly `/api/staff/invite` —
had *always* returned 401 "Not signed in" for every real attempt, in
production, since the route was written. Root cause: `src/lib/supabase/
server.ts`'s cookie adapter implemented `getAll`/`setAll` (the *modern*
`@supabase/ssr` API), but the version actually pinned in
`package-lock.json` and installed is `@supabase/ssr@0.3.0`, whose
`createServerClient` only recognizes the older `get`/`set`/`remove` shape
(confirmed directly from that package's own compiled source — it does
`typeof cookies.get === 'function'` internally, which is simply never true
for a `{getAll, setAll}` object). Neither shape errors or warns — the
adapter is just silently never called, so `auth.getUser()` always resolved
to no session server-side, even though the browser-side session was
completely fine (which is why everything else in the app — client-side
auth, every feature's own CoachGuard checks — kept working normally and
masked this for as long as it did). Caught when the user hit it live
clicking **Grant Access** for a parent (see "Parent Account Management"
below) and reported it directly with a screenshot showing "Not signed in".
Verified both the diagnosis and the fix with a temporary read-only
diagnostic route (never the real invite endpoint, to avoid any production
side effects while root-causing it) confirming `auth.getUser()` went from
always-null to correctly resolving the real signed-in user once `server.ts`
was switched to the `get`/`set`/`remove` shape — then independently
re-confirmed the same fix also resolved **two other routes that had the
identical, previously-unnoticed bug**: `/api/admin/users` (the Super Admin
panel's Accounts tab had *never* actually loaded any accounts in
production — always 401'd) and `/api/attendance/sync` (offline-synced
attendance rows had *never* actually gotten `scanned_by` set, silently
undermining the "scanned-by-provenance" guarantee documented elsewhere in
this file as already fixed — it never was, until now). All three routes
share the one `createClient()` function, so the one-file fix covers all of
them. **Action needed:** none of the invites anyone has "sent" from this
app before this fix actually created an account (every invite attempt
silently failed server-side) — if the club believes a coach or parent was
invited previously and never got the email, that's why; re-invite them now
that this is fixed.

Most recent round: Registration Windows + Coach Applications (schema v16 —
see those sections above for the full design). Built in direct response to
the club wanting control over `/apply` being open to spam at all times, plus
wanting the same kind of controlled, reviewed intake for new coaches that
`/apply` already gives players. Caught and fixed a real bug in the new
`/apply/coach` form during verification: an empty (optional) Date of Birth
field was submitted as `''` rather than `null`, which Postgres rejects for
a `date` column (`invalid input syntax for type date`) — every submission
that left DOB blank would have silently failed with a generic "could not
submit" toast. Verified end-to-end against production via Playwright
(anonymous submission → window-open and window-closed RLS behavior,
confirmed via both the UI and direct impersonation queries → appears
correctly in Staff & Parents → Applications). One piece was reviewed but
not exercised live: clicking **Approve & Invite** itself was blocked by
the session's own auto-mode safety classifier (creating a real Supabase
Auth user + sending a real invite email is a production side effect it
flags as destructive) — its code is a direct structural match to
`InviteModal.send()`'s already-proven call to the same `/api/staff/invite`
endpoint, so it's reviewed-confident rather than click-tested; flag this
to the user if a live test of that one button specifically is wanted.

Fixed a real mobile-usability bug (reported directly by the club):
`MobileNav.tsx` hardcoded its own short nav list (4-5 items) completely
independent of `Sidebar.tsx`'s full list, and silently fell behind every
time a new page was added over the course of this build — by the time it
was caught, most of the app was unreachable on mobile with no way to
navigate to it at all, worst for an unrestricted admin (17 coach pages +
2 admin-only pages, only 5 reachable) but also true for parents/players
(missing Leaderboard, and for parents, Statement of Account too). Fixed
by extracting a shared `src/lib/navItems.ts` that both components now
read from (so they can't drift apart again), and giving `MobileNav` a
small quick-access bar plus a "More" sheet — a full-screen grid of every
permitted page, verified with real Playwright screenshots at a 390×844
mobile viewport for both an unrestricted admin and a parent account
before shipping, not just read from the code.

`assigned_categories` and `permissions` are now a real RLS boundary, not
just UI convenience (schema v12 — see RBAC notes above for the full
design and the read-broad/write-gated split that came out of tracing
every actual call site in the app). Validated against production with
impersonation queries for a real narrowed coach, an unrestricted admin,
and a parent account before shipping. Two accepted, documented gaps from
that design: a `players`-permitted coach can still update *other* fields
(not just `role`) on a `parent`-role profile while completing the
auto-link step (see RBAC notes' `profiles` bullet) — bounded to trusted
staff accounts and to profiles that are already `role='parent'`, so not
worth a trigger-level column-diffing guard for what it prevents; and
`fan_card` was left entirely out of this pass (no `PERMISSION_AREA` maps
to it — it's edited mostly from the parent side, not a gated coach page).

A second full audit (security, financial-logic, offline/PWA, general code
quality) found and fixed several real bugs, some already live in
production: invited coaches were silently reverted to `parent` by the
`protect_profile_role` trigger (`auth.uid()` is NULL for service-role
requests — see RBAC notes and schema v11 above) — every invite this
session was affected until fixed, so **any account invited before this
fix should have its role/permissions double-checked in Staff & Parents**;
a parent's Statement of Account always showed Rs 0 in donations because
`income` had no RLS policy letting a parent read their own linked rows
(schema v11); `/api/staff/invite` checked `role==='admin'` instead of
`hasPermission(caller,'staff')`, so a narrowed admin could still invite via
a raw API call; `demoteAdmin()` on the Staff page had no self-target guard
(unlike `togglePermission()`, fixed after an earlier real lockout); trial
players could still be charged an entry fee from the Payments grid before
conversion, and `convertToMember()` didn't check for an existing entry-fee
row, so a player could be double-charged; the Record Payment modal always
did a blind insert (unlike `markPaid()`), so re-recording a payment for a
player who already had one created a silent duplicate that inflated "Total
collected" and the ledger export (now soft-blocked with a confirmation
naming the existing row); the offline scanner's `handleScan()` queued every
scan unconditionally with no duplicate check (now checks the offline queue
itself first, mirroring the online path); the foreground sync loop never
actually removed synced records from IndexedDB at all — only the service
worker's background `sync` event did, which iOS Safari doesn't support —
so already-synced offline scans could be resubmitted forever (now fixed,
plus permanently-failed records, e.g. an FK violation from a deleted
session, are also dropped instead of retried forever); offline-synced
attendance rows never got `scanned_by` set, breaking the
scanned-by-provenance guarantee documented above (now set from the
authenticated session in `/api/attendance/sync`); and `/scan`'s
`fetchSessions()` could clobber a just-fetched, correct online session list
with stale cached data if the `localStorage.setItem` call itself threw
(private browsing, quota) — the cache write is now isolated from the fetch's
own catch block. Also: the payments ledger's flat `.limit(500)` silently
truncated both the Excel export and the "Total collected" figure once a
club passed 500 lifetime payment rows — now pages through in batches of
1000 instead; logout now goes through `window.location.href = '/login'`
everywhere (the coach Profile page previously used `router.push`, which
doesn't force the hard reload this app's auth model relies on — see
Architecture Decisions); and bulk player import's Photo URL feature now
verifies the fetched content is actually an `image/*` before uploading it as
a player's photo, instead of trusting whatever a share link happened to
return.

Also done since the last update: the Record Payment modal now has an
**Overdue** status option (alongside Paid/Pending) — combined with the
existing free month picker, this is how you create a standalone
past-due for a specific player and month (e.g. September ended unpaid);
the **QR scanner** (`/scan`) now caches the session list and active
roster to `localStorage` on every successful online load and falls back
to that cache when offline, fixing a real bug where the session picker
(and player lookup mid-scan) went permanently blank with zero
connectivity at the field — `/scan/live` (the no-login link-based
scanner) doesn't have this fallback yet; new account signups (via
`/register` or an invite) are now logged into `audit_log` automatically
by the `handle_new_user` trigger, and the Super Admin Accounts tab
flags accounts created in the last 7 days with a **New** badge — a true
push/email notification the instant someone signs up still needs the
Brevo SMTP/API setup to land first (see below), so this is in-app
visibility only for now, not a ping to your phone; bulk player import
(`players/import`) now accepts an optional **Photo URL** column — a
direct image link or a Google Form/Sheets-collected Google Drive share
link (auto-converted to a fetchable direct-view URL) — the photo is
downloaded and re-uploaded into the same storage bucket a manual photo
upload uses, falling back to storing the raw URL if the fetch is
CORS-blocked; Staff & Parents has an **Export Contacts** button that
downloads a standard `.vcf` file (`OPFC - <Guardian Name> (<Relationship>
of <Player Name>)`, Mauritius numbers auto-prefixed `+230`) for bulk-importing
every parent's number into coaching staff phones in one go; and players
can now be registered as a **trial** (`enrollment_status`) — no entry fee
charged, badged in the Players list, with a **Convert to Full Member**
button on their detail page that flips them to active and creates the
entry fee at that point, matching the club's real trial-session-then-
official-onboarding workflow.

Previously: parents now have a **Statement of Account**
(`/parent/statement`) — outstanding balance, total paid, total contributed,
and a chronological transaction list covering entry fee, monthly fees, and
any "other" payments for their linked player, plus their own donations
(when a coach links a donation to their account via the new optional
`donor_profile_id` on `income`, set from a dropdown in the Record Income
form). Excel export included; linked from the parent dashboard's Fee Status
card and the parent Sidebar. Granular `permissions` now covers 16
areas (one per page/module) instead of the original 4, and — the big
change — applies to **`coach` accounts too**, not just admin-narrowing;
every previously-ungated coach page now sits behind `usePermissionGuard`;
Staff & Parents has a matching permission-chip editor for coach rows
(with `staff`/`system` hard-excluded, since those stay admin-only no
matter what); a new **Super Admin panel** (`/coach/admin`, area
`system`) shows every account's role/permissions/assigned-categories
plus last sign-in and email-confirmed status (via Supabase Auth), and a
filterable **Activity Log** backed by the new `audit_log` table — most
create/update/delete/invite/promote/demote/award actions across the app
are now logged; `assigned_categories` coach scoping now extends beyond
the Players list to Sessions (list + create), Attendance, Points, and
Announcements via the shared `useScopedCategories()` hook; payments have
an optional `reference` field (bank transfer ref / Juice transaction ID
/ etc — never required, any method); expenses and income both support an
optional receipt/attachment upload (private `receipts` storage bucket,
viewed via a short-lived signed URL through `ReceiptLink`); and the
production `club_settings` table (which had no `categories`/`fees`/
`club_info` rows at all) now has sane defaults seeded. Also fixed: an
unrestricted admin could narrow their own `permissions` via the Staff
page and instantly lock themselves out with no in-app recovery path —
the chips (and `togglePermission()` itself) now refuse a self-target.

- [ ] Coach/parent invite emails now go through Resend instead of Supabase Auth's rate-limited default SMTP — see Deployment section for how (`generateLink()` + `src/lib/resend.ts`). Superseded plan, kept for history: Brevo (free forever, 300 emails/day, no custom domain required) was decided on earlier but never actually wired up (no account/SMTP key was ever entered into Supabase Auth → SMTP Settings) — Resend replaces that plan per direct instruction, not an addition alongside it. Still needs: a real `RESEND_API_KEY` entered into Vercel's environment variables (implemented against Resend's documented API but untested against a live key/account), and ideally a verified sending domain + `RESEND_FROM_EMAIL` before parent invites go out at real volume (the default sandbox sender works without one but has best-effort deliverability).
- [ ] No payment gateway yet (Stripe / MCB Juice) — payments are still manually recorded (now with an optional transaction reference field, see above, but no actual processing/reconciliation)
- [ ] Audit logging deliberately skips some routine/high-volume actions (QR attendance scans, Field Sheet cell autosaves, session status toggles, category-scope toggles, one-off point-award deletions, player stat edits) — extend `logAudit()` coverage if any of these turn out to need a trail too
- [ ] `/scan/live` (the no-login, link-based scanner) doesn't have the same offline localStorage cache fallback `/scan` now has — still needs live network to validate the token and load the roster
- [ ] New-account visibility is in-app only (Super Admin panel's "New" badge + Activity Log) — a real push/email ping to the admin the instant someone registers now has a transactional email API available (Resend, `RESEND_API_KEY` — see Deployment section) but nothing wires it up yet for this specific alert; needs either a Supabase Database Webhook or scheduled check calling `src/lib/resend.ts` (or a similar new helper) directly, since Resend only covers emails this app explicitly sends — not Supabase Auth's own templates (invite/confirm/reset), which is a separate, already-solved path
- [ ] Deferred as low-severity/code-quality from the second audit (not fixed this round): `/scan` has no `CoachGuard` wrapper of its own (relies on being unreachable without a session in practice); a few small duplicated UI bits (spinner markup, tooltip patterns) could be extracted into shared components; some dashboard summary cards don't live-refresh after a mutation elsewhere on the page (a manual reload picks up the change).
- [ ] `/apply` has no CAPTCHA or rate-limiting — same trust model as the old Google Form (anyone with the link can submit, vetted afterward by a coach). Revisit if spam submissions become a real problem.
- [ ] The Onboarding Gate's notification step only primes the browser's `Notification.requestPermission()` — there's no actual push-sending backend yet (VAPID keys, a subscriptions table, a send pipeline). Folds into the existing Resend/push TODO above once that infrastructure gets built (push itself is still a separate, not-yet-built piece from the email side Resend now covers).
- [ ] Drill Library phase 2 (AI-assisted extraction from the club's PDF coaching materials) — see "Drill Library" above for the planned model-agnostic extraction contract and the `material_chunks` tracker. Nothing writes to `training_materials`/`material_chunks` yet; phase 1 (manual add/edit/delete, browse/filter) is what's actually live.

---

## How Parent Linking Works
1. Coach registers player + enters parent email in guardian info
2. Parent creates account at /register with same email
3. Coach opens player edit → saves → system auto-links profile_id + sets role to 'parent'
4. Parent logs in → sees their child

**Or, proactively from Staff & Parents → Parents** (see "Parent Account
Management" below): staff invites the guardian directly and the new
account is linked immediately — no waiting on the parent to self-register
first.

---

## Parent Account Management
Staff & Parents → **Parents** tab does more than list contacts — each
guardian row supports editing, granting/revoking account access, and bulk
actions across a checkbox selection, all added in response to wanting
direct control over parent accounts from the same table that already shows
them, rather than only being able to invite a brand-new blank account from
the top of the page or wait on the self-register-then-auto-link flow above.

- **Edit** (pencil icon) opens a modal to change a guardian's full name,
  relationship (from the `guardian_relationships` Dropdown List), both
  phone numbers, and email — a direct `guardians` table update, same RLS
  policy ('players' or 'staff' permission) the player edit page's guardian
  section already relies on.
- **Grant Access** (shown when a row has no linked account) opens a modal
  pre-filled with the guardian's email if one's on file, or empty with a
  note if not — submitting invites them directly via the *existing*
  `/api/staff/invite` route (same endpoint "Invite Coach"/"Invite Parent"
  already use, with `role: 'parent'`) and immediately sets that guardian
  row's `profile_id` to the new account's id, skipping the self-register
  step in "How Parent Linking Works" above. If the email differs from what
  was on file, it's saved back to the guardian record too.
- **Revoke** (shown when a row has a linked account) clears that one
  guardian row's `profile_id` after a confirmation — it does **not** delete
  the underlying Supabase Auth account or touch its role, since the same
  parent may be linked to other children via their own separate guardian
  rows (one row per child, as the table already showed before this). A
  full "delete this parent's login entirely" is a bigger, separate action
  not exposed here.
- **Bulk selection**: a checkbox per row (+ select-all in the header),
  same pattern the Players page already uses. A selection bar offers
  **Export Selected** (same `.xlsx` shape as the existing "Export" button,
  just scoped to the selection) and **Send Invite to Selected** — invites
  every selected guardian that both lacks an account and has an email on
  file (sequential, same throttled-loop pattern as the existing bulk coach
  import), skipping and reporting a count for ones already linked or
  missing an email, rather than silently doing nothing for them.
- Verified against production using a disposable test player + guardian
  row created and deleted solely for this check (never a real family's
  data) — edit, bulk-select + Export Selected, and Revoke (using a
  harmless stand-in profile id) were all exercised live via Playwright
  against the real app; **Grant Access**/**Send Invite to Selected**
  themselves were reviewed rather than click-tested, since actually firing
  them creates a real Supabase Auth account and sends a real invite email
  (the session's own safety guard rightly blocks that as a production side
  effect during automated verification) — their code is a direct
  structural match to the already-proven `InviteModal.send()` call to the
  same `/api/staff/invite` endpoint.

---

## Live Scanner (No Login)
Sessions can generate a `scan_token` (UUID stored in DB).
Share URL: `/scan/live?session=SESSION_ID&token=SCAN_TOKEN`
- Works on any device without login
- Validates token server-side in `/api/scan/verify`
- Auto-awards attendance points if "Attendance" rule exists
- Use kiosk mode on Android for a dedicated scanner device

---

## Player Registration (Public Self-Service)
Replaces the club's old Google Form. `/apply` is a public, unauthenticated,
top-level route (not inside `CoachGuard`/`ParentGuard`/`PlayerGuard`) where a
guardian fills their contact info **once** and adds one repeatable "child"
card per player they're registering — instead of re-submitting the whole
Google Form per child. Submission writes to `player_applications` (one row,
the guardian info) + `player_application_children` (one row per child), via
schema v13.
- Submissions do **not** land directly in `players`/`guardians` — a coach
  reviews, optionally edits, and approves or rejects each child individually
  from `/coach/registrations` (area `registrations`, one of the 17
  `PERMISSION_AREAS`).
- **Approve** (`src/app/coach/registrations/page.tsx`) reuses the same logic
  as manual player registration: creates the `players` row
  (`enrollment_status` trial/active per a checkbox in the review UI, same as
  `players/new`), creates the `guardians` row from the application's
  guardian info, creates the `payments` entry-fee row unless trial (reading
  `club_settings.fees.entry`, same convention as `players/new`/import), then
  marks the child row `status='approved'` + `resolved_player_id` + reviewer/
  timestamp, and logs it via `logAudit()`. **Reject** just sets
  `status='rejected'` + an optional `review_note` and logs it.
- **RLS / the RETURNING gotcha (read this before touching `/apply`'s insert
  logic):** both tables' INSERT policy is public (`with check (true)`, no
  `TO` clause) so an anonymous submitter can write, but neither has a SELECT
  policy for `anon` — only `is_coach_or_admin()` can read. Postgres RLS
  evaluates a table's **SELECT** policy to authorize what an
  `INSERT ... RETURNING` clause returns, even though only `WITH CHECK`
  governs whether the insert itself is allowed to happen. In practice this
  means `supabase.from(...).insert(x).select().single()` (supabase-js sends
  `Prefer: return=representation`, i.e. adds `RETURNING`) throws `permission
  denied for function is_coach_or_admin` for an anonymous caller — even
  though the insert would otherwise succeed. The fix, used in `/apply/page.tsx`:
  generate the row's `id` client-side with `crypto.randomUUID()` and insert
  with a **plain `.insert(x)`, never `.select()`**, so supabase-js sends
  `Prefer: return=minimal` and no RETURNING/SELECT-policy check happens at
  all. Keep this in mind for any other public-insert table added later.
- No CAPTCHA or rate-limiting on `/apply` — same trust model the old Google
  Form had (anyone with the link can submit; a coach vets everything before
  it becomes a real player). Mitigated somewhat by the Registration Window
  below — an admin can close the link entirely outside active recruitment
  periods, cutting the window spam actually has to land in.

---

## Registration Windows
Both public self-service forms (`/apply` for players, `/apply/coach` for
coaches) can be scheduled open/closed from **Club Settings → Public
Registration Links** (area `settings`) — an optional `opens_at`/`closes_at`
pair per form, stored in `club_settings` under the keys `player_registration`
and `coach_registration` (schema v16). Added directly in response to the
club's concern that `/apply` sat open to the public at all times with no way
to stop it being hit (spam or otherwise) outside an actual recruitment push.

- **Enforced server-side, not just hidden in the UI.** The window check
  (`public.registration_window_open(p_key)`, a SECURITY DEFINER SQL
  function) is baked directly into `player_applications`/
  `player_application_children`/`coach_applications`'s public INSERT RLS
  policies — a closed window rejects the insert at the database level, so a
  scripted submission that bypasses the form entirely (curl, a bot hitting
  the REST API directly) is blocked exactly the same as one through the UI.
  This was the whole point of building it this way rather than just an
  `if (closed) hide the form` client-side check, which would do nothing
  against anything that isn't a browser loading the page.
- **No row configured for a key = unrestricted (open).** This is what kept
  `/apply` working exactly as it always had when v16 shipped — the window
  only starts restricting once an admin actually sets one from Settings.
  Either bound can be left blank for "no limit on that side" (e.g. only a
  `closes_at` with no `opens_at` = open now, closes on schedule).
- **`registration_window_status(p_key)`** is the read-side counterpart — a
  second SECURITY DEFINER function, grantable to `anon`, that returns
  `{open, opens_at, closes_at}` without exposing the rest of `club_settings`
  (whose own SELECT policy is `auth.uid() is not null`, i.e. NOT
  anon-readable — fees/categories/etc. aren't meant to be public). Both
  `/apply` and `/apply/coach` call it via `useRegistrationWindow()`
  (`src/components/RegistrationGate.tsx`) to show the real form when open,
  or a `RegistrationClosedNotice` (with the actual opens-on/closed-on date
  when one's configured) instead of a dead form when not.
- **"Close now"** on each card in Settings sets that form's `closes_at` to
  the current moment — the fast kill-switch for "stop accepting submissions
  immediately" without having to think in UTC or pick a date.
- Validated directly against production: RLS-impersonation queries
  (`set local role anon`, wrapped in `begin`/`rollback`) confirmed an
  anonymous insert is accepted with the window open and rejected
  (`insufficient_privilege`) with it closed, before this was considered
  done — not just read from the policy source.

---

## Coach Applications
`/apply/coach` is a public, unauthenticated, top-level form (same shape as
`/apply`, not inside any Guard) where a prospective coach submits their own
contact info, coaching interest/categories, qualifications, experience,
availability, and motivation. Replaces word-of-mouth/ad-hoc recruitment with
the same "submit → staff reviews → approve or reject" pattern `/apply`
already established for players — added together with Registration Windows
above in direct response to wanting the same kind of control over this new
form from day one, not retrofitted later.
- Submissions land in `coach_applications` (schema v16) — **not** directly
  as a `profiles` row. A `staff`-permitted admin reviews from **Staff &
  Parents → Applications** (`/coach/staff`, a new tab alongside
  Coaches/Parents) and either rejects it (optional reason, same UX as
  rejecting a player registration) or **Approve & Invite**s it.
- **Approving doesn't create the account from this table's own logic** — it
  calls the *existing* `/api/staff/invite` route (the same endpoint "Invite
  Coach" on the same page already uses) with the applicant's name/email and
  `role: 'coach'`, so there's exactly one code path in the app that actually
  creates a coach auth user + sets its role, not two copies to keep in sync
  (this is the same reasoning schema v11 and the RBAC notes document for why
  `/api/staff/invite` itself is careful about service-role vs. client
  writes). The application row is then updated to `status='approved'` with
  `resolved_profile_id` set to the new account's id, and logged via
  `logAudit()`. The invited coach starts with unrestricted default
  permissions, same as any other invite — narrow their access afterward
  from the Coaches tab same as usual.
- **Read is scoped to `staff`, not read-broad like `player_applications`.**
  This is a deliberate deviation from the "read stays broad for any
  coach/admin" convention the RBAC notes establish for `player_applications`
  — a prospective hire's personal contact/availability info has no reason to
  be visible to a coach who isn't involved in the actual hiring decision,
  unlike a player registration which is informational to the whole
  coaching staff. SELECT, UPDATE, and DELETE on `coach_applications` all
  require `has_area_permission('staff')`.
- Same RETURNING gotcha as `/apply` applies here (see "Player Registration"
  above) — `/apply/coach/page.tsx` generates its own id with
  `crypto.randomUUID()` and inserts with a plain `.insert(x)`, never
  `.select()`, since an anonymous submitter has no SELECT access on
  `coach_applications` and Postgres still evaluates that policy for an
  INSERT's implicit RETURNING.
- Gated by the `coach_registration` window exactly like `/apply` is gated
  by `player_registration` — see "Registration Windows" above.

---

## Security Fixes (v17)
An external security review (applying an IDOR/BOLA + business-logic abuse
checklist, the same class of methodology bug bounty hunters use) was run
directly against the live, deployed `pg_policies` on production — not
against the schema files in this repo, which is what caught these: all
four were already live on the production database, in some cases since
schema v2/v3, and none were visible from reading application code alone.

- **`attendance` INSERT had no check at all** (`with_check: true`,
  literally "anyone"). No DB trigger and no app-level gate backed it up —
  Supabase's anon key is public by design (shipped in every client
  bundle), so any unauthenticated request could `POST` a fabricated
  attendance row for any player at any session directly against the REST
  API, bypassing both `/scan` and `/scan/live` and their respective
  login/token checks entirely. Traced every real writer before fixing:
  `/scan` (`src/app/scan/page.tsx`) and `/api/attendance/sync` both write
  via a browser/cookie-session client subject to RLS — tightened to
  `is_coach_or_admin()`, which is exactly what both already assume true.
  `/api/scan/verify` (the `/scan/live` no-login path) writes via
  `createAdminClient()` — the service-role client, which bypasses RLS
  unconditionally — so it is completely unaffected by this change.
- **`training_sessions` had an unauthenticated "read by scan token" policy**
  (`qual: scan_token IS NOT NULL`, no `auth.uid()` check) that let anyone
  read every session with a live scanner link — including the `scan_token`
  itself in plaintext, plus `venue`/`date`/`time_start` — not just the one
  session named in a share link. Confirmed dead code before dropping it:
  grepped every client-side read of `scan_token` in the repo — the only
  one is the session-detail page reading a session object it already
  fetched through the normal, correctly-scoped "authenticated users can
  read sessions" policy, and `/api/scan/verify`'s own lookup also uses
  `createAdminClient()`. Nothing in the app relied on this policy existing.
- **`profiles` SELECT let any signed-in account — parent or player
  included — read every other user's email, full name, assigned
  categories, and permissions**, i.e. enumerate the whole user base plus
  the exact permission grants of every coach/admin. Every real non-staff
  read in the app filters `.eq('id', user.id)` (`ParentGuard`,
  `PlayerGuard`, `usePermissionGuard`, both dashboards) — already covered
  by the separate "Users can read own profile" policy. Narrowed the broad
  policy to `is_coach_or_admin()`, matching the convention schema v12
  already established everywhere else.
- **`fan_card` SELECT was a redundant broad-read** on top of two policies
  that already covered every real reader (parents via the `guardians`
  link, coaches/admins via `is_coach_or_admin()`) — no player-role page
  reads `fan_card` at all. Dropped.

None of the four needed the permission-area system (`has_area_permission`)
— they were role/ownership gaps, not area gaps — so no new
`PERMISSION_AREA` or app-code change accompanies this migration; it's
RLS-only. See `schema_v17_additions.sql` for the exact `drop policy`/
`create policy` statements and the full reasoning inline.

---

## Onboarding Gate
Right after any user (admin/coach/parent/player) first reaches their
dashboard post-login, `OnboardingGate.tsx` (wrapping the content in
`CoachGuard`/`ParentGuard`/`PlayerGuard`) blocks the page behind a 2-step
"Install the app" → "Enable notifications" wizard before letting them
through to the real dashboard.
- Tracked via a `localStorage` key (`opfc_onboarded_v1`) — the gate never
  shows again on that browser once completed. It's skipped entirely if the
  app is already running standalone (`display-mode: standalone` media query,
  plus `navigator.standalone` on iOS).
- **Install step:** on Android/Chrome, uses the existing `usePWA()` hook's
  `beforeinstallprompt`-backed `installApp()` for a real install prompt. On
  iOS (no install-prompt API exists at all) and any other non-installable
  browser, shows manual instructions (Share → Add to Home Screen, or "use
  your browser menu") with a self-attested "I've added it to my home
  screen →" continue button — there is no way to verify or force an actual
  iOS install from JS, so this step is honestly self-attested, not enforced.
- **Notification step:** calls the browser `Notification.requestPermission()`
  API. Both `granted` and `denied` are accepted as "answered" and let the
  user continue — there's no way to force a user to click Allow on the
  native permission dialog, and refusing to let a `denied` user through
  would strand them with no recovery path.
- This only primes the browser permission — there is no push-sending
  backend yet (VAPID keys, subscription storage, an actual send pipeline);
  see the TODO below, which already tracked push/email notifications as
  future work before this round.

---

## Drill Library
`/coach/drill-library` (area `drill_library`) — a shared, searchable database
of training drills every coach can browse and build sessions from, instead of
each coach keeping their own notes. Phase 1 (shipped): manual add/edit/delete,
filter by category and search by name/tag, `drills` table with `status`
draft/published (manual entries publish immediately).

**Draft review (shipped):** the drill detail page has a Publish/Unpublish
button (`togglePublish()`) that flips `drills.status` between `draft` and
`published`, logged via `logAudit()`. The list page shows every status by
default (not just published) with a status filter chip row (All/Published/
Drafts) and an amber "Draft" badge per card, plus a header count of drills
"awaiting review" — needed so extraction-landed drafts (see below) are
actually reachable; before this there was no way to find or publish a draft
from the UI at all.

**Session Plan (shipped, v15):** a coach builds an actual training programme
by assigning drills from the library to a specific session — `session_drills`
join table (`sort_order` for plan order, `unique(session_id, drill_id)`). Lives
on the session detail page (`/coach/sessions/[id]`) as a "Session Plan" card:
pick a drill from a dropdown of published drills not already on the plan, it's
appended to the end; up/down arrows swap `sort_order` with the adjacent row;
trash removes it from the plan (never deletes the underlying drill). Gated by
the `sessions` permission area, not `drill_library` — assigning is part of
session planning, done from the page a coach is already managing the session
from, not the library itself. Deliberately a thin join table rather than a
reusable "programme template" — a saved/reusable plan (e.g. a standing "U9
Monday" template droppable onto any future session) can be layered on top of
`session_drills` later without a breaking change.

**Planned next phase — AI-assisted extraction from PDF coaching materials,
deliberately model-agnostic:** the club has ~25 PDFs of coaching material
(thousands of pages total) to mine for drills. Rather than building a live
integration to one AI vendor, the plan is a **fixed extraction contract** —
one documented prompt + one JSON schema matching the `drills` columns — that
any LLM (Claude, Gemini, ChatGPT, whichever has quota that day) can be handed
a PDF chunk against, with the output always landing in the same Supabase
tables regardless of which model produced it.
- A large PDF is split into page-range chunks first (a plain Python/pypdf
  script — splitting a PDF needs no app or AI, see `chunk_pdf.py` handed to
  the club separately). Each chunk becomes a `material_chunks` row.
- `material_chunks.status` (pending/done) is the "already gone through"
  tracker: re-running extraction later, possibly with a different model,
  never repeats a chunk that's already done. `drills_extracted` on that row
  records how many drills it yielded.
- Extraction should land as `drills.status = 'draft'`, not auto-published —
  raw extraction from coaching PDFs involves real judgment calls (is this a
  U9 or U13 drill?), so a coach/admin reviews and publishes, the same
  review-before-live pattern `/apply` → `player_applications` already uses.
- `drills.source_material_id`/`source_page_range` carry provenance back to
  the originating PDF and page range for both manual and extracted entries.
- `drills.team_setup` (jsonb) exists in the schema now but isn't surfaced in
  the phase-1 UI yet — reserved for when extraction needs to capture
  structured formats like `{"attackers":5,"defenders":3}` or `{"team_a":1,
  "team_b":1}` (1v1) that free text can't be filtered on.

**First real extraction (done by hand, proves the contract):** one PDF —
"30 Exercises" (CoachiFoot/Cyril Vanlerberghe, 35 pages) — was read directly
in a Claude Code chat session (no chunking script or automated pipeline
involved yet) and all 30 exercises landed in production as `draft` drills,
with a `training_materials` row for the PDF and four `material_chunks` rows
(one per page-range batch actually read: 5-10, 11-20, 21-30, 31-34, each
marked `done` with its `drills_extracted` count) for provenance. These are
sitting in the live Drill Library's Drafts filter awaiting review/publish —
nothing was auto-published. This was the forcing function for the
Publish/Unpublish button above, which didn't exist before this and would
have left these drafts permanently unreachable in the UI.

Large binary files (the source PDFs, extracted page-range chunks) are not
practical to move through a Claude session's own tool calls — base64-encoding
a multi-page PDF and passing it as a tool parameter costs roughly one token
per base64 character, so even a modest chunk can cost hundreds of thousands
of tokens just to shuttle through a model's context. The practical pattern
is: the PDFs live in the club's own Google Drive or get attached directly to
a chat session (free, handled by platform infra, not by the model); any
model doing the actual extraction reads a chunk directly rather than having
Claude relay its bytes.

## What To Work On Next
When I say "continue", pick up from the TODO list above.
Always run `npm run build` before `git push`.
Commit messages should be descriptive: `feat:`, `fix:`, `refactor:`.
