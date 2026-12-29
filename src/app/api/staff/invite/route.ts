import { NextRequest, NextResponse } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { hasPermission } from '@/lib/permissions'
import { sendInviteEmail } from '@/lib/resend'

// Admin-only (area 'staff'): invite a brand-new person by email and set
// their role directly. The caller's session is verified before the
// service-role client (which bypasses RLS) is ever touched.
export async function POST(req: NextRequest) {
  try {
    const supabase = createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

    const { data: caller } = await supabase.from('profiles').select('role, permissions').eq('id', user.id).single()
    if (!hasPermission(caller, 'staff')) {
      return NextResponse.json({ error: 'Only admins with Staff & Parents access can invite new accounts' }, { status: 403 })
    }

    const { email, full_name, role } = await req.json()
    if (!email || !full_name || !['coach', 'parent'].includes(role)) {
      return NextResponse.json({ error: 'Missing or invalid fields' }, { status: 400 })
    }

    const admin = createAdminClient()

    // Creates the auth user exactly like `inviteUserByEmail` did (same
    // underlying GoTrue "invite" flow, same unconfirmed user + magic-link
    // mechanics) but — unlike `inviteUserByEmail` — never sends Supabase
    // Auth's own built-in email itself. `generateLink` only returns the
    // same kind of action_link that email would have contained, which we
    // send ourselves via Resend below. See CLAUDE.md's Deployment section
    // and src/lib/resend.ts for why (Supabase's default SMTP is rate-
    // limited). Role/permission-setting logic below is unchanged.
    const { data: invited, error: inviteError } = await admin.auth.admin.generateLink({
      type: 'invite',
      email,
      options: { data: { full_name } },
    })

    if (inviteError) {
      const message = /already registered|already exists/i.test(inviteError.message)
        ? 'This email already has an account — use "Promote existing user" instead.'
        : inviteError.message
      return NextResponse.json({ error: message }, { status: 400 })
    }

    const newId = invited.user?.id
    let roleWarning: string | undefined
    if (newId) {
      const { error: roleError } = await admin.from('profiles').update({ role, full_name }).eq('id', newId)
      if (roleError) {
        roleWarning = `Invite created, but setting their role failed: ${roleError.message}. Use "Promote existing user" once they've confirmed their email.`
      }
    }

    // Send the branded invite email via Resend, using the action_link
    // generateLink() just produced. A failure here is reported as a
    // warning, not a hard error — the auth account (and role) above was
    // already created successfully, so the invite should still be
    // considered "sent" from the caller's point of view; the admin can
    // always re-send or share the account manually if email delivery is
    // down.
    const actionLink = invited.properties?.action_link
    let emailWarning: string | undefined
    if (actionLink) {
      const emailResult = await sendInviteEmail({ to: email, fullName: full_name, role, actionLink })
      if (!emailResult.sent) {
        emailWarning = `Account created, but the invite email failed to send: ${emailResult.error}. Share this link with them directly: ${actionLink}`
      }
    } else {
      emailWarning = 'Account created, but no invite link was returned — could not send the invite email.'
    }

    const warning = [roleWarning, emailWarning].filter(Boolean).join(' ')
    return NextResponse.json({ success: true, newId, ...(warning ? { warning } : {}) })
  } catch (e: any) {
    return NextResponse.json({ error: e.message ?? 'Invite failed' }, { status: 500 })
  }
}
