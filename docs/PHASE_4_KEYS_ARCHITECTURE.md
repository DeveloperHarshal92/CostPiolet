# CostPiolet — Phase 4: Provider Keys & CostPiolet Keys Management Architecture & Threat Model

> **Status:** Read-Only Architecture & Threat Model Specification (Awaiting Owner Review & Approval)  
> **Date:** December 7, 2026  
> **Scope:** Phase 4 — Provider Keys (`openai`, `gemini`, `mistral`), CostPiolet API Keys (`cp_...`), and Gateway Authentication Middleware  
> **Non-Goals:** No application code, Prisma schema edits, migrations, or configuration changes are included in this task.

---

## 1. Executive Summary

Phase 4 establishes the two credential planes required before Phase 5 (LLM Gateway & Routing) can execute:

1. **Provider Keys (`provider_keys`):** User-owned upstream LLM credentials for **OpenAI**, **Gemini**, and **Mistral**, encrypted at rest using AES-256-GCM (`ENCRYPTION_KEY`), masked on all reads, tested safely against hardcoded provider endpoints (zero user-supplied URLs), ordered by priority (`1..3`), and isolated per user.
2. **CostPiolet API Keys (`api_keys`):** Application-facing gateway credentials generated with >= 256 bits of CSPRNG entropy, prefixed with `cp_`, hashed with `SHA-256(KEY_HASH_PEPPER + rawKey)`, displayed in full **once** at creation/regeneration, revocable immediately without deleting audit history, and authenticated via a dedicated `apiKeyAuth` middleware that stays strictly separated from Dashboard JWTs.

All 5 document conflicts across `PRD.md`, `ARCHITECTURE.md`, `DATABASE.md`, `API.md`, and `IMPLEMENTATION_PLAN.md` v1.4 are analyzed in **Section 10**, with explicit owner decisions surfaced in **Section 13** prior to Phase 4 implementation.

---

## 2. Existing Architecture Assessment

Inspection of the current repository confirms the following verified baseline after Phase 3 and its security remediation:

| Component | Verified Current State | Source File |
|---|---|---|
| **Modular Monolith** | `auth`, `users`, and `health` modules registered in `registerRoutes()`; no `provider-keys`, `api-keys`, or `gateway` modules exist yet | `apps/api/src/routes/index.ts` |
| **Dashboard JWT Auth** | `requireAuth` validates `HS256` JWTs (`req.user = { id }`) and explicitly rejects Bearer tokens starting with `cp_` (`401 UNAUTHORIZED`) | `apps/api/src/middleware/auth.ts` |
| **AES-256-GCM Encryption** | `encrypt()` / `decrypt()` use `iv:authTag:ciphertext` (12-byte random IV, hex-encoded) via `getEncryptionKey()` (32 UTF-8 bytes or 64 hex chars) | `apps/api/src/lib/encryption.ts` |
| **API Key Hashing** | `hashApiKey(rawKey)` already computes `SHA-256(env.KEY_HASH_PEPPER + rawKey)` as lowercase hex | `apps/api/src/lib/hashing.ts` |
| **Environment Validation** | `envSchema` validates `ENCRYPTION_KEY` (exact 32 UTF-8 bytes / 64 hex), `KEY_HASH_PEPPER` (trimmed, >= 16 chars), `JWT_SECRET` (trimmed, >= 32 chars), and file-backed `/run/secrets/` + `secrets/*.txt` loading | `apps/api/src/config/env.ts` |
| **Structured Logging** | Pino redacts `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`, `*.key_encrypted`, `*.key_hash`, `*.token_hash`, `*.password*`, etc. (`*.api_key` / `key` / `key_masked` are **not yet** in redact paths) | `apps/api/src/lib/logger.ts` |
| **Error Contract** | `ApiError` + `ApiErrorCodeSchema` already define `INVALID_REQUEST` (400), `UNAUTHORIZED` (401), `INVALID_API_KEY` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `INTERNAL_ERROR` (500) | `packages/shared/src/schemas/common.ts`, `apps/api/src/lib/errors.ts` |
| **Shared Contracts** | `packages/shared/src/` exports `common` and `auth` schemas/types only; `providers.ts` and `keys.ts` do not exist yet | `packages/shared/src/index.ts` |

---

## 3. Database Assessment

Direct inspection of `apps/api/prisma/schema.prisma` and `apps/api/prisma/migrations/20261104000000_init/migration.sql` confirms both `provider_keys` and `api_keys` tables already exist in PostgreSQL.

### 3.1 `provider_keys` Table (Current State)

