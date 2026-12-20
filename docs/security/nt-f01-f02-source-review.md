# NT-F01 / NT-F02 source-level security review

**Review status:** source inspection completed; infrastructure evidence and independent review pending  
**Reviewed branch:** `security/payment-integrity`  
**Reviewed commit:** `d0f98fa257c2c0f8e295bb32daa665c7b3ffd290`  
**Scope:** Firestore access architecture, privileged server mutations, role enforcement, and Firestore Security Rules. This is not a production IAM inspection or penetration test.

## NT-F01 — production database privileges

### Verified from source
- The application accesses Firestore through the Firestore REST API in `server/trustedBackend.ts`.
- `token()` uses an explicitly scoped Firebase ID token when `firebaseIdTokenContext` is populated; otherwise it obtains `GOOGLE_OAUTH_ACCESS_TOKEN` or a Google Compute metadata service-account token.
- Normal profile mutations, commercial order reservation/completion, candidate projection, recruitment transitions, and evidence submission pass the authenticated caller's Firebase ID token into the request context.
- The matched-order reconciliation and authorized match-insight context paths deliberately use the server workload identity. Those functions perform their own server-side role/ownership/consent checks; reconciliation additionally requires distinct proposer and approver UIDs.
- No service-account key or OAuth access token is embedded in the inspected source.

### Not verified
- The deployed runtime service account identity and its effective IAM roles.
- Whether the runtime identity has only the minimum Firestore permissions and whether it can access unrelated Google Cloud resources.
- Whether `GOOGLE_OAUTH_ACCESS_TOKEN` is set in any deployment environment, who can set it, or its lifecycle.
- Production Firestore database IAM, project-level role bindings, service-account impersonation grants, key inventory, and audit-log evidence.

### Assessment
**NOT VERIFIED — production IAM least privilege.** Source code shows caller-token use for ordinary operations and intentional workload-identity use for selected privileged server operations, but it cannot prove deployed IAM scope. Do not mark NT-F01 closed based on source inspection alone.

### Required evidence
1. Identify the exact production runtime service account and deployment identity.
2. Export effective project, database, and service-account IAM bindings, including inherited roles and impersonation grants.
3. Demonstrate the runtime can perform only required Firestore operations and cannot administer IAM, create keys, or access unrelated resources.
4. Confirm no long-lived service-account keys and document rotation/revocation and audit-log monitoring.
5. Have an independent reviewer validate the least-privilege matrix against the deployed service.

## NT-F02 — privileged database functions and authorization

### Verified from source
- Privileged profile mutation actions are enumerated in `TrustedProfileMutationAction` in `server/trustedBackend.ts`; the server route accepts only an action, request ID, and payload and derives the actor UID from verified Firebase identity middleware.
- `executeTrustedProfileMutation` loads the actor's `users/{uid}` record and gates privileged actions through `actor.role === 'super_admin'`.
- For this normal mutation path, the caller's Firebase ID token is used for Firestore REST reads/writes. Firestore rules independently require the `super_admin` token claim for privileged updates/deletes. This creates a second enforcement layer; a stored role without the matching token claim does not satisfy `isSuperAdmin()`.
- The role-provisioning action also passes through the same admin gate and Firestore user-document update rule.
- Reconciliation functions use server workload identity but independently validate the administrator's stored role. Approval rejects self-approval and requires the pending proposal and matching evidence.
- Match-insight context is reconstructed server-side after checking employer role, campaign ownership, and approved consent; client-supplied profile and requirement objects are not accepted by that route.
- Firestore rules deny direct client writes to career evidence, offers, audit events, requirements, campaigns, calls, opportunities, and commercial records. Sensitive student fields are excluded from ordinary student self-updates.
- Candidate-profile reads in Firestore rules require the requesting employer to match the profile's `employerId`, and require current approved campaign consent whose `employerId` matches that same profile. Emulator regression tests cover approved matching consent and reject consent granted to another employer.
- The match-insights route derives the actor from verified Firebase identity, checks employer role, campaign ownership, and approved campaign consent server-side, and constructs a minimized AI context from consent-scoped fields. The employer demand-parsing route also checks authoritative employer role before invoking the AI/parser path.
- Candidate projection writes are rebuilt from currently approved consent scopes rather than retaining stale fields from an earlier broader projection; regression coverage checks stale email/education data is scrubbed after consent is narrowed. Consent decisions for the relevant actions require actual booleans rather than truthy string coercion.

