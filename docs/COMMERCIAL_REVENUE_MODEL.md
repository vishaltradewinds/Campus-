# NexusTalent Commercial Revenue Model

## Purpose

The commercial layer monetizes the recruitment operating system without charging students for core access or weakening candidate consent and matching integrity.

## Revenue lanes

1. Employer subscriptions — Free, Pro and Enterprise tiers with entitlements and usage limits.
2. Hiring campaign fees — scaled campaign pricing based on institutions and vacancies.
3. Success fees — percentage of first-year compensation when a candidate reaches the `joined` outcome.
4. Institution SaaS — Free, Pro and Enterprise placement/verification/analytics tiers.
5. Enterprise/API and workforce intelligence — later expansion using the same entitlement model.

## Commercial domain

The repository defines explicit records for `commercialAccounts`, `subscriptions`, `campaignCharges`, `successFees`, `invoices`, and `billingEvents`. These remain separate from recruitment state.

## Deterministic pricing

`src/lib/commercial.ts` contains launch pricing and quote functions. Monetary values are integer minor units; success fees use basis points.

## Payment-provider integration

Razorpay is the initial provider adapter. The trusted server:
- calculates the campaign quote server-side;
- creates the provider order server-side;
- records an immutable invoice/billing event;
- never accepts a client-supplied paid/settled flag;
- validates webhook HMAC before processing;
- uses the provider event identifier for replay protection;
- updates invoice state only from trusted webhook events;
- records each provider event idempotently and prevents stale failure events from downgrading a captured invoice or late capture events from erasing a recorded refund.

Razorpay API keys and webhook secrets are server-only. The provider integration follows Razorpay's published security guidance to keep API secrets out of source control and validate webhook HMAC.

## Success-fee accounting controls

Success fees are calculated only after the employer's specific offer has been accepted by the candidate and the authorized employer or institution confirms the joined outcome. The compensation source is the accepted offer record, not the campaign's indicative salary range.

All stored INR monetary values use paise (integer minor units). For compensation expressed in lakh per annum:

- First-year compensation in paise = accepted offer LPA × 10,000,000.
- Success fee in paise = first-year compensation paise × 500 / 10,000 (5%).
- Example: ₹10 LPA = 100,000,000 paise; the 5% success fee is 5,000,000 paise (₹50,000).

A join is rejected unless the opportunity references a matching accepted offer. Existing success-fee records that do not match the accepted offer and canonical paise fields are not silently overwritten; the workflow fails closed and requires finance reconciliation. Historical financial records require a separately authorized, evidence-backed reconciliation—this code change does not rewrite production records.

## Tax, refunds and reconciliation

The software now has the accounting event boundary, but production financial operation still requires:
- verified Razorpay merchant activation;
- GST/tax invoice configuration approved for the operating entity;
- refund policy and authorized refund workflow;
- settlement-to-invoice reconciliation;
- finance-owner approval and test evidence.

These cannot be truthfully marked complete without the actual merchant account and operating-entity decisions.

## Security boundary

Commercial Firestore collections are server-owned. Browser clients cannot create, modify or delete invoices, charges, subscriptions, success fees or billing events.

No paid plan can bypass candidate consent, authorization, privacy, or AI safety controls.
