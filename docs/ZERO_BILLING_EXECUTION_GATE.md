# NexusTalent Zero-Billing Execution Gate

**Status:** implementation plan / verification register — not a provider billing certification  
**Evidence date:** 2026-12-24  
**Target branch:** `cto/payment-integrity-release-readiness`  
**Target spend:** ₹0/month approved  
**Release posture:** PRODUCTION HOLD

## 1. Chosen path

Retain the current Firebase Authentication + Firestore application architecture and the existing Render Free staging services. Keep Firebase on Spark with no Cloud Billing account linked. Do not migrate to Neon/PostgreSQL, add Vercel hosting, add a second database, or introduce a paid intermediary in this tranche.

This is the lowest-disruption path to a bounded-cost pilot because the application already uses Firestore in its client context, trusted server operations, security rules, and tests. It is not a claim that the free tier is production-grade or that service availability is guaranteed.

**Failure policy:** when a free quota is exhausted, allow the provider's documented suspension/disablement behavior or disable the optional feature. Never automatically upgrade, attach billing, retry through a paid provider, or silently degrade into a billable alternative.

## 2. Guardrail matrix

| Surface | Required default | Release evidence | Current status |
|---|---|---|---|
| Firebase project plan | Spark; no linked Cloud Billing account | Firebase Console project billing page, project ID and dated screenshot/export | OWNER VERIFICATION BLOCKED |
| Firestore database | Existing configured database only; verify it is the sole free-eligible database | Database inventory and quota eligibility in Firebase Console | OWNER VERIFICATION BLOCKED |
| Firestore usage | Observe reads, writes, deletes, storage and egress; alert at 50/70/85% | Usage export + safe quota test | NOT VERIFIED |
| Firebase Auth | Existing base auth only; no SMS/phone flow or Identity Platform upgrade | Auth provider inventory | PARTIAL — source review only |
| AI | Deterministic fallback by default; no external model call unless explicitly approved | Runtime env confirmation + test proving fallback makes no network call | PARTIAL — repo default documented; live env unknown |
| Payments | Fail closed unless approved merchant credentials and operational policy exist | Synthetic order/webhook tests; live merchant activation off | PARTIAL — candidate integrity tests exist; merchant state unknown |
| Render | Existing two Free services only; no plan upgrade, autoscaling or paid add-on | Workspace billing, payment method, spend limit, usage and invoice ledger | OWNER VERIFICATION BLOCKED |
| Render service count | Keep both untouched pending traffic/history review; choose one canonical service in a separately approved change | Per-service request/deployment/dependency evidence | NOT STARTED |
| Vercel | No NexusTalent project created as workaround | Connected team/project inventory and account-owner confirmation | NOT VERIFIED OUTSIDE CONNECTED TEAM |
| Neon/PostgreSQL | No provisioning, branch creation, migration or dual-write | Separate architecture/cost decision | NOT APPROVED |
| SMS/email/AI/analytics/backup add-ons | Disabled unless explicitly costed and approved | Provider feature inventory and negative tests | NOT VERIFIED |
| Billing notifications | Owner-controlled alerts; alerts are not spend caps | Recipient verification and test notification | NOT VERIFIED |

## 3. Required engineering controls

1. **AI fail-closed:** `AI_MODE=fallback` is the runtime default when missing or invalid. Hosted Gemini requires BOTH `AI_EXTERNAL_PROVIDER_APPROVED=true` and `AI_ZERO_COST_ACK=true`; neither is enabled in `.env.example`. Ollama is restricted in strict zero-billing mode to loopback endpoints only; remote Ollama hosts are rejected by the runtime. Tests cover the resolver defaults and explicit gates.
2. **Payments fail-closed:** live Razorpay order creation requires `PAYMENTS_ENABLED=true` AND valid server-side credentials. The default is false. The webhook remains available to authenticate and reconcile legitimate in-flight events even while new order creation is disabled. No test may use live credentials.
3. **No automatic paid fallback:** no code path may route an exhausted free-tier request to another paid model, database, queue, email, SMS or hosting provider.
4. **Bounded Firestore access:** every listener must be scoped and unsubscribed; queries must be bounded/paginated; avoid unbounded fan-out and polling. Capture read/write estimates for the main student, employer and institution journeys. Initial source review of `src/context/TalentNetworkContext.tsx` found 2–7 role-dependent listeners, all collection listeners capped at 100–500 documents, with cleanup for each subscription. The student self-record query is now capped at 1 document. Listener setup now depends on stable UID/role primitives rather than the entire user-data object, reducing avoidable resubscriptions. This is a scoped context review, not yet a whole-repository listener inventory.
5. **Abuse limits:** authentication, AI, payment-order, webhook and expensive search paths need explicit request bounds. In-process rate limiting is not sufficient across multiple instances; production remains blocked until a distributed or edge-enforced control is qualified.
6. **Environment isolation:** development/staging must not point at production data or production payment credentials. No new Firebase project or database is to be created as part of this tranche.
7. **No paid operational features by default:** scheduled jobs, autoscaling, PITR, paid backups, analytics exports, SMS, premium logs and paid previews remain disabled unless individually approved.
8. **Observable stop behavior:** optional paid features must have tested kill switches. Core data integrity must survive their disablement.

