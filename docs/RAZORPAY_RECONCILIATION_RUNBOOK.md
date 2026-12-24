# Razorpay order reconciliation runbook

**Status:** engineering procedure; not production authorization.  
**Default commercial posture:** payment creation remains disabled unless explicitly enabled. No provider setting or credential is changed by this procedure.

## Purpose

Recover an invoice reservation left in `creating_order` when the server may have sent a Razorpay order-create request but did not receive or persist the response. The recovery path must attach the already-created provider order to the existing invoice. It must never create a replacement order merely because the first response was lost.

## Preconditions

- The employer is authenticated with the same account that owns the invoice.
- The invoice ID is the original deterministic reservation ID.
- An authorized merchant operator has located the exact order ID in the matching Razorpay merchant account and environment (test or live).
- The order ID and invoice are verified against the same merchant environment. Do not paste credentials, secrets, payment details or customer PII into tickets or chat.
- If the exact order cannot be identified, stop. Do not retry order creation and do not manufacture a replacement request ID.

## Recovery procedure

1. Retrieve the existing invoice ID from the failed order attempt or application audit.
2. In the Razorpay merchant dashboard, select the same account and test/live mode used by the application. Locate the order using the unique receipt (the invoice ID, truncated to the provider's 40-character receipt limit) and confirm the order ID.
3. Independently confirm that the order is for the expected amount/currency and belongs to the expected campaign/employer. The API performs the authoritative matching of receipt, `invoiceId`, `ownerUid`, `campaignId`, amount and currency notes.
4. While authenticated as the invoice-owning employer, call `POST /api/commercial/razorpay/reconcile` with the original `invoiceId` and exact `orderId`.
5. The server performs `GET /v1/orders/:id` only, then transactionally links the matching provider order to the existing invoice and records an immutable reconciliation event. A repeated call for the same order is idempotent.
6. If the order is already bound to a different order ID, the reservation is not in `creating_order`, the owner does not match, or any provider field differs, stop and escalate for manual ledger review. Do not overwrite the existing binding.
7. If the provider order status is `paid`, wait for/inspect the signed payment webhook evidence. The reconciliation endpoint deliberately does not mark the invoice paid; payment-level evidence remains authoritative for that transition.

## Failure handling

- Provider lookup timeout, non-2xx response, or missing credentials: reservation remains unchanged. Retry only the read-only lookup after checking environment and provider availability.
- Provider 404: this is not proof that no order was created unless the exact merchant account, mode and order ID are confirmed. Do not reset the reservation or create another order based only on a 404.
- No exact order ID available: stop; reconcile through merchant records and manual finance review. The application does not assume an undocumented receipt-search API.
- Multiple candidate provider orders, amount/currency mismatch, receipt/notes mismatch, or conflicting invoice binding: freeze the case for manual finance/security review; do not auto-select or mutate.
- A provider order marked paid without a corresponding valid webhook: preserve the invoice as issued and investigate webhook delivery/replay. Do not manually set paid from the order snapshot.

## Audit and release controls

- Reconciliation is owner-authenticated, rate-limited and read-only at the provider.
- The Firestore transaction rechecks employer role, invoice ownership, reservation state and binding before writing.
- No refunds, captures, cancellations, settlements or chargebacks are performed by this workflow.
- No tests/build/emulator/browser/deployment validation is claimed until the owner authorizes the deferred test phase.
- Production remains HOLD. Real payment processing, merchant activation and any paid service use require separate explicit approval.
