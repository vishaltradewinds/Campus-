# Razorpay ambiguous-order reconciliation runbook

**Status:** operational control draft; not evidence of production readiness  
**Applies to:** commercial invoice order creation using `commercialOrderRequests`  
**Environment:** use only the explicitly approved non-production environment until production release is separately authorized

## Purpose

A reservation is persisted with status `creating` before the application calls Razorpay. If the provider accepts an order but the application times out, loses the response, or cannot persist the provider order ID, the reservation intentionally remains `creating`. A repeat request with the same actor and request ID returns `in_progress`; it does not create another provider order.

This is fail-closed duplicate prevention. It also means an ambiguous reservation needs controlled reconciliation.

## Safety rules

1. Do not retry order creation with a new request ID merely to get around an `in_progress` reservation.
2. Do not manually edit Firestore documents, invoice records, request reservations, order indexes, billing events, or campaign charges.
3. Do not infer that an order was not created from a client timeout, missing browser response, or missing local invoice.
4. Do not mark an invoice paid from a dashboard screenshot, email, customer statement, or an unverified webhook payload.
5. Keep the reservation, provider evidence, reconciliation decision, and any corrective action linked by the original actor ID, request ID, invoice ID, and provider order ID where available.
6. Production reconciliation requires a named operator, a second-person approver, an approved change record, and an independently retained evidence packet. No such approval is implied by this document.

## Reconciliation procedure

### 1. Freeze automatic retries

- Preserve the original actor ID, request ID, invoice ID, amount in minor units, currency, creation time, and request payload hash.
- Confirm the request is still in `creating` and has not already been completed.
- Stop automated or operator-initiated attempts to create another order for this business request.
- Record the incident/change reference and the operator who took custody.

### 2. Query the provider using read-only access

Using an approved Razorpay dashboard or provider API credential with the minimum read-only scope:

- Search the provider's order records for the original order-creation attempt using the available time window, amount, currency, receipt/reference metadata, and other provider-supported identifiers.
- Inspect candidate orders individually. Confirm account/environment, amount, currency, creation time, receipt/reference, and current provider status.
- Save provider-generated order details or an API response with retrieval time and environment. Redact secrets and customer-sensitive fields not required for reconciliation.
- If more than one candidate matches, or the evidence is inconclusive, stop and escalate. Do not choose one by guesswork.

### 3. Decide the outcome

**A. Exactly one provider order is conclusively matched**

- Record the provider order ID and evidence in the incident record.
- Have a second authorized reviewer verify the match against the original reservation values.
- Use the authenticated proposal endpoint `POST /api/commercial/razorpay/reconciliation/propose`. The server performs a read-only Razorpay order lookup and checks the exact provider order ID, amount, currency, receipt, invoice note and test/live key environment against the original reservation. Only one proposal is allowed for a reservation; a second candidate is rejected.
- A different authenticated `super_admin` must use `POST /api/commercial/razorpay/reconciliation/approve`. The server performs a fresh read-only provider lookup and requires the evidence hash to match the proposal.
- Approval atomically writes the invoice, provider-order index, completed reservation, billing event, campaign charge (when applicable), and immutable proposal/approval audit events.
- If the evidence does not match, the proposal is missing, or approval fails, leave the reservation unchanged and escalate. Do not patch Firestore manually.

**B. No provider order is found**

- A single negative search is not proof of non-creation. Repeat the read-only search after the provider's documented indexing/consistency interval and check provider request/audit records where available.
- Obtain second-person approval of the negative finding.
- Only after the application has a supported, audited way to resolve the original reservation may a new provider-order attempt be considered. Reuse the original business request identity; never bypass idempotency with a fresh request ID.
- If no supported resolution operation exists, leave the reservation unchanged and escalate to engineering.

**C. Multiple candidates, mismatch, or unclear status**

- Do not issue an invoice or create another order.
- Preserve all candidates and provider evidence.
- Escalate to payments operations and engineering for a documented decision.

