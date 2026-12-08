# Hourly engineering and optional local activity tracking

Apply migrations through `0020_session_review.sql` before activating this code. This implementation creates no live orders, runs no native monitoring, installs no software and contacts no customers during development or its synthetic tests.

## Scope, authorization and payment

The `hourly-engineering` service starts with a scope request. Staff with owner, admin or engineer access and MFA enter the work included, exclusions, a minimum/maximum time estimate and an hourly rate. The default rate is USD 60 per hour. Estimates and authorized blocks use 15-minute increments from 15 minutes to 80 hours. This initial implementation supports USD quotes with no added tax. An hourly catalogue item with another tax configuration is rejected for review.

The client chooses hours within the estimate and explicitly accepts a maximum charge. The server calculates and freezes that maximum, records the consent, and generates an agreement draft that includes the authorized rate, hours, limit and unused-time terms. Staff must review and issue it. The existing service NDA and contract signatures remain required before payment. Changing an unsigned estimate clears the previous authorization. Signing or starting payment locks the quote. Additional paid time requires another explicitly authorized order.

The original order and file access rules still apply. A paid hourly block is eligible for metering while the order is in progress or client review. A refund, dispute, cancellation or completion stops further automatic billable accrual. Time credits and reconciliation remain available to the owner/admin on settled blocks after completion.

Promotion codes use the existing server reservation and settlement flow. The original authorized rate, hours and maximum remain in `hourly_blocks`. Discounted settlement is accepted only when a paid coupon reservation and accepted Stripe payment prove the discounted amount. The block separately records the actual funded amount and discount. Remaining prepaid value is proportional to the actual funded amount and remaining authorized time. Promotion codes cannot change the time cap.

## Metering and ledger

`hourly_blocks` stores the estimate, client authorization, original maximum, funded amount, committed usage, nonbillable time, findings and selected approved files. `hourly_timers` holds the current activity lease. `hourly_time_entries` is an immutable ledger of completed server-timed intervals, explicitly entered completed work and full-entry credits. `hourly_commands` deduplicates repeated control requests. All are private service-only tables.

The server uses its clock, locks the order and block, and caps billable accrual at authorized seconds. Heartbeats renew a lease for at most 90 seconds. A lost connection cannot extend that lease. The worker reconciles expired leases and queues any crossed time thresholds. There is at most one active project timer per engineer and one per order. Manual intervals must be completed, within the paid work period, fit the remaining cap and avoid overlaps with recorded work or the engineer's active timers. Nonbillable work has its own total. Corrections append a reversing credit rather than editing history.

The workspace shows an estimated active lease separately from committed ledger entries, authorized and remaining hours, rate, original maximum, any promotion and actual funded value. Unused prepaid value is a reconciliation amount under the agreement. Closing a block records the owner's handling decision and any external refund reference. It does not issue a financial refund. Refunds remain verified through the existing payment provider flow.

Browser tracking is an explicit start action. It detects pointer/key activity only as a recent timestamp within the project page. No key contents or event details are saved. It pauses when the document is hidden or idle for 60 seconds. Switching to native engineering work should use the optional companion rather than relying on activity in the browser workspace.

## Optional macOS companion

For the quickest start on this Mac, open `scripts/track-project.command` from the website checkout after generating a code in the chosen order. Paste the code into the hidden prompt. Leave research hostnames blank for design applications only. Confirm the billable session. Type `pause`, `resume` or `quit` in the terminal. A project selection alone never starts a charge.

The companion is source code in `scripts/hourly-companion.mjs`. It is optional, manually started and manually stopped. Nothing installs or launches it as a background service. Development tests never invoke its activity probes.

The companion checks the frontmost application's bundle identifier and system idle locally, only while tracking is opted in. A local allowlist recognizes supported KiCad, FreeCAD, OpenSCAD, Fusion, Eagle, AutoCAD, Rhino and LTspice bundle identifiers. Unknown applications, detection failures, denied macOS Automation permission and 60 seconds of idle time pause tracking. Bundle identifiers vary between app distributions, so an unrecognized engineering tool fails closed and can use an explicit manual entry after the work is complete.

Browser research is disabled by default. Each allowed engineering research hostname must be explicitly supplied with `--research-host`. While an opted-in Chrome or Safari window is frontmost, its current URL is examined transiently on-device to classify that exact hostname. The URL is discarded immediately. URL, hostname, app identifier, title, key content, screenshots and browsing history are never persisted or sent to Capistor. Social/entertainment domains are excluded even if supplied as research hosts. Each request sends a scoped session ID, a unique request ID, a category, the active and billing flags, up to 90 seconds of idle time and the task note. The pairing credential authenticates the request.

To use the companion yourself, open the paid order's Engineering hours panel and explicitly create a scoped pairing code. It is bound to that staff member and order, expires after eight hours and can be revoked in the panel. Staff role/active status is checked by every metering transaction. The pairing grants no file, payment, client messaging or general account API access.