| Column | Prisma / SQL Type | Nullable | Default | Constraints & Notes |
|---|---|---|---|---|
| `id` | `UUID` | No | `gen_random_uuid()` | Primary Key (`provider_keys_pkey`) |
| `user_id` | `UUID` | No | — | FK -> `users(id)` `ON DELETE CASCADE` |
| `provider` | `VARCHAR(20)` | No | — | `CHECK ("provider" IN ('openai', 'gemini', 'mistral'))` |
| `key_encrypted` | `TEXT` | No | — | AES-256-GCM payload (`iv:authTag:ciphertext`) |
| `priority` | `SMALLINT` | No | `1` | `CHECK ("priority" >= 1 AND "priority" <= 3)` |
| `is_active` | `BOOLEAN` | No | `true` | Soft enable/disable flag |
| `last_tested_at` | `TIMESTAMPTZ(6)` | Yes | `NULL` | Updated on `POST /providers/:id/test` |
| `last_test_status` | `VARCHAR(20)` | Yes | `NULL` | `'ok'`, `'failed'`, or `NULL` (app-validated; no DB `CHECK` currently) |
| `created_at` | `TIMESTAMPTZ(6)` | No | `now()` | — |
| `updated_at` | `TIMESTAMPTZ(6)` | No | `now()` | Managed by Prisma `@updatedAt` |

- **Unique Constraints:** `UNIQUE ("user_id", "provider")` (`provider_keys_user_id_provider_key`) — enforces at most one key per provider per user.
- **Indexes:** `INDEX ("user_id", "priority")` (`provider_keys_user_id_priority_idx`) — note this is **non-unique**; duplicate priorities per user are not currently blocked at the DB level.

### 3.2 `api_keys` Table (Current State)

| Column | Prisma / SQL Type | Nullable | Default | Constraints & Notes |
|---|---|---|---|---|
| `id` | `UUID` | No | `gen_random_uuid()` | Primary Key (`api_keys_pkey`) |
| `user_id` | `UUID` | No | — | FK -> `users(id)` `ON DELETE CASCADE` |
| `name` | `VARCHAR(100)` | No | — | User-friendly key label |
| `key_hash` | `VARCHAR(128)` | No | — | `UNIQUE` (`api_keys_key_hash_key`); stores 64-char hex `SHA-256` digest |
| `key_prefix` | `VARCHAR(12)` | No | — | Max 12 chars; displays truncated key identifier |
| `daily_token_quota` | `INTEGER` | No | `10000` | `CHECK ("daily_token_quota" > 0)` |
| `cache_enabled` | `BOOLEAN` | No | `true` | Semantic cache toggle |
| `cache_threshold` | `REAL` | No | `0.92` | `CHECK ("cache_threshold" >= 0.80 AND "cache_threshold" <= 0.99)` |
| `is_active` | `BOOLEAN` | No | `true` | `false` = revoked immediately |
| `created_at` | `TIMESTAMPTZ(6)` | No | `now()` | — |
| `last_used_at` | `TIMESTAMPTZ(6)` | Yes | `NULL` | Updated by Gateway (Phase 5A) |
| `updated_at` | `TIMESTAMPTZ(6)` | No | `now()` | Managed by Prisma `@updatedAt` |

- **Relations & Foreign Keys:**
  - `user_id` -> `users(id) ON DELETE CASCADE`
  - `usage_logs.api_key_id` -> `api_keys(id) ON DELETE RESTRICT`
  - `cache_entries.api_key_id` -> `api_keys(id) ON DELETE RESTRICT`
- **Indexes:** `UNIQUE ("key_hash")`, `INDEX ("user_id", "is_active")`, `INDEX ("user_id", "created_at" DESC)`.
- **Schema Gap Identified:** Neither `allowed_models` (from `PRD.md` FR-KEY-02 / `ARCHITECTURE.md` §11.3 / `API.md` §4.1) nor `key_version` (for encryption-key rotation) currently exists in `schema.prisma` or `migration.sql`.

### 3.3 Encryption & Hashing Compatibility

- `key_encrypted` (`TEXT`) accommodates both current `"iv:authTag:ciphertext"` payloads (~90–200+ chars depending on provider key length) and future versioned `"v1:iv:authTag:ciphertext"` payloads without altering column type.
- `key_hash` (`VARCHAR(128)`) stores the 64-character lowercase hex digest produced by `hashApiKey()` in `apps/api/src/lib/hashing.ts`.
- `key_prefix` (`VARCHAR(12)`) constrains stored prefixes to <= 12 characters.

---

## 4. Provider Keys Design

### 4.1 Scope & Invariants
- **Supported Providers:** `openai`, `gemini`, `mistral` (matching `provider_keys_provider_check`). Ollama is env-configured (`OLLAMA_URL`) and not stored in `provider_keys`.
- **One Key Per Provider Per User (MVP):** Enforced by `UNIQUE (user_id, provider)`. Attempting to add a second key for the same provider returns `400 INVALID_REQUEST` (or `409` if mapped, using existing `INVALID_REQUEST` per `API.md` §5.2 error table since `CONFLICT` is not in `ApiErrorCodeSchema`).
- **Strict Ownership:** Every repository query (`findByIdForUser`, `updateForUser`, `deleteForUser`) filters by `AND user_id = req.user.id`. Missing or cross-user IDs return `404 NOT_FOUND` to prevent resource enumeration.

