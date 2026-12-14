# Admin operations workspace

The six owner sections remain Home, Approvals, People, Clubs, Billing and Tools.

Home puts urgent reports and outstanding reviews, messages and club requests first. Each urgent report is counted once. Overdue work is a subset of pending work. Hidden clubs and clubs awaiting a manager decision are excluded from setup. Pages with edits requested appear in the changes queue. A failed count is shown as unavailable.

**Waiting on others** links to pages awaiting club approval, rejected dancer profiles and answered conversations. **Live overview** shows clubs with public eligibility, current check-ins, new accounts over the last 24 hours and linked active club subscriptions. Detailed activity and system information are collapsed below. Operational counts refresh every minute and after successful actions. Billing has its own refresh control.

Home shortcuts open the corresponding lists across clubs. The club selector applies within individual workspaces. The selected club and workspace are remembered per signed-in account in session storage. Opened workspaces retain their controls and scroll positions. Press / outside a form or dialog to focus Search MyDancr. Owners can open a dancer or club from account search and support conversations. An account with several linked profiles offers a choice.

**Clubs** groups new applications under Requests. Filter Club accounts by setup required, changes requested, waiting for club approval, live or hidden. After approving an application, select Continue setup to open the new club’s checklist.

**Messages** separates conversations needing a reply, waiting for the other person, and closed threads. The unread badge counts messages. The open count counts conversations. Reply drafts stay with their conversation when you change the filter.

## Billing

The read-only roster displays subscription status, a simple recurring plan rate where available, the latest invoice status and the billing period. Club publication is independent of subscription status. The server uses the existing Stripe secret and links subscriptions by venue_id or venueId metadata, or an existing Stripe customer mapping in club_finance_accounts. Dancer subscriptions, ambiguous matches and deleted venues are excluded.

A missing connection, an unsuccessful request and a missing subscription have distinct states. A scan is limited to 1,000 provider subscriptions. A partial scan suppresses the active subscription total. Confirmed results can be reused in the same signed-in dashboard for five minutes. Use Refresh billing for a fresh read. No payment or subscription changes are made here.

## Staff access

Existing admins retain Owner permissions. Owners can change another active admin's workspace role under Tools → Staff permissions. This does not create new staff accounts or send invitations.

| Role | Landing and permissions |
| --- | --- |
| Owner | All six sections and staff permissions |
| Content reviewer | Media review, claims, decisions and history |
| Safety & privacy | Safety/privacy cases, restriction actions, external intake and read-only coverage information; no billing, staff access, contracts or retention-policy adoption |
| Support | Support inbox, replies and account search |
| Billing | Club subscription roster and read-only linked billing information |

Permissions are checked against the database on every request. Scoped staff cannot use legacy admin RLS policies or owner helper functions to bypass the API. Self-demotion is disabled, preserving an owner able to manage access. Successful staff changes are recorded in the admin audit log.

## Media review

Uploads remain private through file preparation, club review and MyDancr final approval. AI moderation is not used. Final media approval continues to honor profile publication and onboarding eligibility.

Open Review media for submitted batches and individual uploads. Review each submitted item before submitting the batch. Next review becomes available after a confirmed decision when another item is available. The Photos and Videos shortcuts filter individual uploads. Choose Photos & videos to include dancer batches. Decision history is available from the same workspace.

Media waiting over 24 hours opens the age-filtered queue. File preparation stalled opens a read-only list of files with no progress for over 30 minutes. It shows the last update and file reference without exposing a preview or approval control.

The audit ledger records club and MyDancr decisions, reviewer identity and label, notes, timestamps and the reviewed version. Existing recorded decisions are included; decisions not recorded by older software cannot be reconstructed.

## Safety and privacy operations

Entry: `/admin?alert=compliance_case`, or Tools → Safety & privacy for owners. Safety & privacy staff land directly in the case workspace. Operational registers remain owner-only; case staff can read the staffing/coverage record. The four supplied internal documents remain private. This workspace implements their case handling and operational evidence controls; it does not certify compliance or replace human execution of procedures.

Daily operation:

