# Firebase administrator identity lifecycle — implementation gate

**Status:** design and source gap documented; production integration intentionally not enabled  
**Scope:** NexusTalent administrator role provisioning, custom-claim synchronization, revocation, and token freshness  
**Applies to:** `security/payment-integrity`  
**Production posture:** HOLD — no live Firebase Auth or Firestore operation is authorized by this change

## 1. Verified source gap

The current trusted profile mutation path handles `PROVISION_USER_ROLE` by updating `users/{uid}.role`. The Firestore rules' `isSuperAdmin()` predicate separately requires the Firebase ID token claim `role == 'super_admin'`. The inspected repository does not contain an authoritative `setCustomUserClaims` implementation or a complete Firebase Auth user disable/revoke lifecycle.

Consequently, changing the stored role alone does not synchronize the token claim. This can cause an administrator promotion to be ineffective for claim-gated Firestore operations, and a demotion may leave already-issued tokens carrying a privileged claim until their expiry or revocation is enforced. This is an assurance and lifecycle gap; it is not evidence that an unauthenticated user can self-promote.

## 2. Required authoritative lifecycle

All administrator changes must go through one server-side identity lifecycle service. No browser/client may write privileged role fields or custom claims.

### Promotion

1. Authenticate the acting administrator and verify the actor's current authoritative admin status.
2. Require a distinct request ID, target UID, requested role, reason/ticket reference, and immutable audit event.
3. Require independent approval for granting `super_admin`; proposer and approver must be different UIDs.
4. Resolve the target Firebase Auth user by UID; do not accept email as the identity key.
5. Apply only the controlled `role` custom claim while preserving unrelated claims and enforcing Firebase's custom-claims size limit.
6. Update the authoritative `users/{uid}.role` record and record before/after role, actor, approver, timestamp, request ID, and result.
7. If either system update fails, mark the operation incomplete and fail closed. Do not report success; reconcile the two stores through an audited retry workflow.
8. Require the target to refresh its ID token before role-dependent actions; verify the resulting claim server-side.

### Demotion and revocation

1. Authenticate and authorize the actor; require distinct approval for super-admin revocation unless a documented emergency break-glass procedure is invoked.
2. Remove or downgrade the target's `role` custom claim first, using the Firebase Admin SDK and the authoritative target UID.
3. Revoke refresh tokens for immediate session invalidation where required.
4. Update the authoritative user role and record the revocation audit event.
5. Verify a newly issued token no longer carries the privileged claim and that privileged Firestore rules reject it.
6. If any step fails, keep the target blocked from privileged application operations and raise a reconciliation alert. Do not silently restore the old claim.

### Runtime enforcement

- Privileged server routes must derive actor UID from a verified Firebase ID token, never from request JSON.
- Privileged authorization must use one authoritative role source and explicitly check current status; stored role and token claims must not drift silently.
- Sensitive operations using workload identity must independently enforce actor authorization because workload identity bypasses Firestore Security Rules.
- Token caches must never outlive token `exp`; cache entries must be invalidated on revocation or kept short enough for the documented revocation SLA.
- Log only safe event identifiers and outcome codes; never log ID tokens, refresh tokens, service-account credentials, or full user records.

## 3. Required implementation and acceptance tests

The future integration must use Firebase Admin SDK initialized with Application Default Credentials / the platform workload identity. Do not add a service-account JSON key or long-lived private key.

Required automated tests:

- Promotion grants only the intended role claim and preserves unrelated custom claims.
- Ordinary users cannot promote themselves or others.
- Employer, institution, and student actors cannot provision or revoke administrators.
- Stored `super_admin` without a valid `super_admin` token claim cannot perform claim-gated privileged writes.
- A valid admin can provision only within the approved role policy.
- Super-admin promotion requires two distinct authorized identities.
- Demotion removes the claim and revokes refresh tokens.
- Revoked/disabled users are denied after revocation, including cache-hit scenarios within the stated SLA.
- Firestore role and custom claims remain synchronized after success; partial failure creates a visible, non-success reconciliation state.
- Replay of the same request is idempotent; reuse with changed payload is rejected.
- Audit records are immutable and attributable to actor, approver, target, request, and outcome.
- End-to-end tests exercise Firebase Auth emulator and Firestore emulator together, plus workload-identity paths.

## 4. Deployment prerequisites (not performed)

Before integration can be enabled, verify:

- Firebase Admin SDK support and project ID for each environment.
- The deployed workload identity is the intended service account and has only required Firebase Auth user/claim and Firestore permissions.
- No service-account key is required or stored in the repository.
- A documented break-glass procedure and independent approval policy exist.
- Alerting exists for partial claim/document updates and stale administrator sessions.
- An independent reviewer approves the exact implementation and test evidence.

Do not request or commit credentials. Do not test against production identities. Use emulator-backed tests and a non-production project only.

## 5. Current decision

**NOT IMPLEMENTED / NOT VERIFIED.** This document is a controlled implementation specification, not an operational administrator management feature. The existing role mutation must not be represented as complete Firebase custom-claim provisioning or revocation. NT-F02 remains partially verified; NT-F01 production IAM remains not verified. No production Firebase Auth users, claims, refresh tokens, Firestore documents, IAM bindings, or deployment settings were accessed or changed.


## Legacy-path containment update (20 Dec 2026)

The existing `PROVISION_USER_ROLE` action now rejects both super-admin promotion and demotion before any Firestore commit. This is an interim fail-closed containment guard, not the authoritative lifecycle described above. Automated regression tests cover both directions and verify no commit is issued. Gate #920 passed on exact commit `43df1dc39d5f844d7e0a481a7231a0a3c818cf31`. The complete Admin SDK claim synchronization, two-person lifecycle, refresh-token revocation, partial-failure reconciliation, and production identity governance remain **NOT IMPLEMENTED / NOT VERIFIED**. No production Firebase identity was modified.
