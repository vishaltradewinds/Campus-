# Firebase administrator identity lifecycle — implementation and assurance status

**Status:** partial implementation present; runtime revocation enforcement and end-to-end assurance remain open  
**Scope:** NexusTalent administrator role provisioning, custom-claim synchronization, refresh-token invalidation, and token freshness  
**Applies to:** `security/payment-integrity`  
**Production posture:** HOLD — no live Firebase Auth or Firestore operation is authorized by this change

## 1. Verified implementation in this branch

The following behaviour is present in the inspected source on the current branch:

- `proposeUserRoleChange` accepts only `student`, `institution`, and `employer` target roles; the actor must have the authoritative Firestore `super_admin` role.
- Proposals are stored in `adminIdentityLifecycleRequests` with a deterministic ID and an immutable audit event. Reusing a request ID with a changed target or role is rejected.
- `approveUserRoleChange` requires a different authoritative `super_admin` UID from the proposer and checks that the target's role has not changed since proposal.
- Approval first records the target role and a `claims_pending` lifecycle state. It then resolves the Firebase Auth user by UID, parses existing custom claims, preserves unrelated claims, removes legacy `admin` / `superAdmin` claims, writes the controlled `role` claim, enforces the 1,000-byte custom-claims limit, and sets `validSince` to invalidate refresh tokens.
- Completion is recorded only after the Auth update succeeds and the Firestore lifecycle state is re-read and checked.
- If Auth synchronization fails, the operation throws and the lifecycle remains pending rather than being reported as completed. A retry by the same approver can resume a `claims_pending` request.
- The legacy `PROVISION_USER_ROLE` path rejects super-admin promotion and demotion before a Firestore commit.

These are source-level findings. They do not establish that the deployed workload identity has the required IAM permissions, that any deployed environment is configured correctly, or that a live identity change has been safely exercised.

## 2. Important runtime assurance gap — revoked ID tokens

The current Express `verifyFirebaseIdToken` middleware uses Firebase Identity Toolkit `accounts:lookup` and caches a verified UID/email identity for up to five minutes (bounded by the token expiry). It does not call Firebase Admin SDK `verifyIdToken(idToken, true)` with `checkRevoked=true`.

The identity lifecycle's `validSince` update is intended to revoke refresh tokens, but Firebase documents that already-issued ID tokens can remain usable until their natural expiry unless the backend explicitly checks revocation. Therefore this branch must **not** claim immediate revocation enforcement for already-issued ID tokens. The five-minute identity cache is not a substitute for an authoritative revocation check.

Before production, implement and test a server-side revocation check for privileged routes (prefer Firebase Admin SDK `verifyIdToken(token, true)` with Application Default Credentials / workload identity), including cache-hit behaviour. Do not add service-account JSON keys or bypass revocation checks when the Auth service is unavailable. Any fail-open behaviour is unacceptable for privileged actions.

## 3. Lifecycle policy and failure handling

### Promotion / ordinary role change

1. Derive the acting UID from a verified Firebase ID token; never accept it from request JSON.
2. Require an authoritative `super_admin` actor, a request ID, target UID, and a role from the allowlist.
3. Require a distinct authoritative `super_admin` approver.
4. Re-read the target and ensure its role still matches the role captured at proposal time.
5. Resolve the target Firebase Auth user by UID, preserve unrelated custom claims, and update only the controlled role claim.
6. Record `claims_pending` before external Auth synchronization; mark completed only after successful synchronization and a fresh consistency check.
7. If Auth synchronization or final persistence fails, do not report success. Keep the request visibly pending for audited retry/reconciliation.

### Super-admin role changes

Super-admin promotion and demotion remain disabled in this lifecycle. Do not broaden the role allowlist without a separately approved break-glass and dual-control design.

### Demotion / session invalidation

The current Auth update sets `validSince` as part of the Identity Toolkit account update. This revokes refresh tokens. It does **not**, by itself, prove that every already-issued ID token is rejected by this application's middleware. Runtime revocation checking described in section 2 is still required.

## 4. Required automated tests

Existing tests cover proposal authorization/audit creation, request-ID payload mismatch, distinct proposer/approver, claim preservation, `validSince` update, completed-state persistence, and fail-closed legacy super-admin role mutation.

The remaining test work includes:

- Auth account lookup failure leaves the lifecycle pending.
- Malformed existing custom-claims JSON fails closed and performs no Auth update.
- Claims exceeding 1,000 bytes fail closed and perform no Auth update.
- Auth update failure leaves the request in `claims_pending` and does not write `completed`.
- A retry after transient Auth failure can complete the same request without a second approval or duplicate audit event.
- Final Firestore consistency failure is visible and safely retryable.
- Runtime middleware rejects revoked/disabled tokens, including cache-hit scenarios, after an approved revocation.
- Firebase Auth emulator and Firestore emulator integration tests cover the whole lifecycle.
- Workload-identity-backed non-production validation confirms only the required Auth and Firestore permissions.

## 5. Deployment prerequisites — not performed

Before production enablement, verify:

- Firebase Admin SDK support and project ID for each environment.
- Deployed workload identity is the intended service account and has only required Firebase Auth user/claim and Firestore permissions.
- No service-account key is required or stored in the repository.
- Runtime revoked-token checks are enabled on privileged routes and fail closed on verification-service errors.
- A documented break-glass procedure and independent approval policy exist.
- Alerting exists for partial claim/document updates and stale administrator sessions.
- An independent reviewer approves the exact implementation and test evidence.

Do not request or commit credentials. Do not test against production identities. Use emulator-backed tests and a non-production project only.

## 6. Current decision

**PARTIALLY IMPLEMENTED / NOT PRODUCTION VERIFIED.** The dual-control ordinary-role lifecycle and Firebase custom-claim synchronization are present in source. Refresh-token invalidation is requested through the Auth account update. However, runtime verification of revoked ID tokens is not implemented in the inspected Express middleware, and deployed IAM, emulator integration, and production configuration remain unverified.

NT-F02 remains partially verified; NT-F01 production IAM remains not verified. No production Firebase Auth users, claims, refresh tokens, Firestore documents, IAM bindings, or deployment settings were accessed or changed.

## 7. Change log

- **20 Dec 2026:** Reconciled this document with the current branch source. Replaced the stale “not implemented” description with verified implementation details and explicitly recorded the remaining revoked-ID-token enforcement gap. No production changes.