## 4. Verification sequence

### A. Repository-only work (can be performed without account billing access)

- [ ] Inspect AI mode resolution, client initialization, and every model invocation.
- [ ] Add deterministic tests proving fallback makes no external request.
- [ ] Inspect all payment enablement and credential gates; verify missing credentials fail closed.
- [ ] Add/confirm tests for payment-disabled behavior and webhook signature rejection.
- [ ] Inventory Firestore listeners, polling, query limits, and cleanup paths.
- [ ] Add read/write bounds to any unbounded high-traffic query found.
- [ ] Inspect package scripts and CI to ensure no scheduled/paid resource provisioning occurs.
- [ ] Re-run lint, unit, emulator, build, and container smoke tests on the exact candidate SHA.

### B. Owner dashboard verification (cannot be inferred from source code)

- [ ] Firebase project `quadratic-button-s8gvj`: confirm Spark and no linked billing account.
- [ ] Confirm exactly which Firestore database is free-eligible and that the configured named database is covered.
- [ ] Review current Firebase usage and enabled billable features.
- [ ] Render workspace: confirm payment-method state, spend limit, current usage, invoices and charges.
- [ ] Determine whether both Render services receive traffic and identify their deployment history.
- [ ] Confirm no external provider account or personal Vercel project is linked to this app outside the connected account inventory.
- [ ] Confirm Razorpay merchant status and fee/tax schedule without sharing secrets or payment-card data.

### C. Safe pilot acceptance

- [ ] Use synthetic identities and synthetic data only.
- [ ] Exercise core workflows with AI and payments disabled.
- [ ] Exercise AI fallback with outbound model network calls blocked.
- [ ] Exercise payment-disabled behavior; no live order or charge.
- [ ] Exercise Firestore security rules and consent revocation.
- [ ] Record per-workflow read/write counts and estimated quota consumption.
- [ ] Confirm the pilot can be paused without data corruption.
- [ ] Keep public acquisition, bulk import, and unrestricted traffic disabled until quota/load evidence exists.

## 5. Hard stop conditions

Stop and do not release if any of the following is true:

- Firebase is on Blaze or has a linked billing account without explicit owner approval.
- The configured Firestore database is not eligible for the expected Spark free quota.
- Render has an attached payment method or an overage path that has not been explicitly reviewed and approved.
- Runtime AI can make external calls by default or can silently fall back to a paid provider.
- Payment endpoints can create live provider orders without an explicit enablement gate.
- A feature requires an unapproved paid add-on to function.
- Provider usage/invoice state is unknown and the release would expose the app to uncontrolled traffic.
- A test, CI workflow, or deployment script creates billable resources.

## 6. Change control

This document does not authorize provider-console changes, billing-account changes, payment-method changes, service suspension/deletion, project/database creation, migration, merge, or deployment. Any such action requires a separate explicit approval after the exact setting, impact, cost exposure and rollback are presented.

Do not paste API keys, service-account JSON, payment-card details, or raw credentials into chat, GitHub, logs, or this register. Record only redacted status, plan, quota and usage evidence.

## 7. Current conclusion

**Chosen architecture: Firestore + Firebase Auth on verified Spark/no-billing; existing Render Free services retained for controlled staging.**

