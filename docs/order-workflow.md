# Current order workflow

```mermaid
flowchart TD
  A[Product or service page] --> B[Continue to checkout]
  B --> C[Sign in and enter order details]
  C --> D{Requires agreements?}
  D -->|Yes| E[System generates project-specific NDA and contract drafts]
  E --> F[Staff reviews and issues each document]
  F --> G[Client and company sign the exact version]
  G --> H[Payment becomes available]
  D -->|No| H
  H --> I[Stripe Checkout]
  I --> J[Verified payment webhook]
  J --> K{Order type}
  K -->|Digital| L[Approved purchased files available]
  K -->|Consultation| M[Client selects a published available slot]
  K -->|Engineering| N[Staff posts updates and deliverables]
  M --> O[Generate Jitsi link and queue client/staff notices]
  N --> P[Client reviews deliverables]
  L --> Q[Order history, support cases and export]
  O --> Q
  P --> Q
```

## Staff controls and expectations

| Control | Current effect | Prerequisite |
| --- | --- | --- |
| Staff portal | Opens commerce administration | Verified staff account and authenticator verification |
| Products | Edit price, scope, publication and checkout availability | Owner, admin or editor role |
| Issue document | Publishes an immutable version for client signature | Reviewed draft and appropriate staff role |
| Record negotiation | Adds proposal, objection or decision to order history | Access to the order |
| Confirm bank settlement | Records a real bank payment | Live payment mode and owner/admin role; unavailable in sandbox |
| Calendar | Publish availability and manage booked appointments | Appropriate staff role |
| Meeting URL | Generates a random Jitsi link after booking; staff can replace it | Production `MEETING_PROVIDER=jitsi`; host signs in to start the room |
| Files | Upload, review and approve delivery files | Appropriate access; private files remain controlled |
| Export | Downloads the project record | Access to the order |

## Current limitations to resolve

Digital showcase items cannot be purchased until approved bundles exist and checkout is enabled. NDA and contract drafts are automatic, but issuing them still requires staff review. Calls are booked after payment; production generates Jitsi links and queues email with scheduled retries. A live two-person call still needs checking. Google sign-in requires provider activation; see `google-login-activation.md`. Apple is not part of the current requested addition. Phone collection does not yet verify the phone number. Sandbox bank settlement is intentionally rejected; use Stripe test checkout to exercise verified-payment workflows.

## PCB delivery checks and downloads

Open **Staff portal → Orders → the project → Files → Add delivery checks**. For a private delivery before the customer has claimed it, open **Products** and choose the private delivery instead. Its checklist stays with the order when claimed. Owners, admins and engineers with two-factor authentication can edit it.

1. Select **Add PCB checklist** for the standard checks. They start pending. Adding the template again preserves existing results.
2. Add custom checks, rename rows or remove irrelevant ones. Use **Not applicable** to show exclusions without counting them toward completion. Only mark checks you have verified.
3. Select **Publish checks to client**. The saved version appears on the unlocked guide and in Files on the next load. The checklist is informational. Publication does not release files, charge the client or send email. If another staff member edits first, reload and reconcile the newer version.
4. Approve the actual delivery files separately. Once payment is confirmed the customer can download the approved delivery individually or in one ZIP. The browser requests each private file and verifies its length and SHA-256. Large deliveries may require individual downloads on low-memory devices.

### Prepare the populated assembly

Mark DNP parts on the KiCad PCB, save it and make sure its model libraries are available. Run from the website repository, using a private folder outside the public site for the outputs.

```sh
node scripts/export-populated-step.mjs "/path/to/board.kicad_pcb" "/private/path/assembly.step"
node scripts/step-preview.cjs "/private/path/assembly.step" "/private/path/preview.gz"
```

Use this same STEP for still renders, the verification download and the paid STEP. Verify it against the BOM and placement file before publication. A standalone STEP may have lost the original KiCad population flags, so regenerate from the board when possible. Preserve the original footprints and pads in the source and manufacturing files.

## Promotions and feedback

Use **Business workspace → Promotion codes** to create a percentage or fixed USD discount. You can limit it to a service or product, a verified customer email, a minimum subtotal, a date window, and a maximum number of uses overall or per customer. The client checks the price before being sent to Stripe. A pending Stripe checkout reserves its use. Confirmed expiry releases the reservation, and a paid reuse is recorded against the order. Disabling a code prevents new checkouts and preserves pricing for any checkout already reserved. Fixed-price private releases retain their agreed price.

When a paid order is first marked complete, one feedback invitation enters the Zoho notification queue. The regular ten-minute worker schedule dispatches the invitation. Past completed orders are outside this trigger. A customer who signs into the completed order can still submit optional feedback from its **Feedback** tab. Owners and admins can review ratings and comments in **Customer feedback**. A customer's permission to quote their comment is separate from the rating, and comments stay in the staff workspace until reviewed.
