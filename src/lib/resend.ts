import { Resend } from 'resend'

// Small, focused helper around Resend's transactional email API — used so
// far only by /api/staff/invite (Invite Coach/Parent, Grant Access, Send
// Invite to Selected, Approve & Invite). Replaces relying on Supabase
// Auth's own built-in invite email, whose default SMTP is rate-limited
// (see CLAUDE.md's Deployment section) — the account-creation call in the
// invite route was switched to `admin.auth.admin.generateLink()` so it
// never actually sends Supabase's own email at all; this module sends a
// branded one via Resend instead, using the same action_link.
//
// Requires RESEND_API_KEY to be set (Vercel → Project → Settings →
// Environment Variables). Never hardcode a key here — it must only ever
// come from process.env.
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

// Optional — defaults to Resend's shared sandbox sender, which works
// without a verified domain but is best-effort/limited deliverability.
// Once a real domain is verified in the Resend dashboard, set
// RESEND_FROM_EMAIL (e.g. "OPFC Connect <no-reply@yourdomain.com>") in
// Vercel's environment variables.
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || 'OPFC Connect <onboarding@resend.dev>'

interface SendInviteEmailParams {
  to: string
  fullName: string
  role: 'coach' | 'parent'
  actionLink: string
}

interface SendInviteEmailResult {
  sent: boolean
  error?: string
}

// Sends the "you've been invited to OPFC Connect" email. Returns a result
// object rather than throwing — a failed/unconfigured email send should
// never undo the auth account that was already created by the caller.
export async function sendInviteEmail({
  to,
  fullName,
  role,
  actionLink,
}: SendInviteEmailParams): Promise<SendInviteEmailResult> {
  if (!resend) {
    return { sent: false, error: 'RESEND_API_KEY is not configured' }
  }

  const roleLabel = role === 'coach' ? 'Coach' : 'Parent'

  try {
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to,
      subject: `You're invited to OPFC Connect`,
      html: inviteEmailHtml({ fullName, roleLabel, actionLink }),
    })

    if (error) {
      return { sent: false, error: error.message }
    }
    return { sent: true }
  } catch (e: any) {
    return { sent: false, error: e?.message ?? 'Failed to send invite email' }
  }
}

function inviteEmailHtml({
  fullName,
  roleLabel,
  actionLink,
}: {
  fullName: string
  roleLabel: string
  actionLink: string
}) {
  return `
<!DOCTYPE html>
<html>
  <body style="margin:0;padding:0;background-color:#0D1B2A;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0D1B2A;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" style="max-width:480px;background-color:#132235;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="padding:32px 32px 16px 32px;text-align:center;">
                <div style="width:56px;height:56px;border-radius:9999px;background-color:#4EC6C6;display:inline-flex;align-items:center;justify-content:center;margin-bottom:16px;">
                  <span style="color:#0D1B2A;font-weight:900;font-size:14px;">OPFC</span>
                </div>
                <h1 style="color:#ffffff;font-size:22px;margin:0 0 4px 0;">OPFC Connect</h1>
                <p style="color:rgba(255,255,255,0.5);font-size:13px;margin:0;">Oasis Pailles Football Club</p>
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 32px 32px;">
                <p style="color:#ffffff;font-size:15px;line-height:1.5;margin:0 0 16px 0;">
                  Hi ${escapeHtml(fullName)},
                </p>
                <p style="color:rgba(255,255,255,0.75);font-size:15px;line-height:1.5;margin:0 0 24px 0;">
                  You've been invited to join OPFC Connect as a <strong>${escapeHtml(roleLabel)}</strong>.
                  Click the button below to set your password and get started.
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;">
                  <tr>
                    <td style="border-radius:8px;background-color:#4EC6C6;">
                      <a href="${actionLink}" style="display:inline-block;padding:12px 28px;color:#0D1B2A;font-weight:700;font-size:15px;text-decoration:none;">
                        Accept Invite
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="color:rgba(255,255,255,0.4);font-size:12px;line-height:1.5;margin:24px 0 0 0;">
                  If the button doesn't work, copy and paste this link into your browser:<br/>
                  <a href="${actionLink}" style="color:#4EC6C6;word-break:break-all;">${actionLink}</a>
                </p>
                <p style="color:rgba(255,255,255,0.4);font-size:12px;line-height:1.5;margin:16px 0 0 0;">
                  If you weren't expecting this invite, you can safely ignore this email.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;')
}
