# NT-F01 / NT-F02 source-level security review

**Review status:** source inspection completed; infrastructure evidence and independent review pending; prior CI snapshot is historical
**Reviewed branch:** `security/payment-integrity`  
**Historical CI head:** `6b53a938e61b6ac15826a836671749809585e1e1`
**Scope:** Firestore access architecture, privileged server mutations, role enforcement, and Firestore Security Rules. This is not a production IAM inspection or penetration test.

## NT-F01 — production database privileges

### Verified from source
- The application accesses Firestore through the Firestore REST API in `server/trustedBackend.ts`.
- `token()` uses a caller Firebase ID token when `firebaseIdTokenContext` is populated; otherwise it obtains `GOOGLE_OAUTH_ACCESS_TOKEN` or a Google Compute metadata service-account token.
- HTTP routes verify the Firebase ID token and derive the actor UID from the verified identity. Read-only employer authorization lookups may use caller-token context.
- Server-owned writes to audit events, recruitment records, Career Passport evidence, candidate projections, and commercial ledgers use Google workload identity because Firestore Rules deliberately deny browser writes to those collections. Each corresponding backend handler re-reads the authoritative user record and enforces role, tenant ownership, consent, and request/payload identity before writing. This is a privileged server boundary and therefore requires complete route inventory and independent review.
- Matched-order reconciliation and authorized match-insight context also use server workload identity and contain their own server-side authorization checks. Reconciliation requires distinct proposer and approver UIDs.
- No service-account key or OAuth access token is embedded in the inspected source.

### Not verified
- Deployed runtime service account identity and effective IAM roles.
- Whether the runtime identity has only minimum required Firestore/Auth permissions or can access unrelated Google Cloud resources.
- Whether `GOOGLE_OAUTH_ACCESS_TOKEN` is set in any deployment environment, who can set it, or its lifecycle.
- Production Firestore/Auth IAM, inherited project roles, service-account impersonation grants, key inventory, and audit-log evidence.

### Assessment
**NOT VERIFIED — production IAM least privilege.** Source code cannot prove deployed IAM scope. Do not mark NT-F01 closed based on source inspection alone.

### Required evidence
1. Identify the exact production runtime service account and deployment identity.
2. Export effective project, database, Firebase Auth, and service-account IAM bindings, including inherited roles and impersonation grants.
3. Demonstrate only required operations are possible and that the runtime cannot administer IAM, create keys, or access unrelated resources.
4. Confirm no long-lived service-account keys; document rotation/revocation and audit-log monitoring.
5. Obtain independent review of the least-privilege matrix against the deployed service.

## NT-F02 — privileged database functions and authorization

### Verified from source
- Privileged profile mutation actions are enumerated in `TrustedProfileMutationAction`; the server derives the actor UID from verified Firebase identity middleware rather than request JSON.
- `executeTrustedProfileMutation` loads the actor's `users/{uid}` record and checks `actor.role === 'super_admin'` for privileged actions.
- Firestore rules use `users/{uid}.role` as the authoritative role whenever the user document exists. The token role claim is only a fallback when no user document exists. In particular, `isSuperAdmin()` does **not** require a `super_admin` token claim. A previous description of the claim as an independent second enforcement layer was inaccurate and is corrected here.
- The rules emulator tests cover a stored-role-only administrator, stale super-admin token after stored-role demotion, cross-employer consent denial, and client attempts to modify role or identity-sync status.
- The legacy `PROVISION_USER_ROLE` path blocks super-admin promotion and demotion before a Firestore commit.
- Reconciliation functions use server workload identity but independently validate the administrator's stored role. Approval rejects self-approval and requires a pending proposal and matching evidence.
- Match-insight context is reconstructed server-side after checking employer role, campaign ownership, and approved consent; client-supplied profile and requirement objects are not accepted by that route.
- Candidate-profile reads require the requesting employer to match the profile's `employerId` and current approved campaign consent for that same employer.
- Candidate projection writes are rebuilt from currently approved consent scopes. Projection reads now require the exact `consentUpdatedAt` version used to build the projection to match the student's current campaign-consent version; revocation, scope edits, and later re-consent invalidate stale materialized fields until a fresh projection is provisioned.
- Recruitment transition and Career Passport evidence replay now bind request IDs to actor/action/payload fingerprints; candidate projection replay also binds the exact consent scope. Reuse with a conflicting payload fails closed.
- Direct client writes to career evidence, offers, audit events, requirements, campaigns, calls, opportunities, and commercial records are denied by the inspected rules.