### 4. Verify completion

After a supported reconciliation operation:

- Confirm exactly one invoice references the selected provider order ID.
- Confirm the `razorpayOrderIndex` maps that provider order ID to the same invoice.
- Confirm the reservation is `created` and stores the same provider order ID.
- Confirm any campaign charge references the same invoice/order and expected amount/currency.
- Confirm repeated submission of the original request returns the existing result and does not create another provider order.
- Record the before/after state, evidence references, operator, approver, timestamp, and test result.

Payment settlement is separate from order creation. Invoice issuance does not mean the payment was captured. Payment state must be advanced only by a verified, matched provider event; mismatched or unmatched events must remain quarantined.

## Current implementation boundary

The application now supports a **matched-existing-order** reconciliation path with two distinct authenticated `super_admin` accounts. Provider lookup requires the separately configured `RAZORPAY_RECONCILIATION_KEY_ID` and `RAZORPAY_RECONCILIATION_KEY_SECRET`; the code does not fall back to the order-creation credentials and the application sends only an HTTP `GET` for the order lookup. **This does not make a standard Razorpay API key read-only.** Razorpay's standard key documentation describes the key pair as credentials for API access, says keys are universal for the merchant account, and notes that a single-MID account can have only one key set. A separately named environment variable is therefore credential separation in this application, not proof of provider-enforced least privilege. See [Razorpay API Keys](https://github.com/razorpay/markdown-docs/blob/master/payments/dashboard/account-settings/api-keys.md). Before any live use, security must independently assess the credential's actual permissions and compromise impact; if provider-enforced read-only credentials are unavailable, treat the key as a broad-privilege secret and do not describe it as read-only. Live lookups are disabled by default and require `RAZORPAY_RECONCILIATION_ALLOW_LIVE=true` in addition to separate production authorization. Keep that flag unset until the independent security review and explicit release approval. The proposer and approver must be different Firebase UIDs. Each endpoint independently verifies the administrator role from the trusted user record. The caller UID comes only from the server's verified Firebase ID-token middleware; the privileged Firestore reads/writes use the server workload identity, not the caller's client token. This keeps the server-owned reconciliation, invoice, index and audit collections inaccessible to direct client writes. The provider lookup is read-only; the approval endpoint repeats the lookup rather than trusting client-supplied evidence. The accepted evidence is bound to the original reservation by provider order ID, exact amount, currency, receipt, invoice note and test/live key environment. The reservation can have only one pending candidate proposal; multiple candidates require escalation rather than selecting one through this workflow.

This workflow does **not** resolve a negative provider search, multiple candidate orders, an inconclusive provider response, or a provider order whose receipt/notes do not match the original reservation. Those cases remain blocked and must be escalated to engineering/payments operations. The workflow does not mark an invoice paid; settlement remains controlled by the signed, matched webhook path.

The endpoints do not provide a UI or a separate organization-level dual-control enrollment mechanism. Production use still requires confirmation that two separately controlled administrator identities exist, independent security review, evidence-retention controls and explicit release approval. This runbook does **not** authorize direct database edits or manual status transitions.

## Required release evidence

Before production use, attach:

- A tested provider lookup procedure with independently verified credential permissions and documented compromise impact; the application's GET-only behavior must not be mistaken for provider-enforced read-only authorization.
- Independent security review of the two-administrator reconciliation operation, transaction behavior and provider lookup scope.
- Evidence retention/redaction controls and confirmation of two separately controlled administrator identities.
- Tests for matched provider order, unauthorized proposer/approver, self-approval rejection, mismatched evidence, replay and concurrent reconciliation.
- A separately designed and reviewed procedure for negative provider searches and multiple/inconclusive candidates.
- Evidence retention and redaction rules.
- Named operations owner, approver, escalation path, and response-time target.
- Independent security review and explicit production release approval.

Until those items are complete, ambiguous `creating` reservations are an operational escalation requiring engineering intervention; do not improvise a database repair.
