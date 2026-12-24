# NexusTalent CTO Live-Deployment Readiness Plan

**Evidence date:** 2026-12-24  
**Repository:** `vishaltradewinds/Campus-`  
**Disposition:** ENGINEERING IN PROGRESS — PRODUCTION HOLD

## 1. Release candidate topology

| Change | Branch / PR | State | Purpose |
|---|---|---|---|
| Rollback PR #40 | `revert/pr-39-release-hold` | Open / draft / unmerged | Restore pre-PR-39 tree; base is `main` |
| Dependency PR #41 | `security/dependency-remediation` | Open / draft / unmerged | Patched dependency lockfile and Java 25 CI correction; base is PR #40 branch |
| CTO PR #43 | `cto/payment-integrity-release-readiness` | Open / draft / unmerged | Payment idempotency, webhook validation and server Firestore identity; base is PR #41 branch |

These are stacked candidate changes. Do not merge PR #41 or #43 independently of their base. PR #40's rollback diff still requires independent review. No production deployment, live database mutation, credential change or hosting configuration change is authorized by this engineering work.

## 2. Implemented in the CTO candidate

### Payment order idempotency
- Invoice ID is deterministic for the authenticated employer UID + request ID.
- A server-side invoice reservation is committed before calling the payment provider.
- A completed replay returns the existing provider order instead of creating another.
- A request with an existing unresolved reservation is blocked with HTTP 409 rather than blindly creating another order.
- Finalization binds one provider order to the reservation and verifies owner, request, campaign, amount and currency.

**Operational limitation:** a reservation may remain in `creating_order` if the provider outcome is ambiguous or the application loses the provider response. Reconcile the deterministic Razorpay receipt against the provider dashboard/API before any manual repair or retry. Do not delete or reset the reservation without provider-side evidence.

### Candidate privacy and consent enforcement
- Candidate projection reads now require the projection version, employer identity, approved consent timestamp and all four sharing scopes to match the student's current consent record.
- Scope changes or revocation make old projections unreadable until a new projection is generated.
- Re-provisioning refreshes an existing projection rather than leaving stale fields in place.
- Verified evidence is included only when its claim type maps to an enabled academic, skill/assessment or project scope; unsupported claim types are omitted.
- Backend and Firestore Emulator regression tests cover stale timestamps, mismatched employers, projection refresh and hidden evidence.

### Webhook integrity
- Resolve the invoice from provider order ID when webhook notes omit invoice ID.
- Require exact provider order, amount and currency match before changing invoice status.
- Record immutable webhook events.
- Prevent a late authorization/failure event from downgrading an already-paid invoice.

**Not yet implemented:** refund lifecycle, partial refunds, chargeback/dispute handling, settlement reconciliation and automated stuck-reservation recovery. These remain release blockers for commercial live use.

### Dependency audit follow-up
- An earlier CI attempt identified a high-severity advisory affecting Recharts' resolved `es-toolkit@1.51.0`.
- The candidate pins `es-toolkit@1.53.1` in the root override and lockfile.
- The exact-head CI audit subsequently passed on candidate SHA `10fcb32745eae75d2638e2353a69d7f5420b7717`.

### Firestore server identity
- Trusted Firestore writes obtain Google Cloud access tokens through `google-auth-library` / Application Default Credentials.
- Optional `GOOGLE_SERVICE_ACCOUNT_JSON` is for a dedicated least-privilege service account where the host has no native workload identity.
- `FIREBASE_PROJECT_ID` explicitly selects the server-side Firestore project; it must match the approved environment.
- In-process rate-limit buckets are bounded to 10,000 entries and ingress proxy trust is configurable with `TRUST_PROXY_HOPS`.
- End-user Firebase ID tokens remain actor-authentication evidence and are not used as the server's Firestore privilege.
- The emulator/mock regression suite asserts that server access credentials, not the user's Firebase ID token, authorize trusted writes.

**Not yet verified:** actual production service-account binding, least-privilege IAM roles, secret provisioning, access-token refresh, verified proxy-hop count and a real Firestore integration test on a non-production project.

## 3. Exact-head CI evidence