### 4.2 Encryption & Masking
- **At-Rest Encryption:** On create or key replacement, `api_key` is trimmed, validated as non-empty (min 8 chars, max 512 chars, no whitespace/control chars), and encrypted via `encrypt()` (`AES-256-GCM`, 12-byte CSPRNG IV, 16-byte auth tag).
- **Masked Output (`key_masked`):** Computed in-memory on read by decrypting `key_encrypted` and applying `maskProviderKey(plaintext)`:
  - If `plaintext.length >= 10`: `${plaintext.slice(0, 4)}...${plaintext.slice(-4)}` (e.g., `AIza...abcd`, `sk-p...wxyz`).
  - If `plaintext.length < 10`: `${plaintext.slice(0, 2)}...${plaintext.slice(-2)}` (prevents exposing most of a short test key).
  - Plaintext is never stored in DTOs, never cached in Redis, and never logged.

### 4.3 Operations & Priority Management
- **Create (`POST /api/v1/providers`):** Validates `provider`, `api_key`, and optional `priority` (`1..3`, default `1` or next available slot). Checks `(user_id, provider)` uniqueness, encrypts `api_key`, inserts row, and returns masked DTO (`201`).
- **List (`GET /api/v1/providers`):** Returns all provider keys for `req.user.id` ordered by `priority ASC, created_at ASC`, with `key_masked` and `meta: { total }`.
- **Update / Replace (`PATCH /api/v1/providers/:id`):**
  - Supports updating `priority` (`1..3`), `is_active` (`boolean`), and (subject to Owner Decision **OD-2**) `api_key` replacement.
  - When `api_key` is replaced, re-encrypts the new credential, resets `last_tested_at = null` and `last_test_status = null` (so stale test status does not persist for an untested new secret), and never returns the old or new raw credential.
  - **Priority Transaction Safety:** Wrapped in `prisma.$transaction`. If unique priorities per user are enforced (Owner Decision **OD-3**), updating a provider to a priority already held by another provider of the same user atomically swaps or shifts priorities inside the transaction so `priority` remains deterministic (`1, 2, 3`).
- **Delete (`DELETE /api/v1/providers/:id`):** Hard-deletes the `provider_keys` row scoped to `(id, user_id)` (`usage_logs` has no FK to `provider_keys`, so historical analytics remain intact). Returns `200` with `{ data: { id, deleted: true }, meta: null }` (or `204` per convention — documented in Section 7).

### 4.4 Provider Connection Testing (`POST /api/v1/providers/:id/test`)
- **Zero-Cost / Minimal-Cost Strategy & SSRF Prevention:**
  - Upstream base URLs are **hardcoded constants** per provider; user-supplied URLs or custom base paths are never accepted.
  - **OpenAI:** `GET https://api.openai.com/v1/models` with `Authorization: Bearer <key>` (zero token cost).
  - **Gemini:** `GET https://generativelanguage.googleapis.com/v1beta/models` with `x-goog-api-key: <key>` header (avoids placing secrets in URL query strings where proxies/logs might record them; zero token cost).
  - **Mistral:** `GET https://api.mistral.ai/v1/models` with `Authorization: Bearer <key>` (zero token cost).
- **Timeouts & Network Hardening:**
  - `AbortSignal.timeout(5_000)` (5s ceiling so dashboard test actions fail fast and do not exhaust API worker connections).
  - `redirect: 'manual'` on `fetch` so upstream redirects cannot be followed to internal endpoints.
- **Error Sanitization & Status Persistence:**
  - Maps HTTP `200` -> `last_test_status = 'ok'`.
  - Maps `401`/`403` -> `last_test_status = 'failed'`, sanitized message `"Provider returned 401. Check your API key."` (never echoes upstream response body or request headers).
  - Maps `429` -> `last_test_status = 'failed'`, `"Provider rate limit reached during test."`.
  - Maps timeout / network error -> `last_test_status = 'failed'`, `"Provider connection timed out or unreachable."`.
  - Always updates `last_tested_at = new Date()` and `last_test_status` in DB and returns HTTP `200` with `{ data: { id, provider, status, latency_ms, error?, tested_at }, meta: null }` per `API.md` §3.3.

### 4.5 Future Encryption Key Rotation
- Support versioned ciphertext prefixing (`v1:<iv>:<authTag>:<ciphertext>`) alongside legacy unprefixed `<iv>:<authTag>:<ciphertext>` (treated as `v1`) so zero downtime re-encryption can decrypt with `ENCRYPTION_KEY_PREVIOUS` (optional env) and re-encrypt with `ENCRYPTION_KEY` in a bounded batch transaction (detailed in Section 10.E).

---

## 5. CostPiolet Keys Design

### 5.1 Cryptographic Generation & Storage
- **Entropy & Format:** Generate 32 random bytes (`crypto.randomBytes(32)` = 256 bits entropy), base64url-encode (without padding) to 43 URL-safe characters, and prepend `cp_` -> 46-character canonical key `cp_<43_base64url_chars>`.
- **Hashing:** Store only `key_hash = hashApiKey(rawKey)` (`SHA-256(KEY_HASH_PEPPER + rawKey)`). Never store or log `rawKey`.
- **Single-Display Rule:** Full `key` is returned **only** in `POST /api/v1/keys` (`201`) and `POST /api/v1/keys/:id/regenerate` (`200`), accompanied by `meta.warning: "Copy this key now. You will not see it again."`.

