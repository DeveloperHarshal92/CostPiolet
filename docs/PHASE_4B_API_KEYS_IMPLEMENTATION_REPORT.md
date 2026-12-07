# CostPiolet — Phase 4B: CostPiolet API Keys & `apiKeyAuth` Middleware Implementation Report

> **Date:** December 7, 2026  
> **Scope:** Phase 4B — CostPiolet API Key Management (`/api/v1/keys`), `allowed_models` Additive Migration, and Gateway Authentication Middleware (`apiKeyAuth`)  
> **Status:** **COMPLETE — Stopped for Owner Review Before Phase 4C**

---

## 1. Implementation Summary

Implemented Phase 4B according to `docs/PHASE_4_KEYS_ARCHITECTURE.md` and approved owner decisions **OD-1** and **OD-4**, preserving the existing modular monolith and stopping prior to Phase 4C and Phase 5A gateway route mounting.

- **Shared Contracts (`packages/shared`):** Added `SUPPORTED_MODELS`, `SupportedModelSchema`, `AllowedModelsSchema`, `CreateApiKeyRequestSchema`, `UpdateApiKeyRequestSchema`, and response DTOs/types.
- **Database Migrations:** Applied two additive, non-destructive PostgreSQL migrations adding nullable `allowed_models TEXT[]` with a non-empty `CHECK` constraint and fixing IEEE-754 `REAL` (`float4`) precision on `api_keys_cache_threshold_check` for boundary value `0.99`.
- **CostPiolet Keys Module (`apps/api/src/modules/api-keys/`):** Implemented `POST /api/v1/keys`, `GET /api/v1/keys`, `PATCH /api/v1/keys/:id`, `POST /api/v1/keys/:id/revoke`, and `POST /api/v1/keys/:id/regenerate` behind Dashboard JWT `requireAuth`.
- **Gateway Authentication Middleware (`apps/api/src/middleware/api-key-auth.ts`):** Implemented `apiKeyAuth` validating `Authorization: Bearer cp_...` credentials, attaching `req.gatewayAuth`, and enforcing strict separation from `req.user` / Dashboard JWTs (not mounted on nonexistent `/v1/*` routes yet).

---

## 2. Files Created and Modified

| File | Action | Purpose |
|---|---|---|
| `apps/api/prisma/schema.prisma` | Modified | Added `allowed_models String[]` to `ApiKey` |
| `apps/api/prisma/migrations/20261207000000_add_api_keys_allowed_models/migration.sql` | Created | Additive `allowed_models TEXT[]` column + `CHECK` (`IS NULL OR cardinality > 0`) |
| `apps/api/prisma/migrations/20261207000001_fix_api_keys_cache_threshold_real_check/migration.sql` | Created | Updated `api_keys_cache_threshold_check` bounds to `0.80::real` and `0.99::real` |
| `packages/shared/src/schemas/keys.ts` | Created | Supported model registry, validation schemas, and response schemas |
| `packages/shared/src/types/keys.ts` | Created | Inferred TypeScript types for API key contracts |
| `packages/shared/src/index.ts` | Modified | Re-exported key schemas and types |
| `apps/api/src/modules/api-keys/repository.ts` | Created | Ownership-scoped queries, `SELECT ... FOR UPDATE` regenerate/revoke/config transactions |
| `apps/api/src/modules/api-keys/service.ts` | Created | 256-bit `cp_` key generation, hashing, DTO mapping, regenerate, and revoke |
| `apps/api/src/modules/api-keys/controller.ts` | Created | Express handlers and one-time warning metadata |
| `apps/api/src/modules/api-keys/index.ts` | Created | Router behind `requireAuth` + `validateRequest`, and module exports |
| `apps/api/src/middleware/api-key-auth.ts` | Created | Gateway `Bearer cp_...` authentication middleware attaching `req.gatewayAuth` |
| `apps/api/src/routes/index.ts` | Modified | Mounted `/api/v1/keys` |
| `apps/api/tests/api-key-auth.test.ts` | Created | Unit & middleware tests for key generation and `apiKeyAuth` |
| `apps/api/tests/api-keys.integration.test.ts` | Created | Live DB integration tests for CRUD, bounds, `allowed_models`, regenerate, revoke, and IDOR |
| `docs/PHASE_4B_API_KEYS_IMPLEMENTATION_REPORT.md` | Created | This implementation report |

