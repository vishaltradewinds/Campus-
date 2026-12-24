# NexusTalent Cost-Control & No-Surprise-Billing Policy

**Status:** CTO cost audit — evidence-backed, account billing state partially unverified  
**Evidence date:** 2026-12-24  
**Repository:** `vishaltradewinds/Campus-`  
**Audited candidate:** `db193491fb953c8a92509a7042a1694c357470cd`  
**Disposition:** ZERO-PAID-SPEND DEFAULT; PRODUCTION HOLD

## 1. Non-negotiable policy

NexusTalent's default approved infrastructure spend is **₹0/month**. This is a guardrail, not a claim that a production-grade always-on service can operate indefinitely at zero cost.

No engineer, automation, deployment workflow, vendor integration, or application feature may:
- attach or link a Cloud Billing account;
- change Firebase Spark to Blaze;
- enable billable Firebase/Google Cloud products or features;
- upgrade Render, Vercel, Neon, or another provider plan;
- create paid compute, database, storage, backup, logging, monitoring, email, SMS, AI, domain, or networking resources;
- enable autoscaling, usage-based overages, paid add-ons, paid previews, or scheduled jobs;
- add or change a payment method, spend limit, subscription, or paid commitment;

unless the owner first approves the provider, resource, maximum monthly INR amount (including applicable taxes/FX), overage behavior, and rollback/disable procedure.

A budget alert is not a spending cap. A provider's free tier is not a promise of uninterrupted service. Where a provider does not enforce a hard monetary cap, the service must remain on a no-billing plan with quota-exhaustion suspension, or remain disabled.

## 2. Current architecture and observed account state

| Component | Verified state | Cost implication / unknown |
|---|---|---|
| Database | App initializes Firebase Firestore; project config points to `quadratic-button-s8gvj` and a named non-default database ID. | Firebase plan, billing-account linkage, database eligibility for free quota, usage, and billing history were not accessible in this audit. |
| Authentication | Firebase Authentication; client creates Google OAuth provider. | No phone/SMS flow was found in the inspected auth entry points. Do not add SMS or upgrade to Identity Platform without approval. |
| AI | README and `.env.example` define deterministic `AI_MODE=fallback` as the zero-external-API default; Gemini and Ollama are optional modes. | Render environment variable names were visible, but values were intentionally not retrieved; the live `AI_MODE` value is therefore not verified. |
| Payments | Razorpay order and webhook integration exists. | Merchant activation, transaction fees, tax, refunds and settlement controls are not verified. Payment processing must remain disabled for live use until commercial approval. |
| Render | Workspace contains two NexusTalent web services, both on Free compute, one instance, Singapore region, auto-deploy off, public ingress. | Two copies of the same repo are provisioned. Free usage is quota-bound; account usage and payment-method/spend-limit state were not available. |
| Render Postgres | No Render Postgres instances were returned. | No Render-hosted PostgreSQL database is currently evidenced. |
| Vercel | Connected Vercel team is on Hobby; its linked Git project list contains `rupaykg-aistudio`, not `Campus-`. | No Vercel project for this NexusTalent repository was verified in the connected team. Do not create one as a workaround. |
| Neon | No Neon project/account usage was inspected as part of this audit. | Neon is not evidenced as the current NexusTalent database. It is an evaluation candidate only, not an approved migration target. |

### Render service inventory

Both services below point to `https://github.com/vishaltradewinds/Campus-`, use Free compute, and have auto-deploy disabled:

- `nexustalent-zero-cost-v2` — `srv-datjr5qd0e5s73cddh9g`
- `nexustalent-zero-cost` — `srv-datjqppsrm7s7390aaj0`

Do not delete, suspend, reconfigure, or redeploy either service as part of this policy change. The duplicate-service cleanup requires a separate owner-approved action after traffic, deployment history, and data dependencies are checked.

## 3. Provider-specific controls

### Firebase / Google Cloud

**Strict ₹0 mode:** Keep the Firebase project on Spark and do not attach a Cloud Billing account. Firebase documents that linking a Cloud Billing account automatically upgrades the project to Blaze. On Spark, when a paid-tier product's free quota is exhausted, that product is shut off for the remainder of the billing cycle rather than generating a usage bill.

Firestore's published free quota is:
- 1 GiB stored data;
- 50,000 document reads/day;
- 20,000 document writes/day;
- 20,000 document deletes/day;
- 10 GiB outbound transfer/month.

Only one Firestore database per project qualifies for the free quota. The application config uses a named database ID rather than `(default)`; verify in the Firebase Console that it is the first and only database eligible for the free allowance before relying on Spark. Do not create another database.

Firestore TTL deletes, point-in-time recovery, backup data, restore operations and clone operations do not include free usage. Keep these disabled in strict ₹0 mode unless individually approved and costed.

