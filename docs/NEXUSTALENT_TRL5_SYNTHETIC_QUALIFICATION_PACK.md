# NexusTalent TRL 5 Synthetic Qualification Pack

**Status:** PREPARED DESIGN — NOT EXECUTED  
**Purpose:** provide a deterministic, privacy-safe fixture plan for an authorized non-production institutional qualification. This document does not create accounts, seed a database, prove an environment is isolated, or constitute TRL 5 evidence.

## 1. Hard safety boundary

- Run only against the Firebase Auth and Firestore emulators, or a separately identified and institution-authorized non-production project after TRL5-ENTRY-01 approval.
- Default execution target: local Firebase emulators. Never point this pack at production.
- Use synthetic identities and records only. No real candidate names, phone numbers, email addresses, CVs, Aadhaar/PAN data, or institutional personal data.
- No live Razorpay calls. Payment tests, if separately approved, must use provider test mode and test credentials.
- No hosted AI calls. Keep `AI_MODE=fallback`.
- Do not create Firebase projects, cloud resources, service accounts, API keys, or paid resources as part of this pack.
- Do not weaken Firestore Rules or authorization checks to make a fixture pass.
- Record the exact commit, environment, emulator versions, test command, operator and result before treating any run as evidence.

## 2. Synthetic identity manifest

These are proposed fixture labels, not provisioned accounts. Create them only inside the approved emulator/test environment using the repository's existing identity setup and authorization flows.

| Fixture ID | Actor | Synthetic login label | Tenant / ownership | Intended permissions |
|---|---|---|---|---|
| NT-T5-EMP-001 | Employer operator | employer-001@example.invalid | EMP-T5-001 | Own requirements/campaigns; candidate projection only with current consent |
| NT-T5-INS-001 | Institution operator | institution-001@example.invalid | INS-T5-001 | Own institution calls and students; activation only within authorized campaign |
| NT-T5-STU-001 | Student | student-001@example.invalid | INS-T5-001 | Own profile, consent, assessment response and permitted offer response |
| NT-T5-EMP-002 | Wrong-tenant employer | employer-002@example.invalid | EMP-T5-002 | Own tenant only; must not read EMP-T5-001 or INS-T5-001 data |
| NT-T5-INS-002 | Non-empanelled institution | institution-002@example.invalid | INS-T5-002 | No recruitment actions requiring empanelment |
| NT-T5-STU-002 | Wrong-tenant student | student-002@example.invalid | INS-T5-002 | Own data only; no cross-student or cross-institution access |

Use the application's supported test-auth mechanism. Do not hardcode reusable passwords or export tokens into the evidence packet. Record emulator UIDs or opaque test references only after creation.

## 3. Synthetic business-record manifest

Seed through the application's supported trusted test path; do not manually write privileged records to bypass backend validation.

| Fixture ID | Record | Relationships | Required initial state |
|---|---|---|---|
| NT-T5-REQ-001 | Hiring requirement | EMP-T5-001 | Draft / owner EMP-T5-001 |
| NT-T5-CAM-001 | Recruitment campaign | REQ-001; EMP-T5-001 | Draft, then published through authorized transition |
| NT-T5-CALL-001 | Institution call | CAM-001; INS-T5-001 | Pending response |
| NT-T5-STU-001 | Student activation | STU-001; INS-T5-001; CAM-001 | Not activated, then activated through authorized transition |
| NT-T5-CONS-001 | Consent record | STU-001; EMP-T5-001; CAM-001 | Not granted |
| NT-T5-ASMT-001 | Assessment | CAM-001; STU-001 | Versioned rubric snapshot |
| NT-T5-OFFER-001 | Offer | EMP-T5-001; STU-001; CAM-001 | Absent until authorized offer transition |
| NT-T5-EMP-002 / INS-002 / STU-002 | Isolation fixtures | Separate tenants | Wrong-tenant / non-empanelled negative cases |

All values, descriptions, skill statements, assessment answers and evidence references must be fabricated for testing and visibly marked synthetic. Avoid copying production records.

## 4. Canonical workflow and expected outcomes

