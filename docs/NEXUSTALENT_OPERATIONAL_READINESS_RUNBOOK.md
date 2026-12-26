# NexusTalent Operational Readiness Runbook

## Purpose

This runbook defines the evidence-first procedure for moving NexusTalent from controlled-pilot/staging to an approved live pilot and, later, production. It does not substitute implementation or approval evidence.

## Release candidate

Record the exact Git commit SHA, CI gate run, deployment ID/URL, environment, operator, and timestamp before each exercise.

## 1. Pre-flight

- Confirm the release candidate is the intended `main` commit.
- Confirm the NexusTalent Production Gate is green for that commit.
- Confirm Firebase/Auth and Firestore configuration belongs to the intended environment.
- Confirm no real candidate PII is present in test data.
- Confirm secrets are injected outside source control.
- Confirm an owner is assigned for support, security incident response, and release rollback.

## 2. Live pilot acceptance

Create only controlled test identities:

1. Employer
2. Institution
3. Student

Execute and record:

`requirement -> campaign -> call -> consent -> assessment -> offer -> joining`

Also execute:

- consent revocation followed by a candidate projection access attempt;
- candidate evidence correction/dispute;
- audit reconstruction of the complete recruitment journey;
- employer rejection path;
- assessment evidence authorization;
- offer record creation and ownership checks.

Capture timestamps, IDs, expected result, observed result, and screenshots/log references. Do not enter real candidate PII until the pilot gate is explicitly approved.

## 3. Reliability exercises

### Load/capacity

Run a controlled load test against a non-production environment first. Record:

- concurrent users/requests;
- duration;
- p50/p95/p99 latency;
- error rate;
- CPU/memory;
- database read/write pressure;
- rate-limit behavior;
- recovery after the test.

Define pass/fail thresholds before execution. A script existing is not evidence that the load gate passed.

### Backup/restore

1. Establish a known test dataset.
2. Capture the applicable Firebase/Firestore backup/export evidence.
3. Restore into an isolated test environment.
4. Verify record counts, ownership, consent state, audit lineage, and critical workflow state.
5. Record RPO/RTO observed.
6. Preserve the restore evidence.

Do not restore over live production data during the first exercise.

### Rollback

1. Identify the last known-good deployment.
2. Deploy the release candidate.
3. Exercise rollback using the hosting provider's supported mechanism.
4. Verify health endpoint and critical read/write paths.
5. Record rollback time and resulting deployment ID.
6. Confirm database/schema compatibility.

### Dependency failure

Exercise controlled failure of external dependencies such as authentication, payment/webhook, AI provider, or other required service. Verify the platform fails closed where authorization/evidence is concerned, surfaces an actionable error, and does not create partial authoritative state.

## 4. Security operations

Before live pilot approval, verify:

- production least-privilege credentials;
- Firebase/API key restrictions;
- rate-limit strategy;
- monitoring and alerting;
- security contact;
- incident/credential-rotation procedure.

Never paste production secrets into GitHub issues, commits, chat, or client-side source.

## 5. Privacy and employment safeguards

Obtain attributable approval/evidence for:

- privacy notice;
- retention/deletion schedule;
- candidate/employer/institution terms;
- deployment-jurisdiction employment and anti-discrimination review;
- breach/incident notification procedure.

The platform's AI outputs remain decision support and must not be treated as an autonomous hiring decision.

## 6. Deployment access blocker protocol

If hosting access returns HTTP 401/403:

1. Record the exact project, account/team, operation, timestamp, and request/error ID.
2. Do not disable deployment protection merely to force release.
3. Verify the authenticated account and team.
4. Verify the repository/project linkage and deployment target.
5. Use the hosting provider's authorized CLI/integration only when the operator has the required permission.
6. Re-run the deployment after access is corrected.
7. Attach the resulting deployment ID and smoke-test evidence to the release gate.

An access failure is an infrastructure gate failure, not an application-quality failure.

## 7. Final evidence packet

For each release candidate preserve:

- Git commit SHA;
- CI run/job IDs;
- deployment ID and URL;
- configuration/secrets verification record (without secret values);
- pilot test results;
- load/capacity results;
- backup/restore results;
- rollback results;
- dependency-failure results;
- security/privacy/legal approvals;
- incident/support ownership;
- final release decision.

Only then may the release classification be changed.


## 8. TRL 5 relevant-environment qualification