---

## 3. Database Migration Details

1. **`20261207000000_add_api_keys_allowed_models`:**
   - `ALTER TABLE "api_keys" ADD COLUMN "allowed_models" TEXT[];` (nullable, no default empty array; `NULL` = unrestricted).
   - `ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_allowed_models_check" CHECK ("allowed_models" IS NULL OR cardinality("allowed_models") > 0);`
2. **`20261207000001_fix_api_keys_cache_threshold_real_check`:**
   - **Why needed:** During integration testing, inserting `cache_threshold = 0.99` into PostgreSQL `REAL` (`float4`) produced `0.9900000095367432`, which failed the original `CHECK ("cache_threshold" <= 0.99)` comparison against `numeric` `0.99`.
   - Updated the `CHECK` constraint to `CHECK ("cache_threshold" >= 0.80::real AND "cache_threshold" <= 0.99::real)`.
3. **Verification:** `prisma migrate status` reports `3 migrations found in prisma/migrations`, `Database schema is up to date!`, and existing seeded `Demo App` (`cp_devdemo12...`) record remains intact.

---

## 4. API Endpoint Behavior

All `/api/v1/keys/*` endpoints require a valid Dashboard JWT (`requireAuth`) and reject `cp_...` gateway keys with `401 UNAUTHORIZED`. Cross-user `:id` access returns `404 NOT_FOUND`.

- **`POST /api/v1/keys` (`201`):** Validates `name`, optional `daily_token_quota` (`1..100,000,000`), `cache_enabled`, `cache_threshold` (`0.80..0.99`), and `allowed_models` (`null` or non-empty subset of `SUPPORTED_MODELS`). Returns full `key` **once** with `meta.warning`.
- **`GET /api/v1/keys` (`200`):** Lists user's keys (`created_at DESC`) with `key_prefix` (`cp_...<last4>`) and configuration only (`meta: { total }`). Never returns `key` or `key_hash`.
- **`PATCH /api/v1/keys/:id` (`200`):** Updates configuration fields inside a row-locked transaction. Setting `allowed_models: null` explicitly writes SQL `NULL`.
- **`POST /api/v1/keys/:id/regenerate` (`200`):** Inside a `FOR UPDATE` transaction, verifies active ownership, replaces `key_hash` and `key_prefix` on the **same** `api_keys.id` (preserving `usage_logs` and `cache_entries`), invalidates the old key immediately, and returns the new `key` **once**. Rejects regenerating already-revoked keys (`400 INVALID_REQUEST`).
- **`POST /api/v1/keys/:id/revoke` (`200`):** Idempotently sets `is_active = false` inside a `FOR UPDATE` transaction without deleting the row or history.

---

## 5. Key Generation and Hashing Behavior

- **Generation (`generateRawCostPioletKey`):** Uses `crypto.randomBytes(32).toString('base64url')` (256 bits entropy, 43 base64url chars) prefixed with `cp_` -> 46-char canonical token `cp_<43 chars>`.
- **Display Prefix:** `cp_...${rawKey.slice(-4)}` (11 chars, within `VARCHAR(12)`, OD-4). Never used for authentication.
- **Storage:** `key_hash = hashApiKey(rawKey)` (`SHA-256(KEY_HASH_PEPPER + rawKey)`). Raw key is never persisted or logged.

---

## 6. Middleware Authentication Behavior (`apiKeyAuth`)

Implemented in `apps/api/src/middleware/api-key-auth.ts`:
- Extracts Bearer token from `Authorization` header.
- Rejects missing tokens, Dashboard JWTs (`eyJ...`), non-`cp_` tokens, malformed characters, and tokens outside `20..128` characters with `401 INVALID_API_KEY` before querying PostgreSQL.
- Computes `hashApiKey(rawToken)`, fetches `api_keys` by unique `key_hash`, checks `is_active === true`, and verifies `crypto.timingSafeEqual` on the hex digest.
- Attaches `req.gatewayAuth = { apiKeyId, userId, dailyTokenQuota, cacheEnabled, cacheThreshold, allowedModels }` without setting or mutating `req.user`.