| Step | Action | Expected result / evidence |
|---|---|---|
| T5-01 | Employer creates requirement | Owner and tenant validated; attributable audit event |
| T5-02 | Employer publishes campaign | Campaign linked to authoritative requirement and employer |
| T5-03 | Target institution receives call | Only INS-T5-001 can read/respond to its call |
| T5-04 | Institution activates student | Activation bound to student, institution and campaign |
| T5-05 | Student reviews purpose/scopes and consents | Explicit, attributable consent with current version |
| T5-06 | Employer reads candidate projection | Only consented scopes are returned to the correct employer |
| T5-07 | Student revokes consent | Subsequent employer projection read is denied or minimized to current permitted state |
| T5-08 | Student submits assessment | Response is candidate-authored; rubric version is immutable |
| T5-09 | Authorized human reviewer evaluates | Reviewer identity, criterion evidence, decision and timestamp recorded |
| T5-10 | Employer creates offer; student responds | Ownership and permitted response transition enforced |
| T5-11 | Authorized joining outcome recorded | Only valid joined-outcome transition succeeds |
| T5-12 | Reconstruct journey | Audit trail links all relevant events without exposing restricted response content |

A UI toast or HTTP 200 alone is not acceptance evidence. Capture request/correlation ID, actor fixture, expected and observed result, timestamp, and redacted evidence pointer.

## 5. Mandatory negative cases

| Test ID | Attempt | Expected result |
|---|---|---|
| NEG-01 | EMP-T5-002 reads EMP-T5-001 candidate projection | Deny; no restricted data returned |
| NEG-02 | Employer reads before consent | Deny / no candidate projection |
| NEG-03 | Employer reads after revocation | Deny or current minimized state; stale projection unavailable |
| NEG-04 | INS-T5-002 responds to INS-T5-001 call | Deny |
| NEG-05 | Non-empanelled institution activates student | Deny |
| NEG-06 | Pending/unverified employer publishes campaign or dispatches call | Deny |
| NEG-07 | Student reads another student's assessment response | Deny |
| NEG-08 | Unauthorized actor changes offer/joining stage | Deny; no authoritative mutation |
| NEG-09 | Duplicate request/event replay | Idempotent result or explicit conflict; no duplicate authoritative event |
| NEG-10 | Conflicting replay reuses same idempotency/event key with changed payload | Reject and audit |
| NEG-11 | Expired/revoked identity or identity-provider failure | Fail closed for protected operations |
| NEG-12 | Invalid stage transition | Reject; state and audit invariants preserved |

For every denial, verify both response and persisted state. A rejected request must not partially mutate authoritative records.

## 6. Controlled reliability cases

Only execute after environment approval and baseline workflow pass:

1. **Concurrent mutation:** submit controlled duplicate and competing transitions; inspect transaction outcomes, final state and audit uniqueness.
2. **Dependency outage:** disable or stub one non-production dependency; verify no false success or partial authoritative state.
3. **Identity failure:** simulate invalid/revoked identity and upstream timeout; verify fail-closed behavior and recovery after service restoration.
4. **Reset/recovery:** reset the synthetic dataset or restore an isolated snapshot; verify record counts, tenant ownership, consent state and audit lineage.

Do not describe mocked Firestore transaction conflicts as live backend concurrency qualification. Keep load, backup/restore, rollback and sustained availability as separate gates.

## 7. Evidence capture template

Create one record per test:

- Test ID:
- Candidate commit SHA:
- CI run / Production Gate run:
- Environment type and non-secret identifier:
- Emulator versions / test command:
- Dataset version:
- Operator role and accountable reviewer:
- Synthetic actor fixture:
- Request/correlation ID:
- Expected result:
- Observed result:
- Persisted-state verification:
- Evidence pointer (redacted logs/screenshots):
- Status: PASS / FAIL / BLOCKED / NOT RUN
- Reviewer disposition and timestamp:

Never attach credentials, bearer tokens, raw candidate responses, or real personal data.

## 8. Entry gate and current disposition

The following must be approved before any institutional workflow execution:

- [ ] TRL5-ENTRY-01: isolated environment identified and institution-authorized.
- [ ] TRL5-ENTRY-02: exact candidate SHA and matching CI/Production Gate verified.
- [ ] TRL5-ENTRY-03: synthetic identities and role/tenant mapping controlled.
- [ ] TRL5-ENTRY-04: dataset version, record counts and reset procedure approved.
- [ ] TRL5-ENTRY-05: accountable operator, support owner and incident contact assigned.
- [ ] TRL5-ENTRY-06: test plan and acceptance thresholds approved before execution.

**Current status:** fixture design prepared; no identities seeded; no database accessed; no institutional workflow executed. The exact-head emulator suite is supporting laboratory evidence only. TRL 5 remains **NOT ACHIEVED** until all entry criteria, relevant-environment scenarios, negative cases, recovery evidence and attributable product/security sign-offs pass.

## 9. Change and billing controls

This pack is documentation only. It does not authorize Firebase project creation, cloud resource provisioning, billing-plan changes, service-account creation, IAM changes, hosting reconfiguration, production access, live payment calls, PR merge or deployment. Preserve the ₹0 strict-free-only ceiling.
