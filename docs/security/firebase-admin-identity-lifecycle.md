# Firebase administrator identity lifecycle — implementation and assurance status

**Status:** source implementation and unit/failure-path tests added; exact-head CI and end-to-end assurance pending  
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

The current Express `verifyFirebaseIdToken` middleware now calls Firebase Identity Toolkit `accounts:lookup` for every authenticated request; it does not cache identity results. Firebase validates the supplied ID token and returns the account's `validSince` and `disabled` fields. The middleware decodes the token's `auth_time` only after the Firebase lookup succeeds, then rejects disabled accounts, missing/malformed revocation metadata, and tokens whose `auth_time` is earlier than `validSince`. This avoids a cache hit bypassing a newly applied revocation boundary.

This is a REST-based revocation-boundary check rather than Firebase Admin SDK `verifyIdToken(idToken, true)`. The comparison follows the documented Identity Toolkit contract that `validSince` is the boundary before which ID tokens are revoked. Unit tests cover pre-boundary, at/after-boundary, disabled-account, and malformed-metadata cases. Full Firebase Auth emulator integration and deployed non-production workload-identity validation remain outstanding.

The middleware fails closed if Firebase cannot be reached or the revocation metadata is absent/invalid. Do not add service-account JSON keys or bypass revocation checks when the Auth service is unavailable.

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

Existing tests cover proposal authorization/audit creation, request-ID payload mismatch, distinct proposer/approver, claim preservation, `validSince` update, completed-state persistence, fail-closed legacy super-admin role mutation, Auth lookup failure, malformed/oversized claims, Auth update failure, and retry after transient failure. Token helper tests cover revocation boundaries and disabled/malformed account metadata.

The remaining test work includes:

- Auth account lookup failure leaves the lifecycle pending.
- Malformed existing custom-claims JSON fails closed and performs no Auth update.
- Claims exceeding 1,000 bytes fail closed and perform no Auth update.
- Auth update failure leaves the request in `claims_pending` and does not write `completed`.
- A retry after transient Auth failure can complete the same request without a second approval or duplicate audit event.
- Final Firestore consistency failure is visible and safely retryable.
- End-to-end middleware tests verify revoked/disabled tokens are rejected and no identity cache can bypass a newly applied revocation boundary.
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

**IMPLEMENTED IN SOURCE / NOT PRODUCTION VERIFIED.** The dual-control ordinary-role lifecycle, Firebase custom-claim synchronization, refresh-token invalidation, and per-request `validSince` / disabled-account checks are present in source. Automated unit and failure-path tests have been added; exact-head CI and Production Gate are still pending. Deployed IAM, full Auth/Firestore emulator lifecycle integration, non-production workload-identity validation, and independent security review remain unverified.

NT-F02 remains partially verified; NT-F01 production IAM remains not verified. No production Firebase Auth users, claims, refresh tokens, Firestore documents, IAM bindings, or deployment settings were accessed or changed.

## 7. Change log

- **20 Dec 2026:** Reconciled this document with source, added failure-path tests, and implemented per-request Identity Toolkit revocation-boundary checks using `validSince` and `disabled`. No production changes.
