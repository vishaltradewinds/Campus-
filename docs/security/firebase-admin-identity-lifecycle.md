# Firebase administrator identity lifecycle — implementation and assurance status

**Status:** source implementation present; historical exact-head gates passed at `6b53a938e61b6ac15826a836671749809585e1e1`; current-head validation pending
**Reviewed branch:** `security/payment-integrity`  
**Historical verified head:** `6b53a938e61b6ac15826a836671749809585e1e1`
**Production posture:** HOLD — no live Firebase Auth, Firestore, IAM, or deployment operation is authorized by this change

## 1. Implemented in source

- `proposeUserRoleChange` accepts only `student`, `institution`, and `employer` target roles. The proposer must have the authoritative Firestore `super_admin` role.
- Proposals use a deterministic request ID and audit record. Reusing a request ID with a different target or role is rejected.
- Approval requires a different authoritative `super_admin` UID and checks that the target's role has not changed since proposal.
- Approval records `claims_pending`, looks up the Firebase Auth user by UID, preserves unrelated custom claims, removes legacy `admin` / `superAdmin` claims, writes the controlled `role` claim, enforces the 1,000-byte claims limit, and sets `validSince` to invalidate refresh tokens.
- Completion is recorded only after Auth synchronization succeeds and Firestore consistency is re-read.
- Auth synchronization failure leaves the request pending for retry; the operation does not report completion.
- The legacy `PROVISION_USER_ROLE` action is disabled for **all** role changes before any Firestore write. Ordinary role changes must use the two-administrator proposal/approval lifecycle, which synchronizes Firebase Auth claims and revokes refresh tokens. Super-admin promotion and demotion remain deliberately unsupported.

These are source-level findings, not proof of deployed IAM permissions or safe operation against live identities.

## 2. Runtime ID-token verification and revocation

The Express `verifyFirebaseIdToken` middleware calls Firebase Identity Toolkit `accounts:lookup` on every authenticated request. It does not cache identity results. Firebase validates the supplied ID token and returns `validSince` and `disabled`; the middleware rejects disabled accounts, missing or malformed metadata, and tokens whose `auth_time` is earlier than `validSince`.

This is a REST-based revocation-boundary check, not Firebase Admin SDK `verifyIdToken(idToken, true)`. The helper tests cover pre-boundary and at/after-boundary tokens, disabled accounts, and malformed metadata. A historical Production Gate passed its Firestore/Auth emulator authorization workflow on the recorded prior head; this is not current-head validation. That workflow result is not evidence of a deployed workload identity or a complete end-to-end test of this Express middleware against a real non-production Firebase project.

The middleware fails closed when Firebase cannot be reached. A Firebase lookup HTTP error is returned as an authentication failure; an unexpected thrown/network error returns service unavailable. No fallback bypass is present.

## 3. Firestore role authority — important clarification

The current Firestore rules define `getUserRole()` to use `users/{uid}.role` whenever that user document exists; the token's `role` claim is only a fallback when the user document does not exist. `isSuperAdmin()` therefore checks the stored user document role, not a required custom-claim value.

The rules emulator tests explicitly cover a stored-role-only administrator and a stale super-admin token after the stored role has been demoted. The source review must not describe the custom claim as an independent second enforcement layer for `isSuperAdmin()`. The stored Firestore role is authoritative for this rule. This makes the integrity and controlled mutation of `users/{uid}.role` especially important; the legacy super-admin mutation path is blocked, but independent review should assess every other path that can alter this field.

## 4. Remaining automated and operational assurance

Historical CI and Production Gate results passed on the recorded prior head. They do not validate the current PR head. Remaining work includes completing source engineering before the deferred validation phase, then closing assurance gaps:

- Add end-to-end Express middleware tests for valid, revoked, disabled, malformed, and unavailable Firebase Auth responses.
- Test final Firestore consistency failure and retry/reconciliation behaviour for the role lifecycle.
- Validate the complete lifecycle against a dedicated non-production Firebase Auth + Firestore project, using approved workload identity.
- Verify deployed service account identity, effective IAM bindings, impersonation grants, and key inventory. Confirm least privilege and no long-lived service-account keys.
- Independently review every privileged route and workload-identity function, including all ways `users/{uid}.role` can change.
- Confirm alerting and operator procedures for partial Auth/Firestore updates, pending lifecycle requests, and administrator access recovery.

