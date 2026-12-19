# Payout Idempotency Hash Contract

`backend/src/jobs/payoutJob.ts` derives a deterministic transaction hash for every
Stellar/crypto payout **before** submission, so a retried job can detect that the
payout was already submitted and skip it instead of paying the recipient twice.

---

## Hash input fields

`deriveTransactionHash` takes exactly five fields:

| Field | Source | Notes |
|-------|--------|-------|
| `jobId` | `idempotencyKey` passed to `executePayout` | BullMQ job id for single payouts, batch job id for batches |
| `groupId` | `PayoutJobData.groupId` | Payout group the entry belongs to |
| `recipient` | `PayoutJobData.recipient` | Destination wallet/address |
| `amount` | `PayoutJobData.amount` | Numeric payout amount |
| `currency` | `PayoutJobData.currency` | Currency code |

### Payload format

The five fields are joined with `|` in the order above and hashed with SHA-256:

```
payload = `${jobId}|${groupId}|${recipient}|${amount}|${currency}`
hash    = `stellar-tx-${sha256(payload).hex}`
```

The `stellar-tx-` prefix namespaces the derived value so it can never be confused
with a real Horizon transaction hash. The hash is only computed for
`recipientType` of `crypto` or `wallet`; other recipient types skip the
idempotency path entirely.

---

## Pre-submission `PayoutTransaction` check

Inside the distributed lock (`payout:${groupId}:${idempotencyKey}`), before any
transfer is initiated:

1. The hash is derived from the five fields above.
2. `prisma.payoutTransaction.findUnique({ where: { transactionHash } })` is run.
3. **If a row exists** — the payout is a duplicate. Submission is skipped, the
   result is returned with `skipped: true`, and the existing transaction id is
   logged. No new `PayoutTransaction` row is created.
4. **If no row exists** — a `PayoutTransaction` row is created with
   `status: 'pending'` and the derived `transactionHash` *before* the transfer is
   submitted. After submission succeeds the row is updated to
   `status: 'confirmed'` with `confirmedAt`.

Because the row is written before submission, a crash or retry between
submission and confirmation still finds the hash on the next attempt and skips
re-submission.

### Retry behaviour

- A retried job re-derives the same hash (all five inputs are stable for a given
  job) and hits the existing `PayoutTransaction` row, so it is skipped rather
  than re-submitted.
- Failures are persisted to `PayoutFailure` (jobId, groupId, recipient, amount,
  currency, reason) and the error is re-thrown so BullMQ can retry.
- In a batch, failed entries are re-enqueued individually as `process-payout`
  jobs so each gets its own retry budget; the batch job then throws.

---

## `idempotencyKey` scoping: single payouts vs batches

| Path | `idempotencyKey` | Effect |
|------|------------------|--------|
| Single payout (`processPayoutJob`) | `job.id` of the BullMQ job | Hash and lock are scoped to that one job; a retry of the same job collides with its own earlier hash |
| Batch payout (`processBatchPayoutJob`) | `job.id` of the **batch** job, shared by every entry | Identical entries within a batch — or entries already paid by an earlier attempt of the same batch job — produce the same hash and are skipped |

For batches the per-entry `transactionId` in the results is `${batchKey}-${i}`
(index-scoped), but the hash itself is keyed on the batch job id, so two entries
with the same `groupId`/`recipient`/`amount`/`currency` in one batch collide by
design and only the first is paid.