If the owner later authorizes Blaze, the project is no longer protected by Spark's quota-exhaustion shutdown behavior. Google Cloud budgets/alerts notify but do not cap usage. Blaze must therefore remain blocked until a documented budget and an independent usage shutoff/operational kill switch are approved. Do not represent budget alerts as a hard cap.

### Firebase Authentication

Keep the existing base Firebase Authentication sign-in methods. Do not enable phone/SMS authentication, Firebase Phone Number Verification, or upgrade to Identity Platform without approval. Phone/SMS authentication is billable and requires a billing account for production SMS; SMS abuse can create variable charges.

### Render

Keep both existing services on Free compute while the controlled staging state is being evaluated. Render documents 750 free instance-hours per workspace per calendar month; when exhausted, free web services are suspended until the next month. Free web services are explicitly not recommended for production.

Render Free web services also consume shared included bandwidth and build-pipeline allowances. If those allowances are exhausted and no payment method is attached, Render documents suspension/disablement behavior; if a payment method is attached, supplementary charges may apply. Confirm payment-method and workspace spend-limit state directly in the billing dashboard before any traffic increase. Do not upgrade compute or workspace plan.

The two duplicate services may split the workspace's free instance-hour allowance and create avoidable build/bandwidth use. Keep auto-deploy off until a single canonical staging service is selected through a separate approved change.

### Vercel

Do not create or upgrade a Vercel NexusTalent project as part of this audit. The connected team is Hobby, but its linked Git project inventory does not include this repository. Hobby usage pauses when included free limits are exceeded; do not assume paid overages are available or authorized. Revisit Vercel only after confirming project ownership/linkage and the exact plan/account.

### Neon / PostgreSQL

Neon Free is a possible later database evaluation, not an automatic migration recommendation. Its current published Free allowance includes 100 CU-hours/project/month, 1 GB storage/project (with a 20 GB account total), and 5 GB public network transfer/project/month. Exceeding compute or egress limits suspends compute/returns HTTP 402 until reset or upgrade; storage limits block growth. This is a bounded-spend behavior but creates availability limits and does not establish production suitability.

Do not provision Neon, create a branch/project, import data, or dual-write. First complete a read-only Firestore data/access/cost inventory and a migration impact analysis. A migration could create new operating costs and operational complexity; it is not justified solely by the existence of PostgreSQL.

### AI and external APIs

Keep deterministic fallback as the default. No hosted model calls, Gemini API usage, embeddings, external AI router, or paid model fallback may occur unless explicitly enabled with a reviewed budget. Ollama is only zero incremental API spend when hosted on hardware already owned and paid for; electricity, hardware, and hosting costs still exist.

### Razorpay

Keep live merchant processing off until merchant activation, published fee schedule, GST/tax treatment, refunds, settlement reconciliation, and finance-owner approval are evidenced. Provider transaction fees are variable costs, not hosting costs, and must be disclosed separately from subscription revenue. Never use live payment credentials for CI or synthetic tests.

## 4. Engineering acceptance requirements

The following are required before any production release:
1. A provider/resource register with owner, environment, plan, region, quota, billing mode, payment-method state, renewal date, and maximum approved INR exposure.
2. Separate Firebase projects for development/staging/production if environments are later approved; no accidental cross-environment usage.
3. A verified Spark/no-billing status for the current Firebase project, or a separately approved Blaze budget and operational stop procedure.
4. Firestore usage monitoring against the documented free quotas; alert at 50%, 70%, and 85% of each relevant quota, and exercise the quota-exhaustion behavior in a safe test project.
5. No client-triggered unbounded listeners, polling loops, fan-out reads, or repeated document writes; every listener/query must be scoped, paginated/limited, and cleaned up. Measure actual read/write counts before production.
6. Explicit rate limits and abuse controls on authentication, AI, payment-order, webhook, and expensive query paths.
7. AI external calls disabled by default and covered by tests asserting fallback makes no network/model request.
8. Render service duplication resolved only after owner approval; auto-deploy remains off until the approved release process is in place.
9. No paid add-ons, scheduled jobs, backups, PITR, analytics exports, SMS, or storage services without a cost review.
10. A monthly owner-reviewed usage and invoice reconciliation, with alerts sent to a controlled owner mailbox.

## 5. Operational kill switches

- **AI:** `AI_MODE=fallback`; remove/disable hosted model credentials when not approved.
- **Payments:** keep Razorpay secrets absent from staging/production until merchant activation is approved; payment endpoints must fail closed when credentials are absent.
- **SMS:** no phone authentication or SMS provider configuration.
- **Paid cloud:** do not attach billing accounts or enable paid products; if an approved paid phase is later introduced, configure provider spend controls before enabling traffic.
- **Traffic:** keep the controlled pilot allowlisted and rate-limited; no public acquisition campaign or bulk imports before quota/load testing.
- **Deployments:** no auto-deploy, paid preview fleet, or scheduled task unless specifically approved.

A kill switch must be tested, not merely documented. The application must fail closed for commercial/payment actions and preserve core data integrity when optional paid services are disabled.