- Candidate SHA: `10fcb32745eae75d2638e2353a69d7f5420b7717`.
- GitHub Actions workflow run #1174 (run ID `51554629391`) completed successfully on this exact head.
- All 17 substantive steps succeeded: typecheck; matching, trusted-backend and commercial regression suites; high/critical dependency audit; Firebase Auth/Firestore emulator authorization tests; application build; startup smoke test; production-container build; production-container smoke test.
- The successful CI result does not establish real Firestore integration, live Razorpay behavior, authenticated browser acceptance, production IAM correctness, load capacity or operational readiness.
- A Vercel preview previously reported Ready; authenticated browser QA was not verified and is not claimed.

## 4. Mandatory release gates

| Gate | State | Evidence still required |
|---|---|---|
| PR #40 rollback review | OPEN | Full diff review; verify no later legitimate change is lost |
| PR #41 dependencies | CI qualification reported PASS on run #868 | Revalidate after final stacked candidate changes |
| PR #43 automated CI | PASS on SHA `10fcb327` | Re-run after any subsequent commit; retain exact SHA evidence |
| Firestore authorization | PARTIAL | Real non-production integration with service identity + Emulator allow/deny matrix |
| Production IAM | NOT VERIFIED | Dedicated service identity, minimum roles, project/database scoping, rotation |
| Payment operations | NOT READY | Merchant activation, provider order reconciliation, refunds, settlement, GST/invoice policy |
| Rate limiting | NOT READY | Distributed limiter or approved edge/WAF policy; current in-process buckets are not multi-instance protection |
| API/browser security | PARTIAL | CSP origin inventory, CORS policy, proxy trust, abuse tests, secret scanning |
| Privacy and employment safeguards | NOT APPROVED | Privacy notice, retention/deletion, terms, jurisdictional employment/anti-discrimination review |
| Reliability | NOT VERIFIED | Load/capacity, backup/restore, dependency failure, disaster recovery and rollback drills |
| Live controlled pilot | NOT STARTED | Approved synthetic employer/institution/student accounts; full recruitment lifecycle; consent revocation and audit reconstruction |
| Hosting and release mapping | NOT VERIFIED | Approved host, exact project/service, domain/TLS, deployment SHA mapping, environment separation |
| Operations | NOT READY | Monitoring/alerts, SLOs, on-call/support owner, incident response, credential rotation and release runbooks |
| Independent review | OUTSTANDING | Independent security review and explicit owner release approval |

## 5. CTO execution sequence

1. Complete PR #43 code review and exact-head CI; fix all compile, unit, emulator, build and container failures. **Automated CI gate for SHA `10fcb327` is complete.**
2. Add non-production Firestore integration qualification using a dedicated least-privilege service identity; verify that end-user tokens cannot write server-owned collections.
3. Complete payment lifecycle: provider response validation, webhook event coverage, refunds/partial refunds, settlement reconciliation, stuck-order reconciliation and audit reconstruction.
4. Replace in-memory-only request throttles with an approved distributed control or verified edge policy; test proxy/IP handling and memory bounds.
5. Complete application security review: tenant isolation, all role transitions, consent scope/revocation, candidate projection freshness, admin dual control, secret scanning, CSP/CORS and dependency inventory.
6. Complete privacy, legal, tax and commercial approvals before real candidate or payment data is processed.
7. Complete hosting configuration, secrets, backups, monitoring, incident response, rollback and load/capacity qualification.
8. Run a synthetic controlled pilot on the exact release candidate and capture attributable evidence.
9. Obtain independent review and explicit release approval. Only then may a separate deployment authorization be considered.

## 6. Release rule

A green build, successful emulator test, open pull request, or code implementation is not proof of production readiness. Mark a gate PASS only when evidence is tied to the exact release SHA and environment. Do not use real candidate PII or live payment credentials during qualification.

**Current decision: DO NOT DEPLOY. Production remains HOLD.**


## 7. No-surprise-billing / cost-control gate

- Added `docs/COST_CONTROL_AND_BILLING_POLICY.md` on this branch.
- Default approved infrastructure spend is ₹0/month. Paid plan changes, billing-account linkage, usage-based services, paid add-ons, SMS, hosted AI, autoscaling and new resources require separate explicit approval.
- Read-only Render account inspection found two NexusTalent services on Free compute, both attached to the same repository, with auto-deploy disabled. No Render Postgres instances were returned. Do not delete or suspend either service without a separate approved change.
- Read-only Vercel team inspection returned a Hobby team whose linked project list does not include the Campus-/NexusTalent repository. No NexusTalent Vercel project was verified through that team.
- The repository uses Firebase Auth and Firestore. The configured Firebase project is `quadratic-button-s8gvj` and the client config names a non-default Firestore database. Firebase plan, billing-account linkage, eligible free database, usage, payment methods and invoices remain unverified.
- Firebase Spark is the strict no-bill target: do not attach Cloud Billing or switch to Blaze. Confirm the named Firestore database is the single free-eligible database. If quotas are exhausted, accept product suspension rather than silently upgrading.
- Render workspace usage/payment-method/spend-limit state and Firebase billing state must be verified directly by the owner. The connected interfaces used for this audit did not expose invoice/billing details or secret values.
- The cost-control document is policy and audit evidence, not proof that the providers are currently configured at ₹0. **Cost/billing verification remains OPEN.**
- No service, billing plan, credential, payment method, project, database, or deployment was changed by this audit.