### Residual concerns
- The Firestore user document role is authoritative in rules. Every route, client write, administrative workflow, and workload-identity function capable of changing `users/{uid}.role` must be inventoried and reviewed.
- The `users/{uid}` create rule permits an authenticated user to create their own record with role `student`, `institution`, or `employer`. Confirm that self-selection of institution/employer role is intended and that all downstream permissions remain safe before treating role enrolment as verified.
- The source review does not establish that every exported server function has complete route-level authentication, authorization, validation, replay protection, and audit coverage in the deployed build.
- Firestore emulator tests validate rules separately from mocked trusted-backend tests. They do not prove the full production identity-to-transaction boundary.
- Workload identity bypasses Firestore Security Rules. Every server function using it must maintain explicit, tested authorization and narrowly scoped inputs.
- The new per-request Identity Toolkit lookup has helper tests, but the Express middleware still needs direct integration tests for Firebase responses, revoked/disabled accounts, network failure, and service errors.

### Assessment
**PARTIALLY VERIFIED — source-level authorization controls exist; complete privileged-function assurance remains open.** The review found no demonstrated exploit in the inspected paths, but the role-enrolment and role-authority boundaries above require explicit review. Do not mark NT-F02 closed until independent review and end-to-end tests cover every privileged action, lifecycle transition, and workload-identity path.

### Required evidence
1. Inventory every privileged server export and HTTP caller; confirm authentication, actor derivation, authorization, schema validation, replay protection, and audit record.
2. Test ordinary user, employer, institution, student, stored-role-only administrator, revoked administrator, disabled account, and cross-tenant cases end to end.
3. Verify the authoritative admin provisioning/revocation process synchronizes Firestore role and Firebase custom claims and document token invalidation.
4. Independently review workload-identity functions, transaction preconditions, concurrency behaviour, and audit immutability.
5. Retain CI results and independent review sign-off against the exact release commit.

## Automated validation

The following exact-head workflows passed on `6b53a938e61b6ac15826a836671749809585e1e1`:
- CI #911: https://github.com/vishaltradewinds/Campus-/actions/runs/50627643101
- NexusTalent Production Gate #958: https://github.com/vishaltradewinds/Campus-/actions/runs/50627643031

The Production Gate included typecheck, regression tests, dependency audit, Firestore/Auth emulator authorization tests, build, and production-container smoke tests. Passing these checks is not production IAM evidence, a penetration test, or independent reviewer sign-off.

## Release decision

NT-F01 and NT-F02 remain open/not verified for production. This document records source findings only. It does not authorize production changes, manual database edits, merging, or deployment.


## Supplemental authorization and candidate-privacy remediation — 21 Dec 2026

An AI-assisted adversarial review of PR #42 identified direct Firestore access paths that were not covered by the earlier trusted-backend verification checks. Source remediation has now been implemented on the existing `security/payment-integrity` branch; the newly added regression tests are **not yet executed** and remain pending exact-head validation.

### Implemented in source

- Firestore student verification writes now require the caller's current institution profile to exist and have `empanelmentStatus == 'empanelled'`.
- Institution reads of students, offers, campaigns, calls, and opportunities now require the same current empanelment state. Missing, pending, and rejected profiles fail closed.
- Employer reads of candidate profiles and offers now require the employer profile to exist and have `verificationStatus == 'verified'`, plus current campaign-specific approved consent bound to that employer.
- Employer reads of opportunities require a current approved campaign consent record, a matching employer ID, an explicit opportunity `consentedAt` marker, and a non-declined recruitment stage.
- `SUBMIT_CONSENT` now atomically updates the student's campaign consent record, the opportunity state, and the campaign funnel. Employer and institution recruitment transitions that disclose or progress a candidate require current campaign consent.
- Candidate-identifying opportunity records are no longer copied into the employer-readable campaign `candidateOpportunities` array. Campaign reads by employers and institutions fail closed while that legacy field exists.

