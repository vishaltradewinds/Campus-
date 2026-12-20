# NexusTalent Production Release Gate

Status: **Controlled-pilot release gate**
Repository: vishaltradewinds/Campus-

## Latest verified standalone checkpoint — 22 November 2026

Candidate `a69fec4c6ec400cd5dccd2f361f6a2a888d664c5` passed [CI](https://github.com/vishaltradewinds/Campus-/actions/runs/45040783986), [production gate](https://github.com/vishaltradewinds/Campus-/actions/runs/45040784007), [authenticated acceptance](https://github.com/vishaltradewinds/Campus-/actions/runs/45040784015) and [staging smoke](https://github.com/vishaltradewinds/Campus-/actions/runs/45040784029). Real PostgreSQL browser acceptance exercised the actual compiled standalone UI and shared stakeholder APIs, including the bounded 18-connection profile (17 restricted runtime roles, excluding synthetic owner preparation). The later hosting consolidation candidate `7a301aa` is under verification.

The standalone build is explicitly test-only, with no production server startup mode, source inventory attestation, live Neon runtime provisioning, or recovery/admin authorization. Its browser artifact fingerprint now binds the exact compiled files to an observed checkout SHA; legacy public assets are excluded. Local workstation build of b7fd844b4ad7740a666e7526cca88089352022c7 succeeded: 4 files, 506560 total bytes, JS 119.12 kB gzip, CSS 10.72 kB gzip; artifact digest 376bf903cd512dcd208261ee9180cc06f2c08fda8ec2903e38f5eedafdfeb8a2; temporary build removed after verification. The independent Vite bundle rejected legacy identity imports by construction. This evidence applies only to that exact checkout and local dependency installation, not a reproducibility claim. It is not a deployable release. Both Render services have automatic deployment and PR previews disabled; V2 is the canonical intended single host, V1 retirement remains blocked by incomplete dependency evidence. No real migration, paid upgrade, merchant activation or deployment has occurred. Neon remains the intended single authoritative target after cutover. **Production HOLD.**

## 22 November 2026 superseding operational checkpoint (historical)

Draft PR #39 is the active successor; #38 is a recovery reference only. Candidate 889566be4dc84f3552ba9190a0d0cadf7a4a8d9e passed CI, production gate and authenticated emulator acceptance; public staging health was not yet confirmed at inspection. Neither service runs this candidate.

Read-only inspection verified active GitHub ruleset 27711971 (one independent approval, four required checks, dismiss stale reviews, no deletion or force push). Both existing Render free services still track main with auto-deploy enabled and run 887b287b1e4f8e1ba9c763076198d0f1bd5e5e15. No merge or deployment; no configuration change. The November 20 checkpoint below is historical.

Hosting release-control preflight: use the approved inventory and live-deploy metadata from both known services; run node scripts/check-hosting-release.mjs against sanitized offline JSON. Require complete inventory, explicit autoDeploy=no and autoDeployTrigger=off, disabled PR previews, canonical repository and main branch, and valid live rollback references. The checker never calls Render, changes settings, or authorizes deployment. Do not mark hosting evidence verified until settings are independently inspected; do not infer a candidate deployment from public liveness.

Keep V2 as the proposed single controlled-pilot target; retain V1 unchanged pending consumer/rollback review. Disable auto-deploy on both via operator settings before any merge; do not delete services or deploy until authorized. Firebase identity, historical data reconciliation, provider reliability and institutional pilot remain gates.

## Release rule

NexusTalent must not be called production-ready merely because the application builds or is deployed. Release requires every applicable gate below to have evidence.

## Current evidence checkpoint — 2026-11-20

This checkpoint supersedes the October execution queue below. Current engineering PR is **#38**, not #22. Last fully green branch SHA at this checkpoint: `2c393091caf267c7530908d48f07fffb4dfc6dc0`. [CI](https://github.com/vishaltradewinds/Campus-/actions/runs/44702747316), [production gate](https://github.com/vishaltradewinds/Campus-/actions/runs/44702747287), [authenticated acceptance](https://github.com/vishaltradewinds/Campus-/actions/runs/44702747295), [staging smoke](https://github.com/vishaltradewinds/Campus-/actions/runs/44702747324).

- Verified laboratory scope: four synthetic Auth identities, three stakeholder browser roles and 12 mobile width/role checks; authenticated demand-to-joining flow; invitation-bound and revocable consent; reviewed academic correction with historical outcome retained; payment creation held; recovery of 37 documents in 14 collections with exact hashes; dependency failure rejection; local version rollback; offline six-collection reconciliation with zero blockers and one retained stale projection (read denied in test).
- The reconciliation does not inspect production data. The load smoke does not establish cloud capacity. Rollback and recovery are local emulator evidence, not Render/Firestore cloud RPO/RTO.
- Read-only GitHub observation: main `887b287b1e4f8e1ba9c763076198d0f1bd5e5e15` reports unprotected; ruleset list empty; PR #38 is draft, mergeable and has no submitted reviews. No governance or hosting mutations were performed. Prior Render inventory reported two services auto-deploying main; verify controls before any merge.
- Subsequent release-evidence tooling validates exact SHA workflow results, independent review, branch governance and external evidence references; it is not authorization or a claim of verified external evidence.
- Live pilot, least-privilege Firebase/IAM, historical data, provider backup/rollback, capacity/monitoring, privacy/legal approval and commercial activation remain gated. **TRL 4; production HOLD.**

## Gate 1 — Product
- [x] Three-sided operating model implemented.
- [x] Employer demand/campaign workflow implemented.
- [x] Institution response/activation workflow implemented.
- [x] Student opportunity/consent model implemented.
- [x] Recruitment state model implemented.
- [x] Candidate projection/minimization implemented.
- [x] Product acceptance tests cover every canonical transition.
- [x] Career Passport evidence submission, review, rejection, expiry/reverification, dispute/correction workflow is implemented end-to-end; authority matrix is documented.
- [x] Deterministic commercial plans/quotes and server-owned billing records are implemented; Razorpay order/webhook integration is implemented.
- [ ] Merchant activation, tax/GST invoice configuration, refund policy and settlement reconciliation are approved and exercised.
- [ ] Mobile UX acceptance pass completed.

## Gate 2 — Security
- [x] Firestore role/ownership rules exist.
- [x] Candidate projections are server-controlled.
- [x] Recruitment workflow collections are server-owned; browser writes cannot bypass trusted transitions.
- [x] Candidate projection reads are consent-gated so revocation blocks future access.
- [x] Sensitive workflow mutations are server-authorized.
- [x] Audit events are created for sensitive transitions.
- [x] AI is bounded as decision support.
- [ ] Production least-privilege credentials verified.
- [ ] API key restrictions verified.
- [ ] Global rate-limit strategy selected for scale.
- [ ] Monitoring/alerting and security contact operational.
- [ ] Incident/credential-rotation runbook tested.

## Gate 3 — Privacy & employment safeguards
- [x] Consent scopes are represented.
- [x] Data minimization is represented.
- [x] AI hiring safeguards documented.
- [ ] Production privacy notice approved.
- [ ] Retention/deletion schedule approved.
- [ ] Candidate/employer/institution terms approved.
- [ ] Employment/anti-discrimination review completed for deployment jurisdictions.
- [ ] Breach/incident notification procedure approved.

## Gate 4 — Evidence & verification
- [x] Authority for each Career Passport claim type documented in the authority matrix.
- [x] Verification lifecycle implemented.
- [x] Evidence lineage can be reconstructed from immutable records.
- [x] Expiry/reverification policy implemented at the evidence state boundary.
- [x] Dispute/correction process implemented.

## Gate 5 — Reliability
- [x] CI typecheck/unit/build gates exist.
- [x] Firebase emulator authorization tests exist.
- [x] Production server smoke test exists.
- [x] Production container smoke test exists.
- [ ] Load/capacity test completed.
- [ ] Backup/restore test completed.
- [ ] Rollback test completed.
- [ ] Dependency failure behavior tested.

## Gate 6 — Live controlled pilot
- [ ] Google/Firebase authentication works on the live hostname.
- [ ] Controlled employer account verified.
- [ ] Controlled institution account verified.
- [ ] Controlled student account verified.
- [ ] Requirement -> campaign -> call -> consent -> assessment -> offer -> joining flow completed.
- [ ] Consent revocation tested live.
- [ ] Audit reconstruction completed from live test data.
- [ ] No real candidate PII used until the pilot gate is approved.

## Gate 7 — Production operations
- [ ] Production hosting selected.
- [ ] Secrets/quotas configured outside source.
- [ ] Monitoring and alerting active.
- [ ] Support ownership established.
- [ ] SLOs/availability expectations documented.
- [ ] Incident response exercised.
- [ ] Release/rollback runbook approved.

## Evidence state — 2026-10-17

### Verified automatically and by read-only live checks

- Approved main baseline remains `14a5ae854c3abed4dde891f91cc54c28ca87e19c`. PR #22 remains open and unmerged; current candidate head at the start of this evidence update is `cc582332831cd4379adf151605abd05df7bd106f`.
- Current-head PR checks previously passed: CI #278 (https://github.com/vishaltradewinds/Campus-/actions/runs/38879244419), Production Gate #252 (https://github.com/vishaltradewinds/Campus-/actions/runs/38879244608), and Live Staging Smoke #10 (https://github.com/vishaltradewinds/Campus-/actions/runs/38879244325). These checks predate this documentation-only update; verify the new head's checks before considering the PR ready.
- Production Gate #252 validates the built candidate app's `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, and HTTPS-only `Strict-Transport-Security: max-age=31536000`. Candidate-runtime assertions are not proof that the live host serves this candidate.
- Desktop Commander workstation `DESKTOP-AGPFFLB` was reachable at 2026-10-17 09:47 UTC. Read-only HTTP requests were run from that workstation:
  - Render root `https://nexustalent-zero-cost-v2.onrender.com/`: HTTP 200; `Last-Modified: Fri, 09 Oct 2026 07:02:10 GMT`. No `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, HSTS, or CSP was observed in the response.
  - Render `/api/health`: HTTP 200, body `{"status":"ok","timestamp":"2026-10-17T09:07:11.131Z"}`. No baseline security headers were observed.
  - Vercel alias `https://campus-coral-one.vercel.app/`: HTTP 200, HSTS present (`max-age=63072000; includeSubDomains; preload`), but `X-Content-Type-Options`, `Referrer-Policy`, and `X-Frame-Options` were not present in that response. `Age: 9` and a recent `Last-Modified` were observed; served source SHA and alias-to-deployment mapping remain unverified.
  - PR preview `https://campus-git-security-baseline-response-headers-rupay-kg.vercel.app/`: HTTP 302 to Vercel SSO. This response is the SSO layer, not the candidate app. No SSO or deployment-protection bypass was attempted.
- Render service `nexustalent-zero-cost-v2` remains Free, auto-deploys `main`, and its recorded deployment `dep-db492n942hec73ca1p5g` uses main SHA `14a5ae854c3abed4dde891f91cc54c28ca87e19c`. PR #22 has not been proven live on this service. The queried Render event list, warning/error logs, 5xx request logs, and HTTP metrics returned no entries; empty query results do not prove continuous uptime.
- Vercel team `RupayKG` remains on Hobby and its connected Git deployment context exposes only `rupaykg-aistudio`. Historical `campus` project detail and deployment inventory remain inaccessible through the connected team context (404 and 403 respectively). Do not create a duplicate project, change billing/plan, bypass SSO, or promote an unverified deployment.
- PR #22 has no independent submitted reviews or inline review threads. GitHub's main branch metadata reports `protected: false`; an authorized repository administrator must review and establish appropriate branch protection and required checks. No suitable independent reviewer identity has been established through the available authorized interface.
- A workstation-only temporary clone was checked out at the exact PR head. `npm ci` with npm 10.9.4 succeeded and reported zero vulnerabilities; after installing the same Firestore rules test harness used by CI, TypeScript checking passed and the local unit suite passed 39/39 tests, including the three security-header tests. The Windows production build did not complete because the install omitted the platform-specific optional package `@rollup/rollup-win32-x64-msvc`; the configured GitHub Linux CI and Production Gate build steps passed on this PR candidate. No repository lockfile was changed. Treat the local Windows build result as an environment/package-resolution limitation, not as a passing local build or a CI failure.

### Evidence rule

Unchecked gates are not to be converted to [x] merely because implementation exists. A gate closes only when its corresponding real-world evidence is produced and attributable to the release candidate.

## Final decision

**Current classification: CONTROLLED PILOT / STAGING — PRODUCTION CERTIFICATION OFF.**

A production declaration requires all blocking unchecked gates to be closed with evidence. This gate is intentionally stricter than a successful deployment.

## Execution queue — updated 2026-10-17

1. **PR #22 review and candidate validation:** obtain independent human review. Then use an authorized Vercel session or an approved staging route to test the candidate's live headers and login, OAuth/popups, assets, and core workflows. Do not bypass SSO.
2. **Branch governance:** an authorized repository administrator should enable appropriate main-branch protection and require verified CI/Production Gate checks. Confirm the exact check names before enforcing rules; do not self-approve.
3. **Hosting access:** resolve Vercel project/deployment access through the authorized account, establish the exact deployed SHA and alias mapping, and select compliant commercial hosting before production use. Do not change billing/plan or create a duplicate project without explicit authorization.
4. **Live pilot:** once access is approved, execute the controlled employer/institution/student workflow using approved synthetic accounts only.
5. **Reliability:** perform load/capacity, backup/restore, rollback, and dependency-failure exercises and attach attributable results.
6. **Security operations:** verify production credentials, API restrictions, rate limiting, monitoring, security contact, and credential-rotation procedure.
7. **Privacy/employment:** obtain attributable approvals for notice, retention/deletion, terms, employment safeguards, and incident notification.
8. **Operational ownership:** record support owner, SLO expectations, incident response owner, and release/rollback owner.
9. **Final certification:** change the release classification only after all applicable blocking checkboxes have evidence.

### Current blockers

- PR #22 has no independent human review; authorized preview/browser validation is still blocked by Vercel SSO.
- Live staging and the accessible Vercel alias do not yet demonstrate the full baseline security-header set on the current candidate.
- Main reports `protected: false`; appropriate branch protection/required checks need authorized admin action.
- Vercel project/deployment access and exact production alias-to-SHA mapping remain unresolved. The connected team is Hobby; no plan/billing mutation or duplicate project was created.
- Commercial hosting, privacy/employment, security-operations, reliability, live-pilot, and operational ownership gates remain unchecked pending attributable evidence and approvals.


## Shakti Standards evidence reconciliation — 2026-10-24 11:56 UTC

This section supplements, rather than erases, the historical evidence above. It records the latest read-only verification batch. It does not authorize release.

### Current source and hosting evidence

- Current main baseline remains `887b287b1e4f8e1ba9c763076198d0f1bd5e5e15`.
- Render service `nexustalent-zero-cost-v2` remains on the Free plan, follows `main`, has auto-deploy enabled, one configured instance, and uses `/api/health` as its health path. No service, environment, billing, or deployment settings were changed in this batch.
- The latest Render deployment record retrieved is `dep-dbc6mr8473hc73a2v8mg`, status `live`, for commit `887b287b1e4f8e1ba9c763076198d0f1bd5e5e15`; its deployment completed 2026-10-21 07:37:12 UTC. A later `updatedAt` value is metadata, not proof of a new deployment.
- Vercel production alias mapping and project/deployment inspection remain unverified through the connected team context because access returned 403 for team scope. Do not bypass deployment protection or create a duplicate project. Obtain authorized access through the project/team owner.

### Rate-limiting candidate evidence

- PR #32 head: `18ae97a5da2368a82e0d2fb0b35c9044f7a21c04`.
- Production Gate #507 passed all 17 quality-gate steps: https://github.com/vishaltradewinds/Campus-/actions/runs/40091188692.
- The implementation in `server/inMemoryRateLimiter.ts` is a bounded process-local fixed-window limiter. It is defence-in-depth, not distributed enforcement. It fails closed at capacity, but each process maintains independent counters.
- The server currently defaults `TRUST_PROXY_HOPS` to `1`; the actual ingress chain and resulting client-IP attribution have not been independently verified. Do not treat the default as proven correct.
- The existing Render workspace query found no Key Value instances. No shared store was provisioned because this requires an approved architecture/resource decision and may incur cost.
- PR #31 dependency remediation, PR #25 HSTS, and PR #32 rate limiting have no independent human review submissions recorded in the latest review checks. Automated gates are not substitutes for review or authorization.

### Release blockers still open

- Independent human review and authorized decisions for the relevant PRs.
- Re-run dependent checks and the release gate after the authorized dependency remediation reaches `main`; preserve prior failed results until a new run passes.
- Approved distributed rate-limit strategy and verified trusted proxy configuration.
- Authorized Vercel access and exact production alias-to-commit mapping.
- Live authenticated employer/institution/student journeys and consent revocation using approved synthetic accounts.
- Privacy/employment approvals, production credentials and API restrictions, monitoring/alerting, security contact, incident and credential-rotation procedures.
- Load/capacity, backup/restore, rollback, dependency-failure testing, support ownership, SLOs, and release/rollback runbook approval.
- Merchant activation, tax/GST invoice configuration, refunds and settlement reconciliation, and mobile UX acceptance.

### Decision

**CONTROLLED PILOT / STAGING ONLY — PRODUCTION CERTIFICATION OFF.** No pull request was merged, no production deployment was promoted, no billing/plan or secret was changed, no protection was bypassed, and no infrastructure was provisioned in this evidence batch. Close each gate only when attributable evidence and required approvals exist.