### Render usage follow-up — 24 Dec 2026
- Read-only metrics returned 34 bandwidth datapoints totaling ~2.509 MB for `nexustalent-zero-cost-v2` between 24 Nov and 19 Dec 2026 (latest returned point).
- `nexustalent-zero-cost` returned no bandwidth datapoints in the queried window.
- HTTP request-count and instance-count metrics returned no datapoints for either service. First-page event history returned no events.
- These are incomplete service metrics, not workspace billing records or invoice evidence. Render payment-method state, workspace spend limit, instance-hour usage, build minutes, aggregate bandwidth, invoices and charges remain UNVERIFIED.
- No Render resource was changed. Cost/billing gate remains OPEN.
- Detailed limitations are recorded in `docs/COST_CONTROL_AND_BILLING_POLICY.md` (follow-up commit `f98353f5087f728e242f38ef14272365de746704`).


## 24 Dec 2026 — Zero-billing engineering and Firestore usage checkpoint

**Branch:** `cto/payment-integrity-release-readiness`  
**PR:** #43 (stacked on `security/dependency-remediation`; draft/open/unmerged)  
**Latest commit:** `c307d5f9ad8b72320e6a8aabc338aaf99eaf2e0e`  
**Release status:** PRODUCTION HOLD

### Verified repository changes

- Runtime AI mode resolves missing/invalid configuration to deterministic fallback. Hosted Gemini requires explicit external-provider approval AND zero-cost acknowledgement. Ollama is restricted to loopback HTTP endpoints.
- New Razorpay order creation requires `PAYMENTS_ENABLED=true`; example environment defaults to false. Signed webhook reconciliation remains enabled for legitimate in-flight provider events.
- Student Career Passport evidence listener is capped at 100 records; the UI warns when the cap is reached. The query avoids adding a new composite index dependency.
- Candidate projection rejects more than 100 evidence references before fan-out reads; API returns HTTP 409. Regression test verifies no evidence reads and no writes occur for an oversized set.
- Whole checked-in application TS/TSX source scan found no Firestore polling loop. Auth context uses a user-document point read; role-specific collection listeners have cleanup and caps of 100–500 records. These are bounded snapshots, not cursor pagination.
- Candidate projection read budget is now explicit. Admin review queue and student evidence history still need cursor pagination for larger volumes.

### CI evidence

- Run #1187 (commit `d7bb77227e1470ea9cb819ef8aafcd314c622226`) completed successfully, but predates the evidence-history and projection-read-budget changes.
- Runs #1192 (code commit `8c41c3db29f0fc35ad9e7b83b0ca91d6e1c79c28`) and #1193 (latest documentation commit `c307d5f9ad8b72320e6a8aabc338aaf99eaf2e0e`) were observed queued/in progress. Do not claim latest-head acceptance until #1193 completes successfully.
- Earlier #1190 succeeded on `fd9e5dabb8a6bce6795b648750e8984ae1fefb52`; it predates the candidate-projection fan-out cap.

### Billing and operational state

- Target approved infrastructure spend remains ₹0/month.
- Firebase Spark/no-linked-billing and Render Free/payment-method/spend-limit/invoice state remain owner-console verification items. No billing setting was changed.
- No production deployment, merge, service suspension, database migration or paid provider activation was performed.
- Source limits do not establish actual provider cost. Measure Firestore usage in a synthetic pilot and inspect provider billing consoles before any traffic expansion.

### Next gates

1. Wait for latest-head CI #1193 and resolve any failures.
2. Complete cursor pagination for student evidence and admin review queue before volume growth.
3. Review whether super-admin's 500-user live listener should become an on-demand paginated query; do not reduce it blindly because the current admin UI consumes the list.
4. Measure Firestore read/write usage using synthetic role accounts.
5. Verify Firebase and Render billing account settings directly.
6. Keep production HOLD until independent security, privacy, operational, billing and rollback gates are accepted.