### Legacy-data handling

Existing campaign documents that contain `candidateOpportunities` are intentionally unreadable to employers and institutions until the redundant candidate-identifying field is removed through an approved, audited data-maintenance process. New activation operations remove the field when updating a campaign. **No live Firestore data migration or production database operation has been performed or authorized in this work.** Before release, the data owner must inventory affected campaign documents and approve a non-production rehearsal and controlled cleanup plan. Do not manually edit production documents or bypass the trusted workflow.

### Validation state

- Source changes and regression-test additions are committed to the existing PR branch.
- New Firestore Rules emulator and trusted-backend tests have not yet been run; they will be executed only after the engineering batch is complete.
- Previous green CI and Production Gate runs predate these changes and do not qualify this source state.
- Production IAM, deployed Firebase assurance, Razorpay provider-side permissions, operational controls, and independent human security review remain separate open gates.

**Disposition: source remediation implemented; exact-head tests and CI pending; PR remains draft/open/unmerged; Production HOLD.**


## Current checkpoint — 21 Dec 2026

- Current PR source head: `241b1746ed6bfe944322a002b15d94e9cfeedd50`.
- The earlier successful gate statement above is historical and must not be read as validation of the current head.
- At predecessor head `0c341b3d53d5580055d4fe3c9e98af1a67c05a9b`, CI #959 passed, while Production Gate #1006 failed in two Firestore emulator list-query tests (22/24 passed). The failures arose because employer list queries constrained only by employerId did not also constrain studentId, which the consent rule needs to evaluate. The source rules were not relaxed.
- Test-only correction at current head `241b1746ed6bfe944322a002b15d94e9cfeedd50` adds the studentId equality constraint to the affected candidate-profile and opportunity list queries. Exact-head CI and Production Gate #1007 are queued/running; no result is claimed here.
- PR remains draft/open/unmerged; production remains HOLD. Independent human review and production assurance remain outstanding.


## Engineering-first checkpoint — 21 Dec 2026

Current PR source head: `637f6e8fffeccf55cc22ab10849b7f53ef57a31d`.

Additional source engineering completed after the prior validation checkpoint:

- Server-owned writes now use workload identity after verified HTTP caller identity and independent server-side authorization; caller tokens are not used for domain/audit ledger writes.
- Recruitment campaign creation now validates bounded domain fields and reconstructs canonical employer-owned campaign and requirement records rather than persisting arbitrary client objects.
- Employer calls are rebuilt from the authoritative campaign and empanelled institution records; institutions must accept a call before activating students. Call quantities, notes, batch sizes, and identifiers are bounded/validated.
- Employer demand publication now awaits the authoritative backend commit before reporting success in the UI.
- Institution response, student activation, and availability publication now await backend completion before showing success; failures remain visible rather than being reported as completed.
- Institution call statuses now align with the domain (`accepted`, `partial`, `counter`, `declined`); employer counter resolution is an explicit audited transition, and only accepted/partial calls can activate students.
- Assessment submissions are stored as server-owned response records, retrievable only through an authenticated employer endpoint after current-consent and tenant checks. Browser Firestore access is explicitly denied. Automated heuristic scoring was removed; the employer enters a human score, pass/fail decision, and review notes. Shortlisting is blocked until a passing human review exists.
- Recruitment transition idempotency now stores and checks an actor/action/payload fingerprint. Reusing a request ID for a changed payload or unverifiable historical event fails closed.
- Career Passport evidence submission replay checks the original student, claim, source, URI, and expiry attributes; conflicting evidence-ID or request-ID reuse fails closed.
- Candidate projection replay binds to the current consent scope. Firestore candidate-profile reads additionally require the projection's `consentUpdatedAt` to equal the student's current campaign-consent version. Revocation, scope changes, and subsequent re-consent therefore invalidate stale materialized profile fields until a fresh projection is provisioned.
- Razorpay webhook invoice transitions no longer allow a late failure event to downgrade a paid invoice or a late capture event to erase a recorded refund.
- Accepted-offer LPA conversion and success-fee paise calculations reject values outside JavaScript safe-integer precision.