The architecture decision is made. Provider billing state is not verified. This is therefore a **zero-paid-spend target**, not a zero-cost certification. Production remains HOLD until repository controls, provider account verification, quota testing, and independent release gates are complete.


## 8. Runtime cost-guard implementation — 24 Dec 2026

- `src/lib/costControls.ts` resolves unknown/missing AI modes to deterministic fallback. Hosted Gemini requires both `AI_EXTERNAL_PROVIDER_APPROVED=true` and `AI_ZERO_COST_ACK=true`; the example environment leaves both false.
- Razorpay order creation now requires `PAYMENTS_ENABLED=true` before it can reach the provider API. The example environment leaves it false. The webhook remains enabled to authenticate/reconcile existing legitimate provider events; it does not create new orders.
- Ollama calls are restricted to loopback HTTP endpoints only; remote endpoints are rejected in strict zero-billing mode.
- `tests/costControls.test.ts` covers default/invalid modes, explicit hosted-AI acknowledgement, payment-off defaults, and local/remote Ollama URL handling. The standard test script includes this suite.
- Initial Firestore listener review: `TalentNetworkProvider` uses 2–7 role-dependent listeners. Collection subscriptions have explicit 100–500 document limits; owner-document subscriptions are point reads; the student self-record query now uses `limit(1)`. Every registered listener has cleanup. Effect dependencies were narrowed to UID/role/super-admin primitives to avoid resubscribing on unrelated user-data object changes.
- Remaining: whole-repository inventory of other listeners/queries, production Firestore read/write measurements, exact-head CI, provider billing-dashboard verification and live runtime environment confirmation.

Latest code checkpoint: `dd5f4d56285bd4541d7f760b12dca8e0c5333dec` (Firestore listener optimization). The previous CI run #1182 was in progress on an earlier commit and is not acceptance evidence for this latest head. Production remains HOLD.


## 9. Whole-source Firestore read audit — 24 Dec 2026

Reviewed all application TypeScript/TSX source files in the current branch tree, the Firebase client setup, Firestore rules, trusted backend evidence/projection paths, and the package/CI configuration. Findings are scoped to the checked-in source at this checkpoint; runtime usage remains unmeasured.

### Client reads and listeners

- `src/context/AuthContext.tsx`: one point read of `users/{uid}` after auth state changes; no polling loop. A manual `refreshUserData` also performs one point read.
- `src/context/TalentNetworkContext.tsx`: role-dependent live listeners. Super-admin currently attaches five bounded collection listeners plus opportunities and users; employer and institution roles attach role-filtered/bounded directory and operational listeners; student attaches a one-document self-profile listener and bounded opportunities. Collection listener caps are 100–500 docs; all subscriptions are cleaned up on effect teardown. The effect now keys on UID/role/super-admin primitives to avoid unrelated user-data object changes restarting listeners.
- `src/components/admin/CareerEvidenceReviewPanel.tsx`: review queue is capped at 100 pending/under-review records.
- `src/components/student/CareerPassportEvidencePanel.tsx`: previously unbounded per-student evidence listener is now capped at 100 without a composite order index. UI explicitly warns when 100 are returned that older history may be omitted; a paginated history view remains future work.
- No Firestore `setInterval` polling was found in the reviewed source files. Other timers found in UI components are short-lived toast/debounce timers, not database polling.
- `src/context/AuthContext.tsx` and auth screens use point reads/writes for the signed-in user's own profile; no broad auth-time collection scan was found.

### Server and transaction reads

- Recruitment state changes and Career Passport evidence mutations use trusted server-side transaction helpers and read specific known document IDs; they do not perform collection-wide scans.
- Candidate projection reads evidence IDs from the student record and fetches those evidence documents individually. The server now enforces a hard maximum of 100 evidence references before any evidence fan-out; requests exceeding the cap fail closed with HTTP 409. A regression test proves the rejection occurs before evidence reads or writes. A paginated/curated projection workflow is future work for larger evidence histories.
- Firestore client is initialized with long-polling transport in `src/lib/firebase.ts`; this is a transport compatibility setting, not an additional database polling loop.

### Remaining usage risks