## 24 Dec 2026 — Career Evidence cursor pagination

- Student Career Passport history now uses a realtime first page of 50 records, ordered by `submittedAt DESC, document ID DESC`, with explicit cursor-based “Load older evidence” pages of 50.
- Admin Career Passport review queue uses the same stable ordering and page size, constrained to `submitted` and `under_review` records. Reviewed/closed records are removed from the local queue; later first-page snapshots preserve only still-active older queue items.
- `firestore.indexes.json` defines the two required composite indexes (student ID + submission time; status + submission time), including the document-ID tie-breaker. `firebase.json` now registers the index file.
- Emulator regression coverage exercises 123 student records across 50/50/23 pages, cursor exhaustion, duplicate-free results, stable timestamp/document-ID order, and the admin status-in query across pages.
- A first emulator attempt exposed shared test-fixture contamination in the admin test; the fixture now clears Firestore before seeding. The subsequent emulator run is pending/processing on an earlier intermediate PR head; do not mark the current head as CI-passed until a run validates its exact SHA.
- These are source and emulator changes only. Composite indexes have **not** been deployed to Firebase; real-project index readiness, Firestore usage, Spark/billing state and free-database eligibility remain unverified. Production remains HOLD.


## 24 Dec 2026 — CI acceptance for evidence pagination

- Exact PR head `48b705827cddb18f34945c36c6975c4d9bb6b40b` passed NexusTalent Production Gate run #1203 (GitHub Actions run `51560897809`). All 17 substantive stages succeeded: typecheck; matching, trusted-backend and commercial regression suites; high/critical dependency audit; Firestore/Auth emulator authorization tests; application build/startup smoke; production-container build and smoke.
- This confirms repository/CI acceptance for this code snapshot only. It does not verify the live Firebase project's billing linkage, Spark plan, named-database free quota, deployed indexes, production usage, or operational SLA.
- No Firebase index deployment, application deployment, merge, billing/configuration change or paid service activation was performed. PR #43 remains draft/open; production remains HOLD.


## 24 Dec 2026 — Authentication cache hardening (engineering-only; tests deferred)

- Replaced raw Firebase ID-token strings as in-memory cache keys with SHA-256 token digests. The raw bearer token is no longer retained as a cache key.
- Replaced the previous whole-cache flush at the 5,000-entry threshold with bounded least-recently-used eviction and expiry pruning. Active entries are retained under pressure rather than invalidating every cached session at once.
- Added an 8 KiB bearer-token input ceiling and an 8-second timeout to the Firebase Identity Toolkit account-lookup request.
- Cache remains process-local and has a five-minute verification cache lifetime. This is not a distributed session/revocation system; multi-instance rate limiting and centralized identity/session controls remain release gates.
- Commit: `979d4b8415a004303da7b08f146f4227a5eff655`.
- Per owner direction, no test, build, emulator, browser, or deployment validation was started in this engineering pass. Exact-head validation is intentionally deferred.
- No provider settings, billing, secrets, Firebase resources, payment settings, merge, or deployment were changed.


## 24 Dec 2026 — External request time bounds (engineering-only; tests deferred)

- Added a 30-second abort deadline to local Ollama generation so a stalled local model cannot hold an API request indefinitely.
- Added a 12-second abort deadline to Razorpay order creation. If the provider request times out after dispatch, the deterministic invoice reservation remains in `creating_order`; the caller must reconcile the provider receipt/order before any retry. The code deliberately does not reset the reservation or create a second order on timeout.
- Firebase Identity Toolkit lookup has an 8-second deadline from the preceding auth hardening commit.
- Code commit: `7b0ac3bbb39dc455c3f26fc4c8adfdcd511e9283`.
- Tests/build/emulator/browser/deployment validation remain deferred by owner instruction. No provider settings, credentials, billing, live payment calls, merge, or deployment were changed.


## 24 Dec 2026 — Realtime pagination cursor correction (engineering-only; tests deferred)

- Student evidence history and the admin review queue now refresh their first-page cursor on every realtime snapshot, including after older pages have been loaded.
- Previously, the cursor stopped tracking the live first page after the user loaded older records. A new submission or a status transition could move the page boundary while leaving a stale cursor, potentially skipping the record at that boundary on the next page request.
- Existing deduplication remains in place; the older-page list is preserved while the live first page updates.
- Commits: student panel `fafab75278db0cf16981ba3300484d47e78bb196`; admin panel `427decb6435e9e3372f037370ea62936bc828da1`.
- Tests/build/emulator/browser validation intentionally deferred. Exact-head acceptance remains OPEN.