**Validation sequencing:** automated and manual test execution is intentionally deferred until the platform engineering scope is complete, per Founder direction. GitHub may automatically enqueue PR workflows on pushed commits; no such workflow result is being used as acceptance evidence in this engineering phase. Earlier CI/gate results belong only to their recorded historical commits.

**Not yet closed:** pending-employer read policy for `/requirements` and `/calls`; full privileged-route and workload-identity inventory; realistic assessment evaluation design (current deterministic score is heuristic, not a validated assessment model); external Firebase/IAM/Razorpay evidence; independent human security review; production operational procedures.

PR remains draft/open/unmerged. Production remains HOLD. No production data, IAM, payment configuration, or deployment was changed.


## Assessment and workflow engineering details — 21 Dec 2026

- Student assessment submissions require candidate-authored response text (bounded to 80–20,000 characters) and a valid assessment-template identifier. The raw response is stored in the server-owned `assessmentSubmissions` collection; the opportunity stores only the response hash and submission metadata.
- The authenticated assessment retrieval endpoint re-checks employer verification, opportunity/campaign ownership, student consent, and response hash before returning the submission. Firestore Rules explicitly deny direct client access to assessment submissions.
- Employer review records a human-entered integer score, pass/fail decision, review notes, reviewer UID, and timestamp in the same transaction as the submission status. A passing review is required before shortlisting.
- The student assessment UI no longer pre-fills a sample answer, claims proctoring, claims automatic accuracy verification, or reports success before the backend accepts the submission. The displayed duration is advisory, not an enforced timer.
- Interview scorecards no longer start with fabricated ratings/recommendations or default positive notes; the reviewer must enter all four ratings, choose a recommendation, and provide evidence-based notes before saving.
- Verified-skill records no longer derive a synthetic percentile from the submitted score; percentile is omitted unless backed by a real comparison dataset.

Current PR source head: `cd69ceb21329559ffd1dba8594d57e726a09c732`. Validation remains deferred until platform engineering is complete, per Founder direction. Prior CI and Production Gate results remain historical only. PR remains draft/open/unmerged; Production HOLD.


## Latest source checkpoint — `cd69ceb21329559ffd1dba8594d57e726a09c732`

Assessment workflow now includes a dedicated server-owned response record, authenticated consent-gated retrieval, explicit employer human review, and a passing-review gate before shortlisting. Candidate response content is not exposed through direct Firestore client access. Current engineering phase continues; validation is intentionally deferred until source work is complete. PR remains draft/open/unmerged; Production HOLD.

## Engineering continuation — verified-employer read boundary and workload-identity inventory