Inspect help first from a checkout with the project's existing development dependencies available.

```sh
node --import tsx scripts/hourly-companion.mjs --help
```

Supply the pairing code with a hidden shell read so it is not embedded in command history. The following example is for zsh and uses a fictional site and task.

```sh
read -s 'CAPISTOR_HOURLY_TOKEN?Scoped pairing code: '
export CAPISTOR_HOURLY_TOKEN
node --import tsx scripts/hourly-companion.mjs \
  --consent-native-activity \
  --origin https://your-approved-app.example \
  --note 'Review the authorized schematic scope' \
  --research-host docs.kicad.org
unset CAPISTOR_HOURLY_TOKEN
```

The script removes the token from its inherited environment after reading it and holds it only in memory. Use `--nonbillable` for nonbillable tracking. Terminal commands `pause`, `resume` and `quit` control the opt-in state. Ctrl-C requests a pause before exit. On a failed pause request, the server lease expires within 90 seconds. The portal can revoke the pairing independently. The companion never runs during a normal website visit.

Activity classification is a billing aid and does not establish engineering quality, manufacturing readiness, correctness or completion. Review the time ledger and work findings together.

## Usage summaries and safety boundaries

Thresholds 50%, 80%, 90% and 100% are recorded once per block in `hourly_thresholds`. The time transaction and outbox write commit together. A failed summary write rolls back that time mutation for a safe retry. Each payload includes the authorized and recorded seconds, original rate and maximum, funded/discount amounts, unconsumed funded value, latest recorded findings, selected approved deliverable metadata and the authenticated project path. Files are rechecked for the same order, company uploader and approved status when the summary is queued. No expiring file URLs or anonymous delivery links are put in the queue.

Only new orders explicitly marked `hourly_policy_version: "1"` initialize a block. Existing orders are not automatically enrolled or mailed. The future `hourly_usage_summary` template has `delivery_hold: false` because its normal dispatcher must still verify the paid recipient and approved files before delivery. This code's tests use fictional accounts, orders, files, providers and local PostgreSQL only. Creating or sending actual project notifications is a separate production operation.

The reusable `HourlyPanel` takes `orderId` and optional `onChanged`. Source revision requests can link a subordinate hourly order through the project's revision record while retaining independent scope authorization, payment and metering.

## Session review

The paired tracker checks every five seconds. Category changes are reported promptly and unchanged states are refreshed within 30 seconds while connected. In the browser the tracker only knows whether the project window has focus and recent activity. A category is evidence of tool use, never proof of intent or quality. Use a separate project session and pause whenever changing tasks in the same application.

The server holds unconfirmed inactivity until input resumes or the 60-second idle threshold is reached. The last unconfirmed interval drops on disconnect. Confirmed work consumes the selected budget automatically. Social activity, unrelated apps, known idle time and manual pauses stay excluded. With research enabled, selected engineering resources and search pages outside the approved host list can flag possible research. Unverified browser activity and signal failures lasting at least 30 seconds appear under **Engineering hours → Time to clarify**. Only the engineer who recorded that time can resolve it. A note on confirmed time is visible to the client. Keep an interval excluded and add the precise work manually if only part should count. Closing a block dismisses remaining holds without billing them.

Clear sessions close immediately. After a session ends, the existing Worker can ask Workers AI for an advisory label on anonymized categories and rounded durations around the first pending browser interval. No project details, identifiers, URLs or notes go to inference. A 20-request daily limit, short claims and conservative fallback bound costs. The model cannot post time. Resolved private evidence is removed after 30 days. Pending sessions remain until resolved and the normal ledger stays intact.

The owner's private 21:00 Dubai automation runs `node --env-file=.local/production-db.env scripts/daily-time-review.mjs` from the checkout on this Mac. The reporting day is the preceding 21:00 to 21:00, excluding the ending instant. Totals use ledger entries posted during that window, including credits. The separate timeline shows activity when it occurred and unresolved questions carry forward. The reader sends no email and changes no records.

## AED at checkout

Eligible USD orders with no added tax can be paid in AED at the fixed seller rate of 3.6725. Discounts apply before rounding the final charge to fils. A pending payment locks its currency. Stripe payment and refund events must match the stored attempt. The underlying USD agreement and authorized time cap remain unchanged. Check the Stripe balance transaction for actual fees and settlement currency. No exchange savings are guaranteed.

## Verification

Run the hourly test files, then the repository's normal typecheck, commerce lint and full test suite. The database tests cover original-order exclusion, client authorization, direct-role denial, server caps, abandoned leases, nonbillable work, threshold deduplication, transaction rollback, manual overlap, credits, companion revocation, approved file snapshots and discounted settlement. Classifier tests use synthetic app/idle/domain inputs. No real macOS probes, provider calls or emails are part of those tests.

```sh
npx vitest run tests/hourly-database.test.ts tests/hourly-api.test.ts tests/hourly-activity.test.ts
npm run typecheck
npm run lint:commerce
npm test
```