## 24 Dec 2026 — Razorpay webhook integrity hardening (engineering-only; tests deferred)

- Webhook event types are now allow-listed to the four implemented events: `payment.authorized`, `payment.captured`, `payment.failed`, and `order.paid`.
- Provider event IDs are hashed before use as Firestore document IDs. The original provider event ID remains in the immutable event record. This prevents externally supplied slash/path characters from altering Firestore document paths while preserving deterministic replay handling.
- Payment webhooks require a valid payment ID; all supported events require a valid order ID, positive safe-integer amount, three-letter currency, and event-consistent status.
- The HTTP route now rejects incomplete payloads before trusted persistence. `order.paid` status is taken from the order entity rather than incorrectly falling back to the literal event name.
- Invoice state can transition to `paid` only from `issued`, `authorized`, or `payment_failed`. A later capture for an already-paid invoice is retained as a billing event but cannot re-apply the paid transition or replace the invoice's last-payment reference.
- Commits: `31835970ddd275a28a102430e2851678022c8e80`, `7c1115ef0adcc7f96f3144fbb158b200a47feb04`, `221cbfc20345a17421eae4f7406075844f02ff0b`.
- No payment credentials, provider dashboard settings, live payment calls, or commercial activation were changed. Refunds, partial refunds, disputes, chargebacks, settlement reconciliation and stuck-order recovery remain unimplemented release gates; they require a separately designed and reviewed ledger/reconciliation workflow.
- Tests/build/emulator/browser validation intentionally deferred by owner instruction. These changes are engineering work, not acceptance evidence.


## 24 Dec 2026 — Controlled Razorpay order reconciliation (engineering-only; tests deferred)