Do not request or commit credentials. Do not test against production identities.

## 5. Current decision

**SOURCE IMPLEMENTATION IN PROGRESS / HISTORICAL AUTOMATED GATES ONLY / NOT PRODUCTION VERIFIED.** NT-F02 remains partially verified; NT-F01 production IAM remains unverified. No production Firebase Auth users, claims, refresh tokens, Firestore documents, IAM bindings, or deployment settings were accessed or changed.

## 6. Change log

- **20 Dec 2026:** Recorded exact-head CI #911 and Production Gate #958 as passed. Corrected the description of Firestore role authority and retained production HOLD.


## 7. Supplemental authorization and privacy remediation — 21 Dec 2026

The payment-integrity PR now adds Firestore Rules checks for current institution empanelment and employer verification, campaign-scoped candidate consent for candidate profile, offer, and opportunity reads, and consent-gated employer recruitment transitions. The `SUBMIT_CONSENT` backend operation writes the student consent record and opportunity state atomically. Candidate-identifying opportunity data is no longer copied into campaign documents; legacy campaign documents containing the prior `candidateOpportunities` field are denied to employer/institution readers until approved cleanup removes that field.

New emulator and trusted-backend regression tests were added but have **not yet been run**; previous green workflow results predate these changes. No live Firebase data migration, production IAM change, or deployment was performed. See `nt-f01-f02-source-review.md` for the source remediation record and remaining assurance gates.


## Current checkpoint — 21 Dec 2026

- Current PR source head: `241b1746ed6bfe944322a002b15d94e9cfeedd50`.
- The earlier successful gate statement above is historical and must not be read as validation of the current head.
- At predecessor head `0c341b3d53d5580055d4fe3c9e98af1a67c05a9b`, CI #959 passed, while Production Gate #1006 failed in two Firestore emulator list-query tests (22/24 passed). The failures arose because employer list queries constrained only by employerId did not also constrain studentId, which the consent rule needs to evaluate. The source rules were not relaxed.
- Test-only correction at current head `241b1746ed6bfe944322a002b15d94e9cfeedd50` adds the studentId equality constraint to the affected candidate-profile and opportunity list queries. Exact-head CI and Production Gate #1007 are queued/running; no result is claimed here.
- PR remains draft/open/unmerged; production remains HOLD. Independent human review and production assurance remain outstanding.


## Engineering-first checkpoint — 21 Dec 2026

Current PR source head: `8c514467743aad304952fe083eaaba95641ad1f2` (security/payment-integrity). Platform source work is being completed before test execution, per Founder direction. Recent implementation includes server-workload-identity writes after route authentication and server-side authorization; request-payload-bound replay protection; consent-version binding for candidate projections; monotonic protection against stale Razorpay payment events; safe-integer validation for accepted-offer compensation; canonical campaign and institution-call workflows; and a consent-gated, human-reviewed assessment submission flow. Automated validation results from earlier commits remain historical only; current acceptance testing is deferred until the engineering phase is complete. Production HOLD remains in force; no production identity, Firestore, IAM, payment-provider, or deployment changes have been made.

## Engineering continuation — 22 Dec 2026

The current PR branch continues to use the stored Firestore `users/{uid}.role` as the authoritative application role when the user record exists. The server route inventory and workload-identity token paths are recorded in `nt-f01-f02-source-review.md`. The employer read branches for requirements and calls now require a current verified employer profile as well as document ownership; direct document and query regression coverage has been added for pending, rejected, missing, and verified states.

The source checkpoint for this inventory is `c1156ac6e6fbfc98cc6ae0a9491984de0f6c8f90`. This is source inspection only. It does not prove the deployed runtime identity, effective IAM permissions, inherited bindings, impersonation grants, key inventory, Firebase project configuration, or live Auth lifecycle behaviour. The environment-token override `GOOGLE_OAUTH_ACCESS_TOKEN` also requires deployment-owner verification and lifecycle controls.

**Current disposition:** NT-F02 source implementation remains partially verified; NT-F01 production IAM remains NOT VERIFIED. Exact-head automated validation is deferred until the engineering batch is complete. No production identities, claims, refresh tokens, Firestore data, IAM bindings, credentials, or deployments were accessed or changed.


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