1. Check urgent, unassigned and overdue cases; assign a primary owner and a distinct backup with access. Record off-hours coverage in Reviewers & coverage.
2. For safety cases, restrict supported content immediately when justified. Review independently uploaded copies and downstream destinations; record findings. Do not collect reported media in the case notes.
3. For privacy cases, record jurisdiction, applicable deadline, requester authority and proportionate verification. Opt-out and sensitive-use limitation requests start with verification not required. Perform fulfillment in the responsible systems and record response evidence. Record any extension's reason and notice before changing the response deadline.
4. Enter requests received elsewhere with their original receipt and source reference. Do not re-enter an existing request to reset its clock.
5. Complete notices, decision/action time, verification-material disposal when applicable, retention trigger and follow-up before closure. Use a linked new case for appeals or later corrections.
6. Review shared-inbox alert receipts and failed deliveries. Alerts are operational prompts, not proof that someone reviewed the case. Keep daily and off-hours human coverage.

The records are service-only tables with role-authorized APIs, bounded text fields, revision checks and append-only action metadata. Safety & privacy staff may work cases but cannot edit the operational registers, change staff access or close unrelated support cases. Their workspace response excludes club and staff directories. Database restrictions remain effective if an old client tries to bypass closure requirements. No attachments or raw verification files are supported. Data-map seeds come from the actual production schema; fields about deletion, access reviews and external systems remain unverified until supported by evidence.

The reviewer start-up checklist is available inside the private case workspace. Complete a harmless tabletop exercise with the owner, covering urgency, receipt/deadlines, duplicate review, privacy verification, notices, closure and escalation. Record the trainer, reviewer, date, result and follow-up in the coverage register. Training is not automatically attested by account creation or checklist display. Keep staffing in progress while backup coverage, account activation or training evidence is outstanding.

### Internal gap disposition (October 30, 2026)

| Audit items | Implemented control | Remaining operating evidence or work |
| --- | --- | --- |
| IG29, CS04, CS28 | Private assignment, deadlines, authority/verification, notices, decision, retention trigger, follow-up, related-case fields and closure checks | Name/train primary and backup, record actual responses and daily reviews; no automatic privacy fulfillment |
| CS05, CS12 | Safety inbox alerts using existing retryable outbox; original external receipt; earlier NCII target; fixed 48-hour cap; due-soon and hourly overdue reminders | Named out-of-hours coverage and legal escalation; confirm actual inbox receipt on a real alert |
| CS13 | Immediate atomic content restriction with same-file/derivative holds, case remains open, restriction evidence survives closure | Staff search for independently uploaded copies; no automatic perceptual duplicate finder |
| DR01–03, DR21–22 | Production schema inventory drafts, policy adoption records, minimal deletion ledger, preserved original trigger, hold/release evidence | Map Storage/Auth, vendor workspaces, logs, exports, devices and backups; verify actual retention jobs and restored-data handling |
| DR10, DR11, DR14, DR15 | Proposed retention entries (180 days / 13 months / 24 months / 3 years) clearly marked draft | Approve or revise periods and scope, then implement and validate destructive jobs; no production purge enabled |
| DR20 | System-by-system deletion confirmations, adopted-policy requirement, failure/retry notes, backup evidence and active-hold completion guard | Actual application/vendor/storage/cache/export/backup deletion execution and confirmation remain manual |
| VR02 | Vendor register for operative contracts, legal entity, workspace, region, subprocessors, access, retention/security and evidence | Obtain signed agreements/DPA acceptance and actual provider configuration/deletion evidence; public policy links alone are insufficient |
| VR10 | Authorized-domain/destination, permission, revocation and cache evidence register | Supply approved destinations/model; verify or implement domain enforcement and downstream revocation accordingly |
| IG07 | Signed club-order evidence register separates operator/authority, agreement and completed order versions, prices and dates | Supply actual signed orders and missing commercial details; this register does not create assent or implement club-facing e-signature |
| CS19, CS23 | No changes | DMCA remains on hold at the user's request |

Needed from the owner: primary/backup names and coverage; retention approver and adoption decisions; operative vendor contracts and account/configuration evidence; approved embed destinations and receiving parties; completed club operator, pricing and pilot/subscription details. Do not mark draft records verified merely because the form is complete. No bulk deletion is authorized solely by the proposed schedule.

### Focused checks

Focused PostgreSQL tests exercise club-first publication, exclusive and expired claims, stale versions, staff scopes and role changes. API authorization tests cover every admin route's denial boundary plus the staff scope matrix. Component and queue tests cover review details, confirmation and pagination. No E2E or browser journeys are run.
