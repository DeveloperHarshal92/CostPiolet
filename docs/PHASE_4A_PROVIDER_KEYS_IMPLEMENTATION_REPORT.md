# CostPiolet — Phase 4A: Provider Keys Implementation Report

> **Date:** December 7, 2026  
> **Scope:** Phase 4A — Provider Keys Management, Versioned AES-256-GCM Encryption, Safe Connection Testing, Concurrency-Safe Priority Ordering, and Logging Redaction  
> **Status:** **COMPLETE — Awaiting Owner Review Before Phase 4B**

---

## 1. Summary of Changes

Implemented the complete **Phase 4A (Provider Keys)** module according to `docs/PHASE_4_KEYS_ARCHITECTURE.md` and approved owner decisions **OD-2**, **OD-3**, and **OD-5**, without modifying Prisma schemas or starting Phase 4B.

### 1.1 Shared Contracts (`packages/shared`)
- Added `packages/shared/src/schemas/providers.ts` and `packages/shared/src/types/providers.ts`, exported via `packages/shared/src/index.ts`:
  - `ProviderNameSchema` (`'openai' | 'gemini' | 'mistral'`)
  - `ProviderIdParamSchema` (UUID validation)
  - `ProviderApiKeyValueSchema` (trimmed, 8–512 chars, no whitespace)
  - `CreateProviderKeyRequestSchema`, `UpdateProviderKeyRequestSchema` (supports optional `priority`, `is_active`, and `api_key` replacement per OD-2)
  - `ProviderKeyDtoSchema`, `ProviderKeyResponseSchema`, `ProviderKeyListResponseSchema`, `ProviderTestResponseSchema`, `DeleteProviderKeyResponseSchema`

### 1.2 Versioned Encryption & Rotation Fallback (OD-5)
- **`apps/api/src/lib/encryption.ts`:**
  - `encrypt()` now writes `v1:iv:authTag:ciphertext` using the current `ENCRYPTION_KEY`. (`v1` identifies the AES-256-GCM payload format, independent of key identity.)
  - `decrypt()` accepts both `v1:iv:authTag:ciphertext` and legacy 3-part `iv:authTag:ciphertext` payloads, validates IV (12 bytes) and auth tag (16 bytes), tries `ENCRYPTION_KEY` first, and falls back to optional `ENCRYPTION_KEY_PREVIOUS` if decryption with the primary key fails. Unsupported versions (e.g. `v2:...`) or malformed payloads throw immediately.
- **`apps/api/src/config/env.ts`:**
  - Added optional `ENCRYPTION_KEY_PREVIOUS` (validated by `isValidEncryptionKey` when set, plus `/run/secrets/encryption_key_previous` / `secrets/encryption_key_previous.txt` loading).

### 1.3 Logging Redaction Refinement
- **`apps/api/src/lib/logger.ts`:**
  - Added `api_key`, `*.api_key`, `key`, `*.key`, `key_encrypted`, `key_hash` to Pino `redact.paths`.
  - Intentionally left `key_masked` and `key_prefix` unredacted for safe observability.

### 1.4 Provider Keys Module (`apps/api/src/modules/provider-keys/`)
- **`repository.ts`:**
  - All priority mutations (`createWithPriority`, `updateWithPriority`, `deleteByIdForUser`) run inside `prisma.$transaction` and serialize per user via PostgreSQL `SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE` (OD-3 — no DB unique-index migration required).
  - Concurrent `POST` or `PATCH` calls for the same user cannot produce duplicate priorities or out-of-range values (`1..3`).
  - All queries filter by `user_id`.
- **`service.ts`:**
  - Enforces 1 key per `(user_id, provider)` (returning `400 INVALID_REQUEST` on duplicates).
  - Returns masked credentials (`maskProviderApiKey`) only; never exposes `key_encrypted` or raw `api_key`.
  - `updateProvider()` supports optional `api_key` replacement (re-encrypts, resets `last_tested_at = null` and `last_test_status = null`, preserves `id` and `priority`).
  - `testProvider()` calls hardcoded `/models` endpoints (`api.openai.com`, `generativelanguage.googleapis.com` with `x-goog-api-key` header, `api.mistral.ai`) with `redirect: 'manual'` and `AbortSignal.timeout(5_000)`, sanitizes upstream errors, and persists `last_tested_at` and `last_test_status`.
- **`controller.ts` & `index.ts`:**
  - Mounted under `/api/v1/providers` in `apps/api/src/routes/index.ts` behind `requireAuth` (rejects unauthenticated requests and `cp_...` gateway keys with `401 UNAUTHORIZED`) and `validateRequest`.

---

## 2. Files Created & Modified

| File | Action |
|---|---|
| `packages/shared/src/schemas/providers.ts` | Created |
| `packages/shared/src/types/providers.ts` | Created |
| `packages/shared/src/index.ts` | Modified |
| `apps/api/src/config/env.ts` | Modified |
| `apps/api/src/lib/encryption.ts` | Modified |
| `apps/api/src/lib/logger.ts` | Modified |
| `apps/api/src/modules/provider-keys/repository.ts` | Created |
| `apps/api/src/modules/provider-keys/service.ts` | Created |
| `apps/api/src/modules/provider-keys/controller.ts` | Created |
| `apps/api/src/modules/provider-keys/index.ts` | Created |
| `apps/api/src/routes/index.ts` | Modified |
| `apps/api/tests/encryption.test.ts` | Created |
| `apps/api/tests/provider-keys.integration.test.ts` | Created |
| `docs/PHASE_4A_PROVIDER_KEYS_IMPLEMENTATION_REPORT.md` | Created |

---

## 3. Verification Results

All checks passed after the final Phase 4A edit:

| Check | Command | Outcome |
|---|---|---|
| Shared Build | `node node_modules/typescript/bin/tsc -p packages/shared/tsconfig.json` | **PASS** (exit 0) |
| API Typecheck & Build | `node node_modules/typescript/bin/tsc --noEmit -p apps/api/tsconfig.json` & `tsc -p apps/api/tsconfig.json` | **PASS** (exit 0) |
| Web Typecheck | `node node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json` | **PASS** (exit 0) |
| ESLint | `node node_modules/eslint/bin/eslint.js .` | **PASS** (exit 0; 0 errors, 0 warnings) |
| API Vitest Suite | `node node_modules/vitest/vitest.mjs run --dir apps/api` | **PASS** (12 files, **78 tests passed**: includes 5 new tests in `encryption.test.ts` and 7 new tests in `provider-keys.integration.test.ts`) |
| Web Vitest Suite | `node node_modules/vitest/vitest.mjs run --dir apps/web` | **PASS** (1 file, **6 tests passed**) |

---

## 4. Next Step

Phase 4A is complete and stopped for owner review. **Phase 4B (CostPiolet Keys & `apiKeyAuth` middleware)** will begin upon owner authorization.
