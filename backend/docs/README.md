# Backend Documentation

- [Module architecture](module-architecture.md) — module layout and responsibilities, including the [admin audit-log fields](module-architecture.md#admin-audit-log-fields) contract that lists which admin mutations must write an audit entry and the required entry fields.
- [Circuit breaker contract](circuit-breaker-contract.md) — the circuit-breaker contract contributors must follow.
- [2FA setup API contract](two-factor-setup-api.md) — request/response fields for `POST /api/auth/2fa/setup` and `POST /api/auth/2fa/verify-setup`.