# NexusTalent Implementation Status

Status: **Product-hardening substantially complete / controlled-pilot engineering**

## Completed baseline

- Product operating model, lifecycle, canonical objects, consent model, matching boundary, AI boundary, commercial boundary, UX principles and release gates are frozen in the product blueprint.
- Employer -> campaign -> institution call -> student opportunity -> consent -> recruitment progression is implemented through the trusted backend.
- Recruitment transitions are constrained by an explicit server-side state machine and actor-role ownership.
- Assessment submission is bound to a server-approved, versioned rubric snapshot; human review requires criterion-level 1–5 ratings and evidence notes, with the weighted aggregate computed by the trusted backend. A preview cannot be presented as verified assessment evidence.
- Offer progression requires an offer record reference.
- Placement is recorded only at the joined outcome, not merely at offer acceptance.
- Recruitment workflow collections are server-owned from the browser.
- Candidate projections are minimized and require explicit campaign consent.
- Candidate projection reads require current approved consent, so revocation blocks future access.
- Consent, workflow mutations and sensitive transitions are audit-recorded and replay-safe where applicable.

## Product / production work still open

1. Career Passport evidence lifecycle is implemented: submission, authoritative review, rejection, expiry/reverification, lineage and dispute/correction.
2. Commercial engineering is implemented: deterministic quotes, server-owned invoices, Razorpay order creation and signed webhook/replay controls. Merchant activation, tax/GST configuration, refunds and settlement reconciliation still require the real operating account.
3. Mobile UX has been hardened for small screens in the product flows, but controlled device acceptance evidence still requires an executable browser/device environment.
4. Security operations still require production least-privilege verification, API restrictions, production-edge/global rate limiting, monitoring/alerting, security contact and exercised credential rotation.
5. Privacy/employment release still requires operator/legal approval of notice, consent language, terms, retention/deletion, jurisdictional employment/anti-discrimination review and breach procedure.
6. Reliability still requires executed load/capacity, backup/restore, rollback and dependency-failure exercises against the actual runtime environment.
7. Controlled live pilot still requires Firebase authorized-domain configuration, controlled accounts, synthetic full journey, live revocation and audit reconstruction.

## Deployment boundary

Deployment is intentionally **paused** while product design/development/production-readiness gates are being closed. The existing Render deployment is controlled-pilot infrastructure only and is not being advanced to production.

## Release rule

Do not declare unrestricted production readiness until all applicable release-gate items have evidence.

## Engineering continuation — 22 Dec 2026

- Firestore direct reads of employer-owned `requirements` and `calls` now require a current verified employer profile; pending, rejected, and missing profiles fail closed. The institution call-read path continues to require current empanelment.
- Added Firestore Rules regression coverage for direct reads and owner-scoped list queries across pending, rejected, missing, and verified employer states. Validation is deferred until the complete engineering batch is finished.
- Implemented server-enforced versioned assessment rubrics, immutable submission snapshots, candidate-visible 1/3/5 anchors, criterion-level human ratings/evidence, and backend-computed weighted aggregate scores. Reviewer conflict declarations and exact-version published calibration sessions are enforced; candidate accommodation and appeal requests are recorded as restricted cases; super-admin accommodation response recording and independent appeal resolution are implemented, with appeal adjudicators required to differ from the original reviewer. Calibration attendance is self-attested rather than independently verified; accommodation delivery is employer-attested and candidate-confirmed/disputed, with super-admin dispute adjudication implemented; approved retention/deletion remains open.
- Added source-level privileged-route and workload-identity inventory. Effective deployed IAM, runtime service identity, environment-token control, Razorpay provider permissions, and independent human security review remain unverified.
- PR #42 remains open/draft/unmerged. Production deployment and production data/IAM/payment changes remain on HOLD.
- Interview scorecard's former culture-alignment dimension has been replaced with role-specific judgment/evidence use; the borderline recommendation was removed so it cannot be treated as an offer decision. The UI records only human-entered ratings and rationale; it is not a validated psychometric instrument.
- Added a restricted super-admin Assessment Safeguards console for reviewing submitted accommodation/appeal cases and recording reasoned outcomes. Resolutions create candidate-only receipts in the same trusted Firestore transaction; Firestore Rules deny employer/other-candidate/admin client reads and all client writes to the receipt collection. The student portal displays the candidate's own resolution rationale. These source changes are unvalidated pending the final engineering-complete validation phase.
- Added calibration participant self-attendance attestation and super-admin review of every immutable shared-example reference. The trusted backend now blocks assessment review unless the reviewer has attested attendance and every example has an approved quality review for the exact rubric version. Attendance remains self-attested, not independently verified; rework requires a new calibration session.
- Added verified-employer accommodation delivery attestation and candidate confirmation/dispute. Case and candidate receipt update atomically. Candidate-disputed fulfilment can be independently adjudicated by a super admin with a reasoned outcome preserved in the case and candidate-only receipt. Employer attestation is not independent proof; any remediation outcome still requires operational execution.
- Assessment retention/deletion durations remain intentionally unconfigured pending approval by product, privacy/legal and security owners. Automated destructive deletion remains disabled; this is a release-blocking governance dependency.