### 5.2 Prefix Display, Modification, Regeneration & Revocation
- **Prefix Storage (`key_prefix`, `VARCHAR(12)`):** Store a non-secret display prefix (`<= 12` chars) computed strictly from the canonical key without leaking significant entropy (see Conflict Analysis Section 10.D for `cp_<9chars>` vs `cp_...<last4>`).
- **Listing (`GET /api/v1/keys`):** Returns user's keys ordered by `created_at DESC` with `key_prefix` only (never `key`, never `key_hash`).
- **Configuration Updates (`PATCH /api/v1/keys/:id`):**
  - Allows updating `name` (1–100 chars), `daily_token_quota` (`> 0`, integer, bounded e.g. `<= 100_000_000`), `cache_enabled` (`boolean`), `cache_threshold` (`0.80..0.99`), and `allowed_models` (if approved in **OD-1**).
  - Does **not** allow mutating `key_hash`, `key_prefix`, or `user_id`, and does not reactivate a revoked key unless explicitly designed (recommended: revoked keys remain permanently revoked so compromised keys cannot be silently re-enabled; users create or regenerate instead).
- **Atomic Regeneration (`POST /api/v1/keys/:id/regenerate`):**
  - Executes inside a single `prisma.$transaction`: verifies `(id, user_id)` ownership, generates a new 256-bit `cp_...` key, computes `newKeyHash` and `newKeyPrefix`, updates the **existing** `api_keys` row (`key_hash`, `key_prefix`, `updated_at`), and returns the new key once.
  - Updating the same row preserves `usage_logs` and `cache_entries` continuity (`DATABASE.md` §8.2) while invalidating the previous secret immediately on commit.
- **Immediate Revocation (`POST /api/v1/keys/:id/revoke`):**
  - Sets `is_active = false` scoped to `(id, user_id)`. Hard deletion of `api_keys` is **disallowed** in MVP (`ON DELETE RESTRICT` on `usage_logs` and `cache_entries`).

### 5.3 Gateway Authentication Middleware (`apiKeyAuth`)
- **Location:** `apps/api/src/middleware/api-key-auth.ts` (mounted only on Gateway `/v1/*` routes in Phase 5A).
- **Algorithm:**
  1. Parse `Authorization: Bearer <token>` via `extractBearerToken`.
  2. Require `token.startsWith('cp_')` and length bounds (`>= 20 && <= 128`); reject missing, malformed, or JWT tokens (`eyJ...`) immediately with `401 INVALID_API_KEY` without hitting PostgreSQL.
  3. Compute `keyHash = hashApiKey(token)`.
  4. Query `api_keys` by unique `key_hash` selecting `{ id, user_id, daily_token_quota, cache_enabled, cache_threshold, is_active /*, allowed_models */ }`.
  5. If not found or `!apiKey.is_active`, throw `ApiError('INVALID_API_KEY', 401, 'Invalid or revoked API key.')`.
  6. Attach `req.gatewayAuth = { apiKeyId: apiKey.id, userId: apiKey.user_id, ... }` (distinct from `req.user` used by Dashboard JWTs).
- **Auth Plane Isolation:** `requireAuth` (Dashboard) rejects `cp_*` tokens; `apiKeyAuth` (Gateway) rejects non-`cp_*` tokens (including Dashboard JWTs).

---

## 6. Credential Lifecycle Diagrams

### 6.1 Provider Key Lifecycle (Create, Test, Replace, Delete)

```mermaid
sequenceDiagram
    autonumber
    participant Client as "Dashboard UI"
    participant API as "ProviderKeys Controller/Service"
    participant Crypto as "AES-256-GCM Helper"
    participant DB as "PostgreSQL (provider_keys)"
    participant LLM as "Upstream Models Endpoint"

    Client->>API: "POST /api/v1/providers (JWT + api_key)"
    API->>Crypto: "encrypt(api_key)"
    Crypto-->>API: "iv:authTag:ciphertext"
    API->>DB: "INSERT provider_keys (user_id, provider, key_encrypted)"
    DB-->>API: "Row created"
    API-->>Client: "201 { id, provider, key_masked, priority, is_active }"

    Client->>API: "POST /api/v1/providers/:id/test (JWT)"
    API->>DB: "SELECT key_encrypted WHERE id AND user_id"
    API->>Crypto: "decrypt(key_encrypted)"
    Crypto-->>API: "plaintext api_key (in-memory only)"
    API->>LLM: "GET /models (hardcoded host, 5s timeout)"
    LLM-->>API: "200 OK or 401/429/Timeout"
    API->>DB: "UPDATE last_tested_at, last_test_status"
    API-->>Client: "200 { status: ok|failed, latency_ms, error? }"
```

### 6.2 CostPiolet API Key Lifecycle (Create, Gateway Auth, Regenerate, Revoke)