### Residual concerns
- Role state is represented in both the Firestore user record and Firebase custom claims. The rules use both for ordinary `hasRole` checks, while `isSuperAdmin` requires the custom claim. Provisioning, revocation, claim synchronization, and stale-token behavior need an authoritative lifecycle and operational evidence.
- The source review does not establish that every exported server function has complete route-level authentication, authorization, validation, replay protection, and audit coverage in the deployed build.
- Firestore emulator tests validate rules separately from mocked trusted-backend tests; they do not by themselves prove the full production identity-to-transaction boundary.
- The workload identity bypasses Firestore Security Rules. Any server function using that identity must therefore maintain explicit, tested authorization and narrowly scoped inputs.

### Assessment
**PARTIALLY VERIFIED — source-level authorization layers exist; full privileged-function assurance remains pending.** No privilege escalation was established by this inspection. Do not mark NT-F02 closed until independent review and end-to-end tests cover every privileged action, role lifecycle, and workload-identity path.

### Required evidence
1. Inventory every privileged server export and its HTTP caller; confirm authentication, actor derivation, authorization, schema validation, replay protection, and audit record.
2. Test ordinary user, employer, institution, student, stored-role-only administrator, valid custom-claim administrator, revoked administrator, and cross-tenant cases end to end.
3. Verify the authoritative admin provisioning/revocation process synchronizes Firestore role and Firebase custom claims, with token revocation/expiry behavior documented.
4. Independently review the workload-identity functions, transaction preconditions, concurrency behavior, and audit immutability.
5. Retain CI results and independent review sign-off against the exact release commit.

## Release decision

NT-F01 and NT-F02 remain open/not verified for production. This document records source findings only. It does not authorize production changes, manual database edits, merging, or deployment.

## Additional authentication cache hardening (20 Dec 2026)

- The API middleware validates bearer tokens with Firebase Identity Toolkit before caching the verified UID.
- Previously, a valid token's identity cache entry could remain usable for a fixed five-minute interval even if the token's own `exp` timestamp occurred sooner. The cache now derives its expiry from the token's `exp` claim and caps the cache TTL at five minutes. The claim is used only to shorten the cache lifetime; Firebase Identity Toolkit remains the token-validation authority.
- Added unit tests for a token expiring inside the cache window, the five-minute maximum, expired tokens, and malformed token payloads. The test is wired into `npm test`.
- This reduces the local stale-authentication window but does **not** establish immediate Firebase token revocation, disabled-account detection on cache hits, custom-claim lifecycle synchronization, or production identity governance. Those remain open controls requiring separate implementation and operational evidence.


## Legacy super-admin role mutation guard (20 Dec 2026)

- The legacy `PROVISION_USER_ROLE` action now fails closed if the target currently has `role: super_admin` or the requested role is `super_admin`.
- This blocks super-admin promotion and demotion through the legacy Firestore-document-only path, which does not synchronize Firebase Auth custom claims, revoke refresh tokens, or implement the required two-person lifecycle.
- Regression tests exercise both promotion and demotion and assert that neither rejected path issues a Firestore commit.
- Gate #920 passed on exact head `43df1dc39d5f844d7e0a481a7231a0a3c818cf31`; the workflow includes typecheck, trusted-backend regression suite, Firestore/Auth emulator authorization tests, dependency audit, build, and production-container smoke checks.
- Ordinary non-super-admin role changes remain on the existing path. The complete Firebase Admin identity lifecycle remains **NOT IMPLEMENTED / NOT VERIFIED**; production IAM and independent review remain open.
