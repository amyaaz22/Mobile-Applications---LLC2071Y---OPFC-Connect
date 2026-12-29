-- ══════════════════════════════════════════════════════════════
-- OPFC Connect — Schema v17 additions
-- Run in Supabase SQL Editor AFTER schema_v16_additions.sql.
-- Additive/corrective only — safe to run on the live production database,
-- and safe to re-run (every statement is idempotent).
-- ══════════════════════════════════════════════════════════════
--
-- Security audit fix (external review using an IDOR/BOLA + business-logic
-- checklist against the live, deployed RLS policies — not a code read,
-- an actual `pg_policies` query against production). Four RLS policies
-- were broader than any real call site in the app needs, because each was
-- written to "look right" in isolation rather than traced against what
-- actually calls it — the same class of gap schema v12's RBAC pass fixed
-- for write access, now fixed for these four specifically:
--
-- 1. attendance INSERT ("Anyone can insert attendance", with_check: true).
--    No DB trigger and no app-level check back it up — Supabase's anon key
--    is public by design (shipped in every client bundle), so literally
--    anyone could POST a fabricated attendance row for any player at any
--    session directly against the REST API, with no login and no
--    scan_token, bypassing /scan and /scan/live entirely. Verified the fix
--    is safe against every real writer: /scan (src/app/scan/page.tsx) and
--    /api/attendance/sync both insert via a browser/cookie-session client
--    subject to RLS — tightening to is_coach_or_admin() is exactly what
--    they need and already assume. /api/scan/verify (the /scan/live path)
--    inserts via createAdminClient() — the service-role client, which
--    bypasses RLS unconditionally — so it is completely unaffected by
--    this change.
--
-- 2. training_sessions SELECT ("Anyone can read by scan token", qual:
--    scan_token IS NOT NULL). No auth.uid() check at all — any
--    unauthenticated request could read every session row with a live
--    scan_token, including the token itself (plain text) plus venue/date/
--    time, not just the one session named in a share link. Confirmed dead
--    code: grepped every client-side read of `scan_token` in the repo —
--    the only one is the session-detail page reading a session object it
--    already fetched through the normal (correctly scoped)
--    "authenticated users can read sessions" policy. /api/scan/verify's
--    own lookup uses createAdminClient() too, so nothing in the real app
--    relies on this policy existing. Dropped outright.
--
-- 3. profiles SELECT ("Anyone can read profiles", qual: auth.uid() IS NOT
--    NULL). Let any signed-in account — parent or player included — read
--    every other user's email, full_name, assigned_categories, and
--    permissions (i.e. enumerate the whole user base and the exact
--    permission grants of every coach/admin). Every real non-staff read in
--    the app filters .eq('id', user.id) (ParentGuard, PlayerGuard,
--    usePermissionGuard, both dashboards) — already covered by the
--    separate "Users can read own profile" policy. Narrowed to match the
--    is_coach_or_admin() convention schema v12 already established for
--    every comparable table.
--
-- 4. fan_card SELECT ("All can read fan cards", qual: auth.uid() IS NOT
--    NULL). Let any signed-in account read any player's fan card.
--    Redundant, not just broad: "Parents manage own fan card" (ALL, via
--    the guardians link) and "Coaches manage fan cards" (ALL,
--    is_coach_or_admin) already cover every real reader — no player-role
--    page reads fan_card at all. Dropped outright.
--
-- None of these four needed the app's permission-area system
-- (has_area_permission) — they're role/ownership gaps, not area gaps — so
-- no new PERMISSION_AREA or app-code change is needed alongside this file.

-- 1. attendance INSERT: require the writer to actually be staff.
drop policy if exists "Anyone can insert attendance" on public.attendance;
create policy "Coaches/admins can insert attendance"
  on public.attendance for insert
  with check (is_coach_or_admin());

-- 2. training_sessions: drop the unused, unauthenticated scan-token read.
drop policy if exists "Anyone can read by scan token" on public.training_sessions;

-- 3. profiles SELECT: narrow the "everyone reads everything" policy to
--    staff. Signed-in users keep reading their own row via the existing
--    "Users can read own profile" policy (auth.uid() = id), untouched.
drop policy if exists "Anyone can read profiles" on public.profiles;
create policy "Coaches/admins can read all profiles"
  on public.profiles for select
  using (is_coach_or_admin());

-- 4. fan_card SELECT: drop the redundant broad-read policy. Parents keep
--    reading their own child's card via "Parents manage own fan card";
--    coaches/admins keep reading every card via "Coaches manage fan cards".
drop policy if exists "All can read fan cards" on public.fan_card;