```mermaid
flowchart TD
    A["POST /api/v1/keys (JWT)"] --> B["CSPRNG 32 bytes -> cp_<43 chars>"]
    B --> C["hashApiKey(rawKey) = SHA-256(pepper + rawKey)"]
    C --> D["INSERT api_keys (key_hash, key_prefix, is_active=true)"]
    D --> E["Return full key ONCE + meta.warning"]

    F["Gateway: POST /v1/chat/completions (Bearer cp_...)"] --> G{"Starts with cp_?"}
    G -- No --> H["401 INVALID_API_KEY"]
    G -- Yes --> I["Lookup api_keys WHERE key_hash = hash(token)"]
    I --> J{"Found & is_active?"}
    J -- No --> H
    J -- Yes --> K["Attach req.gatewayAuth & proceed to Quota/Cache"]

    L["POST /api/v1/keys/:id/regenerate (JWT)"] --> M["TX: New CSPRNG key -> overwrite key_hash & key_prefix"]
    M --> N["Old key fails immediately; new key returned ONCE"]

    O["POST /api/v1/keys/:id/revoke (JWT)"] --> P["UPDATE is_active = false (logs/cache preserved)"]
    P --> Q["Old key fails immediately with 401 INVALID_API_KEY"]
```

---

## 7. API Contracts

All endpoints follow existing CostPiolet envelopes:
- **Success:** `{ "data": <payload>, "meta": <object | null> }`
- **Error:** `{ "error": { "code": "<ApiErrorCode>", "message": "<human-readable>", "details"?: [{ "field": string, "issue": string }] } }`

### 7.1 Provider Key Endpoints (Dashboard Auth: `Authorization: Bearer <JWT>`)

| Method | Path | Request Body (Zod) | Success Response |
|---|---|---|---|
| `POST` | `/api/v1/providers` | `{ provider: 'openai'\|'gemini'\|'mistral', api_key: string (8..512), priority?: int (1..3, default 1) }` | `201` `{ data: ProviderKeyDto, meta: null }` |
| `GET` | `/api/v1/providers` | — | `200` `{ data: ProviderKeyDto[], meta: { total: number } }` |
| `PATCH` | `/api/v1/providers/:id` | `{ priority?: int (1..3), is_active?: boolean, api_key?: string (8..512) }` *(at least 1 field; `api_key` subject to OD-2)* | `200` `{ data: ProviderKeyDto, meta: null }` |
| `POST` | `/api/v1/providers/:id/test` | — | `200` `{ data: { id, provider, status: 'ok'\|'failed', latency_ms, error?: string, tested_at }, meta: null }` |
| `DELETE` | `/api/v1/providers/:id` | — | `200` `{ data: { id, deleted: true }, meta: null }` |

`ProviderKeyDto` fields: `{ id, provider, key_masked, priority, is_active, last_tested_at, last_test_status, created_at, updated_at }`. Never includes `key_encrypted` or raw `api_key`.

### 7.2 CostPiolet API Key Endpoints (Dashboard Auth: `Authorization: Bearer <JWT>`)

| Method | Path | Request Body (Zod) | Success Response |
|---|---|---|---|
| `POST` | `/api/v1/keys` | `{ name: string (1..100), daily_token_quota?: int (>0, default 10000), cache_enabled?: boolean (default true), cache_threshold?: number (0.80..0.99, default 0.92), allowed_models?: string[] \| null }` *(subject to OD-1)* | `201` `{ data: ApiKeyCreatedDto, meta: { warning: "Copy this key now. You will not see it again." } }` |
| `GET` | `/api/v1/keys` | — | `200` `{ data: ApiKeySummaryDto[], meta: { total: number } }` |
| `PATCH` | `/api/v1/keys/:id` | `{ name?: string (1..100), daily_token_quota?: int (>0), cache_enabled?: boolean, cache_threshold?: number (0.80..0.99), allowed_models?: string[] \| null }` *(at least 1 field)* | `200` `{ data: ApiKeySummaryDto, meta: null }` |
| `POST` | `/api/v1/keys/:id/revoke` | — | `200` `{ data: { id, name, is_active: false }, meta: null }` |
| `POST` | `/api/v1/keys/:id/regenerate` | — | `200` `{ data: ApiKeyCreatedDto, meta: { warning: "Copy this key now. You will not see it again." } }` |

- `ApiKeySummaryDto`: `{ id, name, key_prefix, daily_token_quota, cache_enabled, cache_threshold, is_active, last_used_at, created_at, updated_at }` (+ `allowed_models` if OD-1 approved). Never includes `key` or `key_hash`.
- `ApiKeyCreatedDto`: `ApiKeySummaryDto` + `key: string` (`cp_...`).

### 7.3 Gateway Authentication Contract
- **Header:** `Authorization: Bearer cp_<43_base64url_chars>`
- **Valid & Active:** Request proceeds with `req.gatewayAuth = { apiKeyId, userId, dailyTokenQuota, cacheEnabled, cacheThreshold, allowedModels }`.
- **Missing / Malformed / JWT / Unknown / Revoked (`is_active = false`):** `401` `{ "error": { "code": "INVALID_API_KEY", "message": "Invalid or revoked API key." } }`.

---

## 8. Security and Threat Model

