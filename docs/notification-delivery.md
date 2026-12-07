# Project updates and notification delivery

Open a paid custom order in Staff → Orders. Publish dated checkpoints on Progress. Use Files to upload and release photos or short videos, then select the released files when publishing the next checkpoint. A completed step records the actual date. Its original target stays in history. Selecting a step shows the note, attachments and client decision. The client can approve or request changes once per checkpoint. Publish revisions as new steps to retain the original response.

Each completed checkpoint generates a draft from the recorded title and project reference. The owner or an administrator opens **Review checkpoint email** and chooses **Approve and send via Zoho**. No checkpoint enters the sending queue before approval. Staff can see due and overdue notices on the order list. New update indicators use the current browser and user. Meetings are shared in the workspace and staff calendar. Scheduling a custom project meeting does not send an invitation.

## Mailbox

Use only shoaib@capistortechnologies.com at smtp.zoho.com on port 465 with TLS. Run scripts/connect-zoho.command on a trusted Mac with Wrangler signed into the production account. The helper checks the app password before putting ZOHO_SMTP_PASSWORD into encrypted Worker settings. Do not add secrets to client variables or source control. Owners and admins can use Staff → Notifications → Check Zoho sign-in without sending anything.

Configure [Supabase SMTP](https://supabase.com/dashboard/project/mqzxzvesyjfftddquxik/auth/smtp) separately for sign-up, recovery and invites. Set sender and username to the same mailbox, sender name Shoaib Mustafa, host smtp.zoho.com, port 465 and a valid Zoho app password. Keep custom SMTP enabled. Changing Cloudflare does not change this setting. Stripe controls any receipts it sends independently. The blog bulk sender is disabled.

## Delivery checks

Paid booking, reschedule, owner booking and digital download notices are automatic. Sandbox delivery is off by default. The Worker pins the sender, verifies the recipient and claims an outbox row before contacting Zoho. No alternate mail service is used. Staff → Notifications shows the latest 200 records.

The scheduled job checks recent queued messages every ten minutes. Only connection failures known to precede submission can be retried automatically after a send attempt. The automatic window is 23 hours after queue creation, with up to three total attempts. If delivery is uncertain, check Zoho Sent and the recipient before taking further action. SMTP acceptance does not guarantee inbox placement.