---

## 7. Security Considerations

- **Hash-only persistence & one-time display:** `key_hash` is never returned in any DTO; full `cp_...` key is returned strictly on `POST /keys` and `POST /keys/:id/regenerate`.
- **Auth plane isolation:** `requireAuth` rejects `cp_...` tokens (`401 UNAUTHORIZED`); `apiKeyAuth` rejects Dashboard JWTs (`401 INVALID_API_KEY`).
- **Allowlist integrity:** `allowed_models` rejects `[]` and unknown model names at Zod validation and enforces `IS NULL OR cardinality > 0` at PostgreSQL `CHECK` level.
- **Audit preservation:** `api_keys` has no hard-delete endpoint; `revoke` preserves `usage_logs` and `cache_entries` (`ON DELETE RESTRICT`).

---

## 8. Tests Added and Exact Outcomes

### `apps/api/tests/api-key-auth.test.ts` (3/3 PASS)
1. `generates cp_<43_base64url> keys with 256-bit entropy, cp_...last4 prefix, and peppered SHA-256 hash` — **PASS**
2. `rejects missing, malformed, excessively long, and Dashboard JWT credentials with 401 INVALID_API_KEY` — **PASS**
3. `rejects unknown or revoked cp_ keys and attaches req.gatewayAuth without setting req.user for active keys` — **PASS**

### `apps/api/tests/api-keys.integration.test.ts` (5/5 PASS)
1. `rejects unauthenticated requests and cp_ gateway keys on /api/v1/keys` — **PASS**
2. `creates key with single-display raw key, hash-only DB storage, and prefix-only GET listing` — **PASS**
3. `validates quota, cache_threshold, and allowed_models boundaries including NULL vs allowlist` — **PASS**
4. `regenerates key atomically preserving record ID and history, invalidating old key immediately` — **PASS**
5. `revokes key idempotently, preserves record/history, blocks gateway auth, and enforces 404 IDOR isolation` — **PASS**

---

## 9. Regression Results

All verification checks passed after the final Phase 4B edit:

| Check | Exact Command | Outcome |
|---|---|---|
| Shared Build | `node node_modules/typescript/bin/tsc -p packages/shared/tsconfig.json` | **PASS** (exit 0) |
| API Typecheck & Build | `node node_modules/typescript/bin/tsc --noEmit -p apps/api/tsconfig.json` & `tsc -p apps/api/tsconfig.json` | **PASS** (exit 0) |
| Web Typecheck | `node node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json` | **PASS** (exit 0) |
| Repository ESLint | `node node_modules/eslint/bin/eslint.js .` | **PASS** (exit 0; 0 errors, 0 warnings) |
| Full API Vitest Suite | `node node_modules/vitest/vitest.mjs run --dir apps/api` | **PASS** (**14 test files passed, 86 tests passed**, 0 failed, 0 skipped) |
| Web Vitest Suite | `node node_modules/vitest/vitest.mjs run --dir apps/web` | **PASS** (**1 test file passed, 6 tests passed**, 0 failed, 0 skipped) |
| Prisma Migration Status | `node apps/api/node_modules/prisma/build/index.js migrate status --schema=apps/api/prisma/schema.prisma` | **PASS** (`3 migrations found`, `Database schema is up to date!`) |

---

## 10. Known Limitations and Deferred Work

- **Gateway routes (`/v1/*`):** `apiKeyAuth` is implemented and tested against an Express test harness; mounting on `/v1/chat/completions`, runtime `allowed_models` enforcement, daily quota enforcement, and semantic caching are deferred to **Phase 5A / 6**.
- **Phase 4C:** Consolidated Phase 4 security/Docker verification and final report await owner review and authorization of Phase 4B.
