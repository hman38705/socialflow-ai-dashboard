# 2FA Setup API Contract

Field names below are identical to the TypeScript interfaces used by
`src/components/auth/TwoFactorSetup.tsx` (`SetupData` and the `verifySetupCode`
return type).

## `POST /api/auth/2fa/setup`

Initiates two-factor authentication setup for the authenticated user. No request
body is required.

### Response

| Field | Type | Description |
| --- | --- | --- |
| `secret` | `string` | Base32 TOTP secret for manual entry into an authenticator app. |
| `qrCodeDataUrl` | `string` | Data URL (`data:image/png;base64,...`) of the QR code encoding the otpauth URI. |
| `recoveryCodes` | `string[]` | One-time recovery codes to show the user after setup is confirmed. |

```ts
interface SetupData {
  secret: string;
  qrCodeDataUrl: string;
  recoveryCodes: string[];
}
```

## `POST /api/auth/2fa/verify-setup`

Confirms setup by verifying a TOTP code generated from the secret returned by
`POST /api/auth/2fa/setup`.

### Request body

| Field | Type | Description |
| --- | --- | --- |
| `code` | `string` | 6-digit TOTP code from the authenticator app. |

```ts
{ code: string }
```

### Response

| Field | Type | Description |
| --- | --- | --- |
| `recoveryCodes` | `string[]` | Recovery codes for the now-enabled 2FA enrollment. |

```ts
{ recoveryCodes: string[] }
```

## Errors

Both endpoints return a non-2xx status with a JSON body containing a `message`
field. Clients display this `message` directly to the user, falling back to a
generic message when it is absent.

```ts
{ message: string }
```
