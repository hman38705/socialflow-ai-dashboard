# Backend Documentation

- [Docker guide](docker-guide.md) — image build/run, and the [upload directory bootstrap](docker-guide.md#upload-directory-bootstrap) covering `uploads/videos`, `uploads/transcoded` and `uploads/tts` created by `initDirectories()` at startup plus the required writable uploads volume mount for Docker and Kubernetes.
- [Module architecture](module-architecture.md) — module layout and responsibilities, including the [admin audit-log fields](module-architecture.md#admin-audit-log-fields) contract that lists which admin mutations must write an audit entry and the required entry fields.
- [Video upload limits and MIME allowlist](video-upload-limits.md) — the 500 MB cap, the five allowed MIME types, and the 400/202 upload responses.
- [Circuit breaker contract](circuit-breaker-contract.md) — the circuit-breaker contract contributors must follow.
- [Payout idempotency hash contract](payout-idempotency-hash-contract.md) — the `deriveTransactionHash` input fields and payload format, the `stellar-tx-` prefix, the pre-submission `PayoutTransaction` check and retry behaviour, and single vs batch `idempotencyKey` scoping.
- [2FA setup API contract](two-factor-setup-api.md) — request/response fields for `POST /api/auth/2fa/setup` and `POST /api/auth/2fa/verify-setup`.