**Purpose:** establish whether the integrated NexusTalent prototype is validated in a relevant institutional operating environment. This is a qualification protocol, not a claim that a pilot has occurred. Completing CI, emulator tests, a build, or this document does not by itself pass TRL 5.

### 8.1 Qualification boundary

- Use an isolated, non-production Firebase project and an authorized non-production application deployment.
- Use synthetic test identities and synthetic candidate/institution/employer records only. Do not import real candidate data.
- Use the exact candidate commit SHA and record the matching CI and Production Gate run IDs.
- Keep AI in deterministic fallback mode (AI_MODE=fallback) for the baseline exercise; no hosted model call is needed.
- Use payment-provider test mode only if a payment exercise is separately approved. Do not invoke live Razorpay APIs or use live payment credentials.
- Do not change production Firebase, IAM, hosting, DNS, payment configuration, or production data as part of this qualification.
- The institution and employer participants must be authorized representatives for the test environment. Record their role and approval reference without storing unnecessary personal information.

### 8.2 Entry criteria — all required

| ID | Entry criterion | Evidence required |
|---|---|---|
| TRL5-ENTRY-01 | Isolated non-production environment is identified and access is authorized | Project/environment identifiers and approval reference; no secrets |
| TRL5-ENTRY-02 | Candidate build is traceable | Commit SHA, CI run, Production Gate run, build/deployment identifier |
| TRL5-ENTRY-03 | Test identities are controlled | Synthetic employer, institution and student identity references; role/tenant mapping |
| TRL5-ENTRY-04 | Test data is synthetic and documented | Dataset version, record counts, reset procedure |
| TRL5-ENTRY-05 | Operators and incident contact are assigned | Named accountable roles and escalation route |
| TRL5-ENTRY-06 | Test plan and acceptance thresholds are approved before execution | Versioned plan and approver record |

If any entry criterion is missing, mark the exercise **NOT STARTED / BLOCKED**. Do not infer approval from access to an environment.

### 8.3 Relevant-environment workflow

Run the canonical institutional journey using the synthetic identities:

1. Employer submits a complete hiring requirement; verify ownership, validation and audit event.
2. Employer publishes a campaign; verify authoritative campaign linkage and tenant ownership.
3. Institution receives only its targeted call and records its response; verify empanelment and ownership controls.
4. Institution activates the synthetic student; verify the correct institution/campaign linkage.
5. Student reviews the employer, role, purpose and requested data scopes, then explicitly consents.
6. Employer retrieves only the currently consented projection; verify excluded scopes are absent.
7. Student revokes consent; repeat the employer read and verify access is denied or reduced to the current authorized state.
8. Student submits the versioned assessment; verify the immutable rubric snapshot and candidate response authorization.
9. Authorized human reviewer records criterion-level evidence and an explicit decision; verify reviewer, rubric version, notes and timestamp are attributable.
10. Employer creates an offer; student records the permitted response; joining is recorded only through the authorized joined-outcome transition.
11. Reconstruct the journey from authoritative audit records, including consent, revocation, assessment, offer and joining events.

For every step, record the expected result, observed result, timestamp, synthetic record reference, actor role, request/correlation ID where available, and evidence pointer. Record negative cases as well: wrong-tenant reads, missing consent, revoked consent, pending/unverified employer, non-empanelled institution, invalid stage transition, duplicate replay, and unauthorized assessment-response access. A UI success message alone is not acceptance evidence.

### 8.4 Relevant-environment reliability and recovery

Execute in the isolated environment only:

- **Concurrent mutation:** submit controlled duplicate/replay and competing state-transition requests; verify no duplicate authoritative event and no invalid terminal-state regression.
- **Authorization failure:** exercise expired/revoked identity and upstream identity-provider failure; verify fail-closed behavior and safe recovery.
- **Dependency failure:** exercise a planned non-production dependency outage; verify no false success and no partial authoritative workflow state.
- **Audit continuity:** verify that successful and rejected sensitive transitions can be reconstructed without exposing restricted candidate response content.
- **Recovery:** reset or restore the synthetic dataset using the approved non-production procedure and verify record counts, tenant ownership, consent state and audit lineage.

Load, backup/restore, rollback and sustained availability remain separate reliability/release gates unless their own approved exercises are completed and evidenced. Do not claim them passed by completing this TRL 5 workflow.

### 8.5 Acceptance and evidence register