- Added `POST /api/commercial/razorpay/reconcile`, protected by Firebase authentication, the existing request rate limiter, and an employer-owner check performed before any provider request.
- The caller supplies the reserved invoice ID and the exact Razorpay order ID obtained from the merchant's provider records. The server performs only the documented `GET /v1/orders/:id` lookup; it does not create, update, capture, cancel, refund or otherwise mutate a provider order.
- Reconciliation checks the provider order ID, unique receipt, invoice note, employer UID note, campaign note, amount, currency and supported order status against the existing `creating_order` invoice reservation. Conflicting or already-bound orders fail closed.
- A successful match transactionally binds the existing invoice to the provider order, records the provider order status/amount-paid observation, creates an immutable billing audit event, and restores the pending campaign-charge linkage. Replays for the same order are idempotent; a different order cannot replace an existing binding.
- Provider order status `paid` does **not** mark the invoice paid or create a payment record. The invoice remains subject to the signed payment webhook path, which validates payment ID, order ID, amount and currency before applying the paid transition. This avoids treating an order-level status snapshot as a substitute for payment-level evidence.
- The lookup requires existing Razorpay credentials and is not a free provider entitlement; no API calls were made in this engineering pass. Reconciliation remains unavailable until the owner configures approved credentials and confirms the correct test/live environment. No credentials or provider settings were changed.
- The caller must obtain the exact order ID from merchant records when the original POST outcome was ambiguous. No undocumented receipt-search endpoint or automatic second order creation is assumed.
- Official API reference for the read-only lookup: Razorpay `GET /v1/orders/:id` (<https://razorpay.com/docs/api/orders/fetch-with-id/>).
- Commits: `53f1da0ecbbf9d912f4292518457062b32575d20`, `4b19c1cdd40509fffd9bef19cc8a4d296e50f696`, with owner-precheck hardening in the follow-up source commits.
- Per owner instruction, tests, builds, emulator, browser and deployment validation remain deferred. Exact-head acceptance is OPEN.


- Operator recovery steps and stop conditions are documented in `docs/RAZORPAY_RECONCILIATION_RUNBOOK.md`.


## 24 Dec 2026 — Administrator privilege and rate-limit hardening (source-only)

- `PROVISION_USER_ROLE` no longer permits single-actor creation of `super_admin` accounts, modification of existing super-admin roles, or self-role changes. These operations require a separate dual-control workflow, which is not yet implemented. This is a deliberate fail-closed restriction, not a claim that dual control is complete.
- The process-local rate limiter no longer evicts unexpired counters to make room for new keys. It prunes expired entries and rejects new keys with HTTP 429 while the bounded 10,000-entry table remains full.
- Rate-limit keys now use a bounded route template (where Express exposes it) and SHA-256 digest rather than unbounded request paths. The AI limiter uses the same normalized keying.
- `TRUST_PROXY_HOPS` now defaults to `0`; a nonzero value must be explicitly set after the real ingress topology is verified. Incorrect proxy trust can undermine IP-based throttling.
- Production startup now requires an explicit `RATE_LIMIT_EXPECTED_INSTANCES` setting and refuses values other than `1`. This prevents knowingly deploying the process-local limiter as a multi-instance control. It does not discover or enforce host autoscaling at runtime; the actual host must be configured to one instance. If that cannot be guaranteed, deployment remains blocked until a shared limiter is separately approved and implemented.
- No Redis, database, paid service, new provider, or billing change was introduced. The process-local limiter remains unsuitable for horizontal scaling; official express-rate-limit documentation confirms its memory store does not synchronize counters across servers (<https://github.com/express-rate-limit/express-rate-limit/blob/main/docs/reference/stores.mdx>).
- Tests/builds/emulator/browser checks remain deferred by owner instruction. These edits have no exact-head validation claim.


## 24 Dec 2026 — Tenant workflow and consent-boundary hardening (source-only)

- Institutional student activation now requires the related employer call to be in `accepted` or `countered` state, confirms the call institution is the acting institution, and rechecks that the campaign employer and targeted-institution list match the call before creating opportunities.
- Student consent decisions, per-campaign consent-scope values, and global consent decisions now require actual JSON booleans. Strings such as `"false"` can no longer be coerced to truthy approval.
- Existing ownership checks remain in place for employer campaign creation/calls, institution call responses, institution-owned student activation, student-owned consent and opportunity transitions.
- Administrator role provisioning now blocks self-role changes and all single-actor creation or modification of `super_admin` accounts. A dedicated dual-control approval workflow remains unimplemented and is a release gate; the restriction is fail-closed.
- Rate-limit counters are bounded without evicting active entries. At capacity, new keys are throttled. Keys use hashed normalized route templates. Proxy trust defaults to zero and must be explicitly configured after topology verification.
- Production startup requires an explicit single-instance rate-limit declaration. This is a guardrail, not proof of host topology. The operator must separately verify that the selected host cannot scale beyond one instance until a shared limiter is approved.
- No tests/build/emulator/browser validation was run. All source changes remain unqualified at the exact current head.


## 24 Dec 2026 — Two-person super-admin role change workflow (source-only)

- Added `REQUEST_SUPER_ADMIN_ROLE_CHANGE`: a super-admin may request a role change for a different account. The transaction records the requested role, observed current role, requester, 24-hour expiry and immutable audit linkage. It does not change the target account.
- Added `APPROVE_SUPER_ADMIN_ROLE_CHANGE`: a second, distinct super-admin must approve the pending request. The transaction rejects self-approval, target-as-approver, expired/non-pending requests and any target account whose role changed since the request.
- Approval atomically updates the user role and marks the request approved. Both request and approval are audit-logged through the existing trusted mutation transaction.
- The legacy single-actor `PROVISION_USER_ROLE` action remains fail-closed for super-admin creation/modification and self-role changes. The new workflow is the only path for those role changes.
- This implementation does not yet provide a dedicated admin UI or a pending-request listing endpoint. Authorized super-admins need a secure operational view of pending request IDs before this can be used ergonomically; this is a release gate. The backend actions are not evidence of production readiness.
- Tests/builds/emulator/browser checks remain deferred. Exact-head validation remains OPEN.


## 24 Dec 2026 — Recruitment placement and institution authority checks (source-only)

- Employer-call responses now revalidate campaign employer ownership and institution targeting, rather than relying only on the call document's institution ID.
- Student activation now requires the institution to be currently empanelled, in addition to the existing call acceptance/counter and student-institution ownership checks.
- Candidate-stage transitions revalidate campaign ownership/targeting and verify the student's current institution association.
- Offer acceptance now requires the linked offer record to exist, match the opportunity/student/employer, and still be in `issued` state. The offer is atomically marked accepted with the student's acceptance.
- Joining now requires the linked offer to be accepted; the offer is marked joined. Placement salary and success-fee compensation are derived from the accepted offer terms rather than the opportunity's indicative salary field.
- These checks reduce reliance on client-supplied workflow state. They do not replace end-to-end tests or a full audit of every Firestore collection and read path.

- Employer calls now require the recipient institution to be currently empanelled. Student consent rechecks campaign-employer, targeted-institution and student-institution lineage against the persisted opportunity.


## 24 Dec 2026 — Dual-control administrator workflow usability (source-only)

- Added an authenticated `GET /api/admin/super-admin-role-changes` endpoint. It rechecks the caller's current Firestore user role server-side and returns at most 100 pending role-change requests; it does not expose the collection to direct client reads.
- Added a bounded pending-request view to the Super Admin portal with explicit refresh, expiry display, requester/target/role details and second-administrator approval action.
- The user-role screen now submits promotion to `super_admin` and any change to an existing `super_admin` through the dual-control request workflow. Ordinary non-super-admin role provisioning continues through the existing restricted single-actor path.
- Approval remains transactionally revalidated by the trusted backend: requester and approver must differ, target cannot be the approver, request must be pending/unexpired, and the target's role must still equal the role observed at request time.
- The pending list is capped at 100 and has no pagination yet. It is an operational UI for currently returned requests, not a complete audit/history interface. No request was created or approved during source engineering.
- No tests, builds, emulator checks, browser checks or live Firebase reads were run. Exact-head qualification remains OPEN. Production remains HOLD.


## 24 Dec 2026 — Tenant-boundary and payment-lifecycle source audit (source-only)

### Implemented in this tranche
- Firestore role helpers now authorize against the current server-managed `users/{uid}.role` record rather than trusting `request.auth.token.role` custom claims. This prevents a stale role claim from continuing to authorize a revoked role. This source change still requires Security Rules emulator qualification.
- Recruitment campaign creation validates bounded identifiers, title and a bounded/unique institution-target list before server-owned writes.
- `SEND_CALLS` now caps each batch at 100, validates call and institution identifiers, and rejects duplicate institution targets within one batch; existing employer ownership and current institution empanelment checks remain enforced.
- Institution call responses now bound offered candidate counts, counter extensions and response-note size before persisting client-supplied response values.
- Student consent-scope changes now re-read the campaign and require current approved consent, matching employer lineage and current institution targeting.

### Payment lifecycle audit findings / explicit gaps
- The verified payment path currently covers invoice reservation, Razorpay order creation, signed webhook processing for authorized/captured/failed/order-paid events, and read-only order reconciliation.
- Webhook processing requires signature verification and checks event/status, order, amount and currency against the invoice before applying an allowed invoice transition. Payment capture/order-paid remains the authoritative paid transition; provider order snapshots alone do not mark invoices paid.
- Refunds, partial refunds, chargebacks/disputes, settlement/bank reconciliation, fee/tax accounting, payment reversals and a finance-admin exception queue are not implemented in the inspected backend. Do not represent these as supported. No provider write APIs for these actions were added.
- A distinct event per payment attempt is retained, but the present invoice model is not a complete multi-payment-attempt/refund ledger. Finance operations must remain manual and outside this platform until separately designed and approved.

### Remaining tenant and payment release gates
- Audit all remaining profile mutation actions, collection read queries and UI direct-Firestore paths against the current role document and tenant ownership; this pass is not a complete whole-repository certification.
- Review Firestore Rules role lookups, query compatibility and performance under the emulator; stale custom-claim behavior change is not runtime-qualified.
- Add explicit finance-domain models and dual-control workflows for refunds/disputes/settlements only after requirements, provider capabilities and approval authority are defined.
- No tests, builds, emulator checks, browser checks, live Firebase calls or Razorpay API calls were run. No credentials or provider settings were changed. Production remains HOLD.


## 24 Dec 2026 — Profile authority, curated discovery and pre-consent privacy hardening (source-only)

### Implemented in this engineering pass
- Firestore authorization uses the current server-managed `users/{uid}.role` record. Client custom role claims are not authoritative. Direct client role edits are denied; super-admin role changes remain on the audited dual-control backend path.
- Initial user, employer, institution and student profile creation is constrained by Firestore Rules. Employer and institution self-registration cannot mark the entity verified/empanelled or set trusted operational metrics. Student self-registration cannot self-verify platform status, placement, or verified skills.
- Self-declared skills are now stored separately from the trusted `skills` list and rendered as explicitly unverified. Trusted verified-skill writes remain server-owned.
- Private `employers` and `institutions` documents are readable only by their owner and super-admin. Public discovery now uses separate `publicEmployers` and `publicInstitutions` projections. Public projections omit private employer identifiers/contact details and institution placement-officer contacts, accreditation and specializations. The trusted verification/empanelment mutations publish the curated public projection only after the corresponding status change.
- Student profile direct updates are allow-listed; availability, verification, consent, evidence, placement and verified skills remain trusted-server workflows. Private employer/institution profile updates are currently denied to browser clients pending audited profile-edit endpoints.
- Recruitment activation now creates opportunity records with `consentGranted: false`. Employer opportunity reads and listeners require `consentGranted == true`; the student consent transition is the only workflow that grants this flag. Candidate-stage advancement fails closed before explicit consent, except a student's ability to decline an invitation.
- Campaign documents no longer receive embedded `candidateOpportunities` arrays. The activation workflow removes a legacy embedded candidate array when it next updates a campaign; Firestore Rules deny tenant reads of campaign documents that still contain that field, avoiding cross-institution candidate disclosure.
- Trusted Career Passport verification currently accepts only a currently empanelled institution or verified employer as authoritative source. Assessment-provider/platform evidence is blocked until a governed provider registry and authority model exist.
- Bounded identifiers, batch limits, candidate feedback/offer text limits, dispute reason limits and explicit dispute outcome validation were added to trusted profile/recruitment actions. A composite index was added for employer opportunity queries scoped to explicit consent.
- Added/updated Firestore Rules and trusted-backend regression cases for role authority, self-verification denial, private/public profile separation, pre-consent candidate privacy, legacy campaign privacy, evidence provenance and public projection synchronization. These are authored source tests only; they have not been executed.

### Migration and release gates still open
- Existing verified employer/institution records need a controlled backfill into the new public projection collections. Existing campaign documents containing `candidateOpportunities` need a controlled, audited sanitization migration. Until these data migrations are qualified and applied, some discovery/campaign reads may intentionally fail closed. No live Firestore data was read or changed in this pass.
- Profile-edit flows for private employer/institution records must be implemented as audited server mutations before those edits are re-enabled; browser writes are currently denied.
- Assessment-provider/platform evidence requires a governed provider registry, issuer authorization and evidence provenance policy before it can be marked verified.
- Run Firestore Rules emulator tests, trusted-backend tests, typecheck/build, index/query qualification and browser workflows only in the separately authorized test phase. No tests, builds, emulator checks, CI runs, browser checks, live Firebase calls or Razorpay calls were run in this pass.
- Payment lifecycle gaps remain: refunds, partial refunds, disputes/chargebacks, settlement/bank reconciliation, fee/tax accounting and finance exception workflows are not implemented.
- Production remains HOLD. No credentials, billing settings, live provider settings, production data, deployments, merges or branch/workspace topology were changed.


## 24 Dec 2026 — Verified-tenant recruitment gates and candidate registration trust boundary (source-only)

- Employer verification is now rechecked at campaign creation, institutional call dispatch, candidate projection provisioning, and employer-driven opportunity stage changes. Student consent submission checks that the campaign employer remains verified before granting consent; declining remains available without granting data access.
- Institution empanelment is rechecked before responding to calls, provisioning candidate projections, and institution-driven stage changes.
- Firestore Rules now require current employer verification for employer reads of consented opportunities and candidate projections, and current institution empanelment for institution reads of calls and opportunities. Existing tenant ownership and explicit candidate consent checks remain in place.
- Candidate stage transitions validate the opportunity identifier before document lookup. A student may decline an invitation while `consentGranted` remains false; all other stage changes still require consent.
- The independent-candidate trusted registration path now builds a closed profile object instead of spreading arbitrary client fields. It allow-lists credential metadata, bounds academic values and project content, keeps verified skills empty, forces platform verification to pending, forces placement to in-process, and uses an empty institution ID for independent registration. Default privacy settings are restrictive.
- Added source regression cases for unverified employer campaign creation, consent-free invitation decline, and rules denying opportunity reads to unverified/non-empanelled tenants. Existing trusted-backend fixtures were updated to include current verified employer state where appropriate.
- Tests, builds, Firestore emulator, browser workflows and CI were not run or manually triggered. These are authored regression cases awaiting the separately authorized test phase. Production remains HOLD; no live Firestore reads/writes, provider calls, credentials, billing settings, merge or deployment occurred.