## 6. Decision: database direction

**Current decision: retain Firestore for now, under a strict Spark/no-billing constraint, pending verification of the project's actual billing state and database free-tier eligibility.**

Do not migrate to PostgreSQL/Neon in this cost-control tranche. The current codebase is directly coupled to Firestore in authentication context, real-time data context, trusted server operations, security rules, and tests. A migration would require a deliberate data/schema/API/security cutover and could introduce new provider spend. Re-evaluate only after collecting read/write/listener metrics and comparing a complete cost envelope.

This is not a claim that Firestore is the cheapest at every scale or that Spark is production-grade. It is the least disruptive path to a bounded no-bill pilot, provided the project is actually on Spark and stays within quotas. If the app exceeds free quotas, accept controlled service suspension rather than silently upgrading.

## 7. Unverified items / owner action required

The connected read-only interfaces did not expose Firebase/Google Cloud billing plan, billing-account linkage, historical invoices, payment methods, Render workspace usage/invoice/payment method, or the actual values of service environment variables. Therefore this audit does **not** certify that no bill is currently accruing.

Before the next release gate, the owner must verify in provider dashboards:
- Firebase project `quadratic-button-s8gvj`: Spark vs Blaze, linked billing account, active Firestore database count/which database is free-eligible, Firestore usage, enabled paid features, and billing alerts.
- Render workspace: payment method present/absent, spend limit, current included bandwidth/build pipeline usage, invoice/usage ledger, and whether both NexusTalent services are receiving traffic.
- Vercel: whether any personal/team project outside the connected team is linked to `Campus-` and whether any paid trial/add-on exists.
- Razorpay: merchant account state and transaction fee/tax schedule.

Do not paste secret values, payment-card details, service-account JSON, or API tokens into GitHub or chat. Share only plan names, usage figures, and redacted billing summaries.

## 8. Official pricing and billing references

- Firebase pricing plans and Spark/Blaze behavior: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- Firestore billing, free quota and billable features: https://firebase.google.com/docs/firestore/pricing
- Firebase Authentication and phone/SMS billing: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- Render Free service limits and overage behavior: https://render.com/docs/free
- Render current workspace/compute pricing: https://render.com/pricing
- Vercel plan and usage behavior: https://vercel.com/docs/plans
- Vercel Hobby included limits: https://vercel.com/docs/plans/hobby
- Neon plan quotas and suspension behavior: https://neon.com/docs/introduction/plans

## 9. Release disposition

**No-surprise-billing policy documented; provider billing-state verification remains OPEN. Production remains HOLD.**

A ₹0 architecture can trade availability for spend certainty. If a free quota is exhausted, the affected service may pause. Any move from that model to paid, always-on production infrastructure requires a separate explicit budget approval.


## 10. Follow-up read-only Render usage inspection (24 Dec 2026)

Using the connected Render metrics interface, bandwidth observations were queried from 24 Nov 2026 through the current query time for the two NexusTalent services:
- `nexustalent-zero-cost-v2`: 34 returned bandwidth datapoints totaling approximately **2.509 MB**; latest returned datapoint was 19 Dec 2026 11:00 UTC.
- `nexustalent-zero-cost`: no bandwidth datapoints returned in the queried window.
- HTTP request-count and instance-count series returned no datapoints for either service. Render service event history returned no events on the first page.

These are metrics observations, **not invoices, complete billing usage, or proof of zero cost**. The first service's metric series did not contain data through the query date, and the second service's empty series does not prove the service was never used. Workspace-level build minutes, bandwidth totals, free instance-hour consumption, payment method, spend limit, invoice ledger and any charges remain unverified.

No service was suspended, deleted, reconfigured or redeployed.


## 24 Dec 2026 — Career Evidence query budget update

- Student evidence history and admin review queue now attach realtime listeners only to the first 50 records and load subsequent pages on demand using Firestore document cursors.
- Both queries use deterministic `submittedAt DESC, __name__ DESC` ordering. The checked-in composite indexes are registered in `firebase.json` but have not been deployed to the live project.
- Regression coverage includes multi-page traversal, stable ordering, duplicate-free page boundaries, exhaustion and the admin status filter. The first emulator run identified shared-fixture contamination; the fixture was isolated and the next emulator run is the acceptance check.
- This is a source-level read bound, not measured production usage. Actual reads/writes, free-tier eligibility, linked billing state and invoice history remain unverified. Do not infer zero spend from the page size.


## 24 Dec 2026 — Verified CI boundary

- PR head `48b705827cddb18f34945c36c6975c4d9bb6b40b` passed NexusTalent Production Gate run #1203 (`51560897809`): all 17 substantive stages succeeded, including Firestore/Auth emulator authorization, app build/startup and production-container build/smoke.
- CI success is not a billing statement, live Firebase plan verification, usage measurement, production deployment or SLA certification.
- No live billing settings, payment methods, Firebase indexes, production services or deployment targets were changed.