For each test, use one of: **PASS**, **FAIL**, **BLOCKED**, or **NOT RUN**. A pass requires an evidence pointer and an attributable operator/reviewer. Do not convert missing evidence into a pass.

| Evidence ID | Required evidence | Status before execution |
|---|---|---|
| TRL5-E01 | Environment authorization and configuration record | NOT RUN |
| TRL5-E02 | Candidate SHA and matching CI/Production Gate runs | NOT RUN |
| TRL5-E03 | Synthetic identity and dataset manifest | NOT RUN |
| TRL5-E04 | End-to-end employer/institution/student journey | NOT RUN |
| TRL5-E05 | Consent scope, projection minimization and revocation results | NOT RUN |
| TRL5-E06 | Assessment rubric snapshot, reviewer attribution and candidate access controls | NOT RUN |
| TRL5-E07 | Offer/joining transition and audit reconstruction | NOT RUN |
| TRL5-E08 | Negative authorization, replay and tenant-isolation results | NOT RUN |
| TRL5-E09 | Dependency failure and recovery results | NOT RUN |
| TRL5-E10 | Operator sign-off and independent product/security review | NOT RUN |

### 8.6 TRL 5 decision rule

TRL 5 may be proposed only when all entry criteria are satisfied, the representative workflow and required negative cases pass in the relevant non-production institutional environment, evidence is complete and traceable to the exact candidate SHA, and accountable product/security reviewers sign the result.

A failed or blocked critical scenario means **TRL 5 NOT ACHIEVED**. Automated CI/emulator results remain supporting laboratory evidence; they do not substitute for relevant-environment validation. Independent human security review remains a separate assurance requirement and must not be represented as completed by an AI-assisted review.

Until this evidence packet exists, retain the platform classification at **TRL 4 — controlled prototype/laboratory validation; TRL 5 qualification pending**.


## 9. TRL 5 qualification execution checkpoint — 25 Dec 2026

**Candidate commit:** `5f0f0eb73806933b3189b595ed7fbd8358ac8b52` (runbook and qualification protocol). PR #42 remains open, draft and unmerged.

### Automated evidence for this candidate

- Pull-request CI run 1176 / 51776103132: **PASS** — https://github.com/vishaltradewinds/Campus-/actions/runs/51776103132
- Push CI run 1175 / 51776097230: **PASS** — https://github.com/vishaltradewinds/Campus-/actions/runs/51776097230
- Pull-request NexusTalent Production Gate run 1325 / 51776103127: **PASS** — https://github.com/vishaltradewinds/Campus-/actions/runs/51776103127
- Push NexusTalent Production Gate run 1324 / 51776097263: **PASS** — https://github.com/vishaltradewinds/Campus-/actions/runs/51776097263

The Production Gate covers the repository's configured tests, Firebase Auth/Firestore emulator authorization suite, build, local smoke start and production-container smoke test. These are controlled CI/emulator checks, not proof of a separate institution-representative relevant environment.

### Environment discovery and disposition

- Repository `firebase.json` configures Firestore rules and the Auth emulator; no `.firebaserc` project alias was found at this branch head.
- The connected Vercel project search returned no NexusTalent project.
- The repository's staging workflow checks only the public Render `/api/health` endpoint; it does not run the end-to-end institutional journey. Direct endpoint inspection through the available web reader was unavailable.
- No authorized isolated non-production Firebase project, approved workload identity, or institutional test deployment has been verified in this execution. No environment, credentials, identities, billing resource, or production setting was created or changed.

### Evidence register disposition at this checkpoint

| Evidence ID | Status | Reason |
|---|---|---|
| TRL5-E01 | **BLOCKED** | Authorized isolated non-production environment not verified |
| TRL5-E02 | **PASS** | Exact candidate SHA and matching CI/Production Gate run IDs recorded above |
| TRL5-E03 | **NOT RUN** | No approved environment in which to provision controlled synthetic identities/dataset |
| TRL5-E04–E09 | **NOT RUN** | Relevant-environment workflow and recovery exercises not executed |
| TRL5-E10 | **BLOCKED** | Accountable institutional/product/security sign-off and independent human review not received |

**Decision:** TRL 5 is **NOT ACHIEVED**. Retain **TRL 4 — controlled prototype/laboratory validation; TRL 5 relevant-environment qualification blocked**. Do not infer a pass from the green CI and emulator gates. Production remains HOLD; no merge or deployment is authorized.