| # | Threat | Attack Surface | Mitigation | Residual Risk & Verification |
|---|---|---|---|---|
| **T1** | **Database Compromise** | SQL dump / read-only DB breach exposing `provider_keys` or `api_keys` | Provider keys use AES-256-GCM (`ENCRYPTION_KEY` stored outside DB in `/run/secrets/`); CostPiolet keys use `SHA-256(KEY_HASH_PEPPER + rawKey)` | If attacker obtains both DB dump and server env/secrets, encrypted provider keys can be decrypted; test verifies DB holds ciphertext & hash only |
| **T2** | **API Credential Leakage** | `GET /providers`, `GET /keys`, or `PATCH` returning raw secrets | Strict DTO mappers; `key_masked` / `key_prefix` only; full `cp_` key returned strictly on `POST /keys` and `POST /keys/:id/regenerate` | Client-side clipboard/screen exposure on one-time modal; integration tests assert raw keys never appear in `GET`/`PATCH` |
| **T3** | **Cross-User IDOR** | User A guesses UUID `:id` of User B's provider or API key | All repository `SELECT`/`UPDATE`/`DELETE` queries include `WHERE id = :id AND user_id = :userId`; unauthorized/missing returns `404 NOT_FOUND` (no existence oracle) | UUID v4 + server-side filter; cross-user tests for every `:id` endpoint |
| **T4** | **Brute-Force Guessing** | Guessing `cp_...` keys at `/v1/*` or UUIDs on dashboard | `cp_` keys carry 256-bit CSPRNG entropy ($2^{256}$ space); gateway + dashboard endpoints enforce IP/key rate limits | Without Redis, rate limiter degrades per `ARCHITECTURE.md` §10, but 256-bit entropy prevents guessing |
| **T5** | **Rotation & Revocation Races** | Concurrent `regenerate` / `revoke` vs gateway auth lookup | `regenerate` runs inside a single DB transaction overwriting `key_hash`; `revoke` commits `is_active = false` atomically; no long-lived auth cache in Phase 4 | An in-flight gateway request that already passed `apiKeyAuth` milliseconds before revoke completes its current turn; subsequent requests fail immediately |
| **T6** | **SSRF via Provider Test** | Attacker supplies internal/metadata URL (e.g. `169.254.169.254`) in `POST /providers/:id/test` | Upstream URLs are hardcoded per `provider` enum; no user URL input exists; `redirect: 'manual'` and 5s `AbortSignal.timeout` enforced | Compromised upstream DNS only; unit test mocks `fetch` and verifies hardcoded host & `redirect: 'manual'` |
| **T7** | **Log & Error Leakage** | Raw `api_key`, `cp_` key, or upstream 401 body logged by Pino or returned in 500s | Expand `logger.ts` redaction (`*.api_key`, `*.key`, `key`, `api_key`); `test` endpoint sanitizes upstream errors to fixed messages; error handler hides stack traces | Debug logs in local dev if `console.log` is misused; lint/review + log-redaction test |
| **T8** | **Encryption Key Loss / Rotation** | `ENCRYPTION_KEY` rotated without re-encrypting `provider_keys` | Versioned ciphertext format (`v1:...`) + dual-key rotation script (`ENCRYPTION_KEY_PREVIOUS` -> `ENCRYPTION_KEY`) | Permanent key loss renders existing `provider_keys` unrecoverable (users must re-enter keys) |
| **T9** | **Unauthorized Gateway Access** | Revoked `cp_` key, missing header, or deactivated user hitting `/v1/*` | `apiKeyAuth` rejects `!is_active`, unknown hash, or malformed Bearer token with `401 INVALID_API_KEY`; `users` cascade deletes `api_keys` on account deletion | None within Phase 4 scope; tested via revoked/invalid/deleted key tests |
| **T10** | **JWT / Gateway Key Confusion** | Sending `cp_...` to `/api/v1/*` or Dashboard JWT to `/v1/*` | `requireAuth` rejects `token.startsWith('cp_')` (`401 UNAUTHORIZED`); `apiKeyAuth` rejects tokens not starting with `cp_` (`401 INVALID_API_KEY`) | None; explicit unit/integration tests for both cross-plane rejection paths |

---

## 9. Database Migration Plan

### 9.1 Zero-Migration Baseline (If OD-1 & OD-3 Are Deferred)
If `allowed_models` is deferred to Phase 5A and priority uniqueness is managed in app transactions only, **no Prisma migration is required** for Phase 4 (`provider_keys` and `api_keys` already exist from `20261104000000_init`).

### 9.2 Additive Migration (Recommended if OD-1 / OD-3 Approved)
If approved by the owner, a single additive, non-destructive migration (`add_phase4_key_constraints`) would apply:
1. **`api_keys.allowed_models`:** `ALTER TABLE "api_keys" ADD COLUMN "allowed_models" TEXT[];` (nullable `NULL` = unrestricted, non-empty array = allowlist).
2. **`provider_keys` unique priority (optional):** `CREATE UNIQUE INDEX "provider_keys_user_id_priority_key" ON "provider_keys"("user_id", "priority");` *(requires atomic swap/deferrable logic in `PATCH` transactions)*.
3. **Rollback:** `ALTER TABLE "api_keys" DROP COLUMN IF EXISTS "allowed_models"; DROP INDEX IF EXISTS "provider_keys_user_id_priority_key";`.

---