**Source checkpoint inspected:** `c1156ac6e6fbfc98cc6ae0a9491984de0f6c8f90` (PR #42 branch).  
**Validation:** deliberately deferred; no tests, build, emulator, or workflow result is claimed for this engineering increment.

### Additional Firestore Rules boundary

The employer read branches for `requirements` and `calls` now require `isVerifiedEmployer()` and matching employer ownership. The previous role-plus-ownership-only rule allowed pending or rejected employers to read their own recruitment documents directly. The new regression case covers direct document reads and employer-scoped list queries for pending, rejected, missing, and verified employer profiles. Verified owners retain access; pending, rejected, or missing profiles fail closed. Institution call access continues to require current empanelment. This decision is now consistent with the other employer recruitment-data read branches.

### Source-level privileged route inventory

Inspected `server.ts` and `server/trustedBackend.ts` at the source checkpoint above.

| HTTP surface | Caller gate / purpose |
| --- | --- |
| `POST /api/commercial/razorpay/order` | Firebase ID token; campaign owner and verified-employer check; reservation and order completion |
| `POST /api/commercial/razorpay/reconciliation/propose` | Firebase ID token; super-admin check; provider order lookup; proposal |
| `POST /api/commercial/razorpay/reconciliation/approve` | Firebase ID token; distinct super-admin approval; fresh provider lookup |
| `POST /api/commercial/razorpay/webhook` | Razorpay HMAC signature; normalized, idempotent event recording |
| `POST /api/candidate-projections` | Firebase ID token; server-side role, ownership, consent, request fingerprint |
| `POST /api/career-evidence` | Firebase ID token; student self-ownership and evidence provenance |
| `GET /api/recruitment/assessment-submissions/:opportunityId` | Firebase ID token; verified employer, opportunity ownership, current campaign consent |
| `POST /api/recruitment/transitions` | Firebase ID token; action-specific actor, role, tenant, consent, and replay checks |
| `POST /api/admin/identity/role-change/propose` | Firebase ID token; stored super-admin role; proposal only |
| `POST /api/admin/identity/role-change/approve` | Firebase ID token; different stored super-admin; Auth claim synchronization and revocation |
| `POST /api/profile/mutations` | Firebase ID token; action-specific privileged profile/evidence authorization |
| `POST /api/gemini/parse-demand` | Firebase ID token; verified employer authorization and rate limits |
| `POST /api/gemini/match-insights` | Firebase ID token; verified employer, campaign ownership, current candidate consent |

`GET /api/health` is public and returns service health metadata only. The webhook route is intentionally not Firebase-user authenticated; it verifies the provider HMAC against the captured raw request body before calling the trusted event recorder.

### Workload-identity token paths

- Trusted Firestore REST requests use the request-scoped Firebase ID token only for the explicitly caller-context authorization reads in demand parsing and campaign quote authorization. Trusted mutation/reconciliation/profile/evidence/projection/recruitment/assessment functions clear that context and obtain a server token.
- The server token source is `GOOGLE_OAUTH_ACCESS_TOKEN` when configured, otherwise the Google Compute metadata service-account token endpoint.
- Firebase Auth custom-claim lookup/update and refresh-token invalidation use a separate helper with the same environment-token override or metadata service-account source.
- Workload-identity-backed functions include trusted profile mutation, ordinary-role proposal/approval, Career Passport evidence submission/review, candidate projection, recruitment transitions, assessment submission retrieval, commercial order reservation/completion, webhook ledger recording, and two-person commercial reconciliation.
- The source-level role/tenant/consent checks and route inventory do not establish the deployed service account, effective permissions, inherited roles, impersonation grants, key inventory, or least privilege. The environment-token override's deployment presence and control are also not verified. NT-F01 therefore remains **NOT VERIFIED**.
- The exported `authorizeCommercialReconciliationAdmin` is a separate server-side stored-role check used before provider lookup; the provider credential's actual account permissions remain unverified and must not be described as read-only based solely on GET usage.

### Assessment governance status

Added `docs/ASSESSMENT_GOVERNANCE.md` and expanded the AI hiring and privacy policies. These documents define rubric versioning, anchored criteria, reviewer calibration, candidate accommodation and appeal, and retention/deletion expectations. They explicitly distinguish the existing numeric pass/fail review and four-dimension interview scorecard from the controls not yet implemented. No standardized assessment validity or psychometric assurance is claimed.

**Disposition:** source access gap closed in rules and regression coverage added; assessment policy baseline documented with implementation gaps explicit; external IAM, provider, retention-owner, independent-review and operational evidence remain open. PR #42 remains draft/open/unmerged and Production HOLD.

## Additional source hardening — 22 Dec 2026

**Exact code checkpoint:** `0117b0ff019de00377ee329d0992c96fbb6a78f1` (existing PR branch).

- Employer-owned Firestore `requirements` and `calls` reads now require a current verified employer profile in addition to ownership. Regression coverage was added for pending, rejected, missing, and verified employer states, covering direct reads and employer-scoped queries.
- The interview scorecard's former culture-alignment/work-ethic criterion is replaced with role-specific judgment and evidence use. The vague culture-fit proxy has been removed from the scorecard state and UI.
- The `borderline` scorecard recommendation was removed because the existing handler maps every non-`no_hire` recommendation to an offer transition. The remaining explicit outcomes are strong hire, hire, and no hire; no ambiguous borderline choice can silently trigger an offer.
- Scorecard feedback labels now match the role-specific criterion. This remains a human-entered scorecard, not a standardized or psychometrically validated assessment.

The policy and implementation-status documents were updated afterward. No tests, builds, emulator runs, or GitHub Actions results were used as acceptance evidence. Validation remains deferred until the engineering batch is complete. PR remains draft/open/unmerged; Production HOLD.


## Authoritative current-head checkpoint — 25 Dec 2026

This section supersedes earlier current-head, pending-validation, and release-status statements in this document. Historical snapshots above are retained for audit history only.

- Exact PR #42 source head: `eed534e4eab77d8305e4755ecfbb3feee7d96a0e`.
- Exact-head CI #1116 passed: https://github.com/vishaltradewinds/Campus-/actions/runs/51762600501.
- Exact-head NexusTalent Production Gate #1265 passed: https://github.com/vishaltradewinds/Campus-/actions/runs/51762600556. The configured gate completed typecheck, matching/trusted-backend/commercial regression suites, high/critical dependency audit, Firestore/Auth emulator authorization tests, application build/smoke start, and production-container build/smoke test.
- PR #42 remains open, draft, and unmerged. Production remains HOLD. These automated results do not establish production IAM, live Firebase lifecycle assurance, provider credential permissions, backend transaction concurrency, or independent human security review.
- Current Firestore Rules at this head require `isVerifiedEmployer()` and matching ownership for employer reads of `requirements` and `calls` (see `firestore.rules`, lines 111–120). Emulator regression coverage explicitly denies direct reads and employer-scoped queries for pending, rejected, and missing employer profiles, and permits verified owners (see `tests/firestore.rules.test.ts`, lines 431–463). Therefore the earlier pending-employer read-policy question is **resolved in source and emulator coverage**; do not list it as an outstanding policy decision. Self-service institution/employer role enrollment and complete role-write-path assurance remain open decisions.
- NT-F01 deployed workload identity/effective IAM remains NOT VERIFIED. NT-F02 source controls have passed the configured automated gate but remain partially verified pending full route/role-write-path review and dedicated non-production lifecycle qualification.
- Remaining external gates: qualified independent human security review of this exact head; production-owner IAM/workload-identity evidence; non-production Firebase lifecycle test including partial failure/recovery; real Firestore concurrency qualification for refund/reconciliation; Razorpay account-owner confirmation of reconciliation credential permissions/compromise impact; GitHub source-branch protection and secret-scanning/push-protection/Dependabot verification; and explicit release authorization.

No production identity, Firestore data, IAM, payment-provider credential, live Razorpay endpoint, or deployment was accessed or changed by this checkpoint.


## Razorpay webhook payment-state regression remediation — 25 Dec 2026

**Exact remediation head:** `c0c13fbf76a20c8fc994de49191bfdaff5f9c110` (PR #42 existing branch).

A fresh adversarial source review identified that a delayed `payment.authorized` event could overwrite a paid invoice because the previous handler copied non-capture/non-failure provider status values into the invoice. Razorpay's official documentation confirms that webhook payloads are event-time snapshots and that a payment may already be captured when its `payment.authorized` webhook is delivered (https://razorpay.com/docs/payments/payments/dashboard).

Remediation on the existing PR branch:
- Replaced arbitrary provider-status assignment with an explicit event-type allowlist.
- `payment.captured` and `order.paid` can advance an eligible invoice to `paid`, but cannot erase partial/full refund state.
- `payment.authorized` and `payment.failed` can update only non-terminal invoice states (`issued`, `authorized`, `payment_failed`).
- Unknown/non-payment event types are retained in the billing event ledger but cannot mutate invoice or campaign-charge state.
- Added regression tests for delayed authorization after capture, delayed failure after capture, capture after full refund, and unknown payment events.

**Validation status at documentation update:** exact-head CI and Production Gate workflows were queued; no passing result is claimed here. Update this checkpoint only after both push and pull-request workflow runs complete successfully on the exact same head. Real Firestore backend concurrency and production/provider/IAM evidence remain outstanding. PR remains open/draft/unmerged; Production HOLD.