1. The context's 100–500 document caps bound each initial snapshot but are not cursor pagination. Records beyond the cap can be absent from the UI; role workflows must be reviewed before lowering caps further.
2. Realtime listeners incur reads on initial attachment and when matching documents change. Production read counts and billing quota usage cannot be inferred from source; measure using synthetic pilot accounts and Firebase usage metrics.
3. Candidate projection evidence reads are capped at 100 per request. Larger evidence sets are rejected until a separately approved pagination/curation design is implemented.
4. Career evidence student history beyond the latest 100 records currently requires a future paginated view.
5. The admin evidence queue is limited to 100; a cursor-based review queue is needed if volume exceeds this limit.

### Latest change

- `src/components/student/CareerPassportEvidencePanel.tsx` now caps the realtime query at 100 records without introducing a new composite index requirement; it surfaces a truncation notice when the cap is reached.
- Code commits: `f45eb2c42f67ea1a6695832a64555d206af08a51` (initial cap), `fd9e5dabb8a6bce6795b648750e8984ae1fefb52` (removed composite-index dependency).
- Exact-head typecheck/build/emulator/production-container workflow is still required; no local execution was performed by this source-only pass.


### Candidate projection read-budget guard — 24 Dec 2026

- Added `MAX_CANDIDATE_PROJECTION_EVIDENCE_READS = 100` in `server/trustedBackend.ts`.
- `provisionCandidateProjection` rejects evidence arrays over 100 before issuing any individual evidence reads. The API maps this safe-budget rejection to HTTP 409 rather than an opaque server error.
- Added a regression case with 101 evidence IDs. It asserts rejection, zero individual `careerEvidence` reads and no commit/write.
- Code commits: `5a93fbc62ded6570b0aa819e48e829e1867f4041`, `0556f3288ab78bd9c8fe5c602a1678a27827a7a4`, `8c41c3db29f0fc35ad9e7b83b0ca91d6e1c79c28`.
- Exact-head CI is required; the latest workflow has not yet completed for this code.


## Exact-head production-gate result — 24 Dec 2026

- GitHub Actions run #1194 (run ID `51558937958`) completed successfully on PR head `b42dd82df9a2202052f38c30e74299ccfe22334c`.
- All 17 substantive stages passed: typecheck; matching, trusted-backend and commercial regression suites; high/critical dependency audit; Firebase Auth/Firestore emulator authorization tests; application build; startup smoke test; production-container build; and production-container smoke test.
- This validates the checked-in candidate on that SHA in CI. It does not replace real Firebase project billing verification, live non-production integration, quota/read measurement, or independent production release gates.
- Student evidence history and the admin review queue are still capped at 100; cursor pagination remains open. Candidate projection evidence fan-out is capped at 100 and fails closed above the cap.
- Synthetic per-workflow Firestore read/write consumption has not yet been measured against a real Firebase project. Emulator authorization success is not a billing/quota measurement.
- The Vercel GitHub integration reported its free daily deployment limit was exceeded. No upgrade or repeat deployment was requested; Vercel preview is not a release gate for this PR.

Provider billing settings remain unverified. PR #43 remains draft/open/unmerged; production remains HOLD.


## 10. Career Evidence pagination — 24 Dec 2026

- Student history and admin review queue now use cursor pagination in 50-document pages, with deterministic ordering by `submittedAt DESC` and document ID descending.
- Composite indexes are checked in and registered in Firebase CLI configuration. They are not yet deployed to the live Firebase project; deployment is a separate release action and remains blocked by the production HOLD.
- The Firestore emulator regression tests cover multi-page student history, page exhaustion, duplicate prevention, stable ordering and the admin status filter. The first test attempt found cross-test fixture contamination; the admin fixture was isolated. Await exact-current-head CI before calling this gate passed.
- Pagination bounds initial listener reads to 50 and charges additional reads only when a user requests older pages. It does not establish actual read volume, quota headroom or ₹0 billing.


## 24 Dec 2026 — CI status and remaining zero-billing evidence

- Exact PR head `48b705827cddb18f34945c36c6975c4d9bb6b40b` passed Production Gate run #1203 (`51560897809`), including Firestore/Auth emulator authorization tests and production-container build/smoke.
- This is not evidence of zero spend or live Firebase free-tier eligibility. Project billing linkage, plan, named database quota, live index state and real usage remain unverified.
- No live Firebase changes, deployment, merge or paid activation occurred. Maintain the no-surprise-billing gate and production HOLD.