## 10. Document Conflicts and Resolutions

### A. Allowed Models (`api_keys.allowed_models`)
- **Conflict:** `PRD.md` (FR-KEY-02), `ARCHITECTURE.md` (§11.3), and `API.md` (§4.1) specify optional per-key `allowed_models`, whereas `DATABASE.md` (§3.5), `schema.prisma`, and `IMPLEMENTATION_PLAN.md` v1.4 (§4) omit the column.
- **Recommendation:** Add nullable `allowed_models String[]?` (`TEXT[]`) on `api_keys`. `NULL` = all supported models allowed; non-empty array = strict allowlist validated against known model identifiers (rejecting empty `[]` with `400 INVALID_REQUEST` so users don't accidentally lock a key out of all models). Phase 4 stores and returns `allowed_models`; Phase 5A gateway enforces it (`400 INVALID_REQUEST`).
- **Owner Sign-Off Required:** **Yes (OD-1)** — involves a Prisma migration.

### B. Provider Key Replacement
- **Conflict:** `API.md` §3.3 and `ARCHITECTURE.md` §9.2 only list `priority` and `is_active` for `PATCH /api/v1/providers/:id`, leaving no documented way to rotate a compromised provider key without `DELETE` + `POST` (which loses `id` and resets priority/test metadata).
- **Recommendation:** Allow optional `api_key` on `PATCH /api/v1/providers/:id`. Re-encrypt atomically, reset `last_tested_at = null` and `last_test_status = null`, and return only `key_masked` (never exposing the old or new secret).
- **Owner Sign-Off Required:** **Yes (OD-2)**.

### C. Provider Priority Ordering
- **Conflict:** `DATABASE.md` §3.4 asks *"Unique per user + provider? See Section 5.3"* while `schema.prisma` has `CHECK (priority BETWEEN 1 AND 3)` and a non-unique `@@index([user_id, priority])`, allowing two providers for one user to both hold `priority = 1`.
- **Recommendation:** Keep deterministic ordering in application transactions (auto-assign next unused priority `1..3` on `POST`, and atomically swap priorities when `PATCH` assigns an occupied priority inside `prisma.$transaction`). Optionally add `UNIQUE (user_id, priority)` (or `DEFERRABLE INITIALLY DEFERRED` constraint) in Postgres if strict DB enforcement is desired.
- **Owner Sign-Off Required:** **Yes (OD-3)**.

### D. CostPiolet Key Format & `key_prefix`
- **Conflict:** `IMPLEMENTATION_PLAN.md` v1.4 (§4.5) specifies `cp_<random>` with `key_prefix` = first 12 chars (e.g., `cp_a1b2c3d4e`), whereas `API.md` §3.4 shows `"key": "cp_live_abc123..."` and `"key_prefix": "cp_...abcd"`. Meanwhile `schema.prisma` sets `key_prefix VARCHAR(12)` and `apps/api/src/middleware/auth.ts:34` checks `token.startsWith('cp_')`.
- **Recommendation:** Preserve the locked `cp_` prefix (`cp_<43_base64url_chars>`, 256-bit CSPRNG) compatible with `auth.ts` and `VARCHAR(12)`, and store `key_prefix` as `cp_...<last4>` (11 chars, e.g., `cp_...9f2a`) OR first 12 chars (`cp_a1b2c3d4e`). Note that `cp_...<last4>` matches `PRD.md` §9.1, `DATABASE.md` §3.5, and `API.md` §3.4 examples and prevents exposing the first 9 random chars.
- **Owner Sign-Off Required:** **Yes (OD-4)** to confirm `cp_...<last4>` vs first 12 chars.

### E. Encryption Key Rotation
- **Conflict:** `encryption.ts` hardcodes `"iv:authTag:ciphertext"` with a single `ENCRYPTION_KEY`, with no rotation path documented.
- **Recommendation:** Introduce a pure-Node versioned prefix (`v1:iv:authTag:ciphertext` on new writes, accepting legacy 3-part payloads as `v1`) plus optional `ENCRYPTION_KEY_PREVIOUS` in `env.ts` and a CLI/admin re-encryption script (no KMS or external services).
- **Owner Sign-Off Required:** **Yes (OD-5)** (Phase 4 vs deferred to Operations/Phase 10).

---

## 11. Implementation Breakdown

### Phase 4A — Provider Keys
- **Files Affected:** `packages/shared/src/schemas/providers.ts`, `packages/shared/src/types/providers.ts`, `packages/shared/src/index.ts`, `apps/api/src/modules/provider-keys/{repository,service,controller,index}.ts`, `apps/api/src/routes/index.ts`, `apps/api/src/lib/logger.ts` (redact `*.api_key`, `api_key`).
- **Dependencies:** Phase 3 (`requireAuth`, `encryption.ts`, `validateRequest`).
- **API / DB Changes:** Routes `/api/v1/providers/*`; optional `UNIQUE (user_id, priority)` per OD-3.
- **Tests:** Unit tests for masking & error sanitization; integration tests for CRUD, `(user_id, provider)` duplicate rejection, cross-user `404`, mocked upstream `/models` test (200/401/429/timeout), and `key_encrypted` never returned.
- **Completion Criteria:** All provider endpoints functional, zero raw key leakage, all tests green.

### Phase 4B — CostPiolet Keys & Gateway Auth Middleware
- **Files Affected:** `packages/shared/src/schemas/keys.ts`, `packages/shared/src/types/keys.ts`, `packages/shared/src/index.ts`, `apps/api/src/modules/api-keys/{repository,service,controller,index}.ts`, `apps/api/src/middleware/api-key-auth.ts`, `apps/api/src/routes/index.ts`, `apps/api/src/lib/logger.ts`.
- **Dependencies:** Phase 4A (shared patterns), `hashing.ts`.
- **API / DB Changes:** Routes `/api/v1/keys/*`; optional `allowed_models` migration per OD-1.
- **Tests:** Unit tests for CSPRNG key format (`cp_...`, 256-bit entropy) and `apiKeyAuth` middleware; integration tests for single-display creation, prefix-only `GET`, `PATCH` quota/cache/allowlist, atomic `regenerate` invalidating old key while preserving row ID, immediate `revoke`, cross-user `404`, and JWT vs `cp_` mutual rejection.
- **Completion Criteria:** Gateway auth middleware verified against active/revoked/regenerated/JWT tokens; all API key lifecycle tests pass.

### Phase 4C — Integration, Security & Regression Verification
- **Files Affected:** `apps/api/tests/provider-keys.integration.test.ts`, `apps/api/tests/api-keys.integration.test.ts`, `apps/api/tests/api-key-auth.test.ts`, `docs/API.md` (if contract details refined).
- **Dependencies:** Phases 4A and 4B.
- **Tests:** Full regression suite (`tsc`, `eslint`, API + Web Vitest, production builds, Docker Compose smoke verification).
- **Completion Criteria:** Zero lint/type errors, 100% pass across all suites, security checklist verified.

---

## 12. Testing and Acceptance Criteria

Phase 4 implementation will be accepted only when automated tests verify all of the following:
1. `GET /api/v1/providers` and `PATCH /api/v1/providers/:id` never return `key_encrypted` or raw `api_key` (only `key_masked`).
2. Duplicate `(user_id, provider)` creation fails with `400 INVALID_REQUEST`.
3. `POST /api/v1/providers/:id/test` uses hardcoded provider endpoints, honors 5s timeout, sanitizes upstream error bodies, and updates `last_tested_at` / `last_test_status`.
4. `POST /api/v1/keys` and `POST /api/v1/keys/:id/regenerate` return the full `cp_...` key **once**; `GET /api/v1/keys` returns `key_prefix` only and never `key_hash`.
5. `POST /api/v1/keys/:id/regenerate` atomically invalidates the old key while keeping the same `api_keys.id`.
6. `POST /api/v1/keys/:id/revoke` sets `is_active = false` without deleting the row, and `apiKeyAuth` rejects the revoked key immediately with `401 INVALID_API_KEY`.
7. Cross-user access on any `/providers/:id` or `/keys/:id` endpoint returns `404 NOT_FOUND`.
8. `requireAuth` rejects `cp_...` keys (`401 UNAUTHORIZED`) and `apiKeyAuth` rejects Dashboard JWTs (`401 INVALID_API_KEY`).

---

## 13. Remaining Owner Decisions

Implementation of Phase 4 should await explicit owner confirmation on the following 5 items:

| ID | Decision | Options | Recommendation |
|---|---|---|---|
| **OD-1** | Add `allowed_models` (`TEXT[]`, nullable) to `api_keys` in Phase 4? | **A)** Add migration in Phase 4 (store + validate now, enforce in Phase 5A) · **B)** Defer column & API field to Phase 5A | **Option A** (satisfies PRD FR-KEY-02 cleanly) |
| **OD-2** | Support `api_key` replacement inside `PATCH /api/v1/providers/:id`? | **A)** Allow optional `api_key` on `PATCH` (re-encrypt + reset test status) · **B)** Require `DELETE` + `POST` | **Option A** (preserves ID/priority on key rotation) |
| **OD-3** | Enforce unique provider priority per user (`1..3`)? | **A)** App-level atomic swap in `$transaction` only (no migration) · **B)** Add DB unique constraint/deferrable index + swap | **Option A** for minimal migration footprint (or **B** if strict DB invariant preferred) |
| **OD-4** | Canonical `key_prefix` display format (`VARCHAR(12)`)? | **A)** `cp_...<last4>` (11 chars, e.g. `cp_...9f2a`, matches `API.md` / `PRD.md`) · **B)** First 12 chars (e.g. `cp_a1b2c3d4e`, matches `IMPLEMENTATION_PLAN.md`) | **Option A** (`cp_...<last4>`, reveals less prefix entropy) |
| **OD-5** | Include versioned ciphertext prefix (`v1:...`) + `ENCRYPTION_KEY_PREVIOUS` rotation helper in Phase 4? | **A)** Add `v1:` prefix support now (forward-compatible) · **B)** Defer to Phase 10 Ops | **Option A** for forward-compatible `v1:` parsing; defer batch rotation CLI to Phase 10 |
