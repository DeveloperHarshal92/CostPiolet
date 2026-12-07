# CostPiolet — Phase 4A Final Verification Audit

> **Date:** December 7, 2026  
> **Audit Type:** Read-Only Pre-Phase-4B Verification Audit  
> **Scope:** Phase 4A Provider Keys Implementation, Encryption & Rotation, Logging Redaction, Priority Concurrency, and Phase 3 Regression  
> **Final Recommendation:** **APPROVED** *(Zero blocking defects; three non-blocking test-coverage observations noted in Section 4)*

---

## 1. Files Inspected

- **Phase 4A Implementation:**
  - `apps/api/src/modules/provider-keys/repository.ts`
  - `apps/api/src/modules/provider-keys/service.ts`
  - `apps/api/src/modules/provider-keys/controller.ts`
  - `apps/api/src/modules/provider-keys/index.ts`
  - `apps/api/src/routes/index.ts`
  - `packages/shared/src/schemas/providers.ts`
  - `packages/shared/src/types/providers.ts`
  - `packages/shared/src/index.ts`
- **Crypto, Config, Auth & Logging:**
  - `apps/api/src/lib/encryption.ts`
  - `apps/api/src/config/env.ts`
  - `apps/api/src/lib/logger.ts`
  - `apps/api/src/middleware/auth.ts`
  - `apps/api/src/middleware/validate.ts`
- **Schema & Migrations:**
  - `apps/api/prisma/schema.prisma`
  - `apps/api/prisma/migrations/20261104000000_init/migration.sql`
- **Tests:**
  - `apps/api/tests/encryption.test.ts`
  - `apps/api/tests/provider-keys.integration.test.ts`

---

## 2. Exact Test Names and Observed Outcomes

All checks below were executed cleanly against the unmodified Phase 4A codebase:

| Check | Exact Command | Outcome |
|---|---|---|
| API Typecheck | `node node_modules/typescript/bin/tsc --noEmit -p apps/api/tsconfig.json` | **PASS** (exit 0) |
| Repository ESLint | `node node_modules/eslint/bin/eslint.js .` | **PASS** (exit 0; 0 errors, 0 warnings) |
| Full API Vitest Suite | `node node_modules/vitest/vitest.mjs run --dir apps/api` | **PASS** (**12 test files passed, 78 tests passed**, 0 failed, 0 skipped) |

### Phase 4A Unit Tests — `apps/api/tests/encryption.test.ts` (5/5 passed)
1. `encrypts with v1:iv:authTag:ciphertext format and decrypts cleanly` — **PASS**
2. `remains backward-compatible with legacy 3-part iv:authTag:ciphertext payloads` — **PASS**
3. `falls back to ENCRYPTION_KEY_PREVIOUS during key rotation transitions` — **PASS**
4. `rejects unsupported versions, malformed payloads, and tampered ciphertexts` — **PASS**
5. `validates optional ENCRYPTION_KEY_PREVIOUS in envSchema` — **PASS**

### Phase 4A Integration Tests — `apps/api/tests/provider-keys.integration.test.ts` (7/7 passed)
1. `rejects unauthenticated requests and cp_ gateway keys on /api/v1/providers` — **PASS**
2. `creates encrypted v1 provider keys, returns masked output only, and rejects duplicate provider per user` — **PASS**
3. `replaces provider api_key via PATCH without exposing raw secret, resets test status, and swaps priority atomically` — **PASS**
4. `maintains unique priorities 1..3 under concurrent creation and priority swaps` — **PASS**
5. `tests provider connections against hardcoded endpoints and sanitizes failures` — **PASS**
6. `enforces cross-user 404 isolation and allows owner deletion` — **PASS**
7. `redacts raw secret fields in Pino logs while keeping key_masked and key_prefix visible` — **PASS**

### Phase 3 & Baseline Regression Suites (included in 12/12 API files, 78/78 tests)
- `apps/api/tests/auth.integration.test.ts` — **11/11 PASS**
- `apps/api/tests/users.integration.test.ts` — **4/4 PASS**
- `apps/api/tests/database.test.ts` — **24/24 PASS**
- `apps/api/tests/middleware.test.ts` — **6/6 PASS**
- `apps/api/tests/env.test.ts` (4/4), `auth-schemas.test.ts` (4/4), `health.test.ts` (4/4), `cookies.test.ts` (3/3), `jwt.test.ts` (3/3), `password.test.ts` (3/3) — **ALL PASS**

---

## 3. Security and Concurrency Findings

### 3.1 Priority Concurrency (`provider-keys/repository.ts`) — **VERIFIED SAFE**
- Every priority-mutating method (`createWithPriority`, `updateWithPriority`, `deleteByIdForUser`) runs inside `prisma.$transaction` and executes `lockUserForPriorityUpdate(tx, userId)` (`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`) **before** reading or modifying any `provider_keys` rows.
- Because PostgreSQL holds `FOR UPDATE` row locks until transaction `COMMIT` or `ROLLBACK`, concurrent `POST`, `PATCH`, and `DELETE` requests for the same user are strictly serialized without needing `SERIALIZABLE` retry loops and without locking other users.
- **Create:** Assigns lowest unused slot in `[1, 2, 3]` when `priority` is omitted, or shifts existing keys deterministically into `VALID_PRIORITIES.filter(p => p !== targetPriority)` when `requestedPriority` collides—guaranteeing uniqueness and bounds `1..3`.
- **Update:** Swaps priorities atomically with any colliding key (`occupant.priority = target.priority`, `target.priority = input.priority`).
- **Delete:** Acquires the same user row lock and deletes by `(id, user_id)`. Remaining keys retain valid distinct priorities in `1..3`.

### 3.2 Encryption & Rotation (`encryption.ts`, `env.ts`) — **VERIFIED SAFE**
- `encrypt()` outputs `v1:<ivHex>:<authTagHex>:<ciphertextHex>` using current `ENCRYPTION_KEY` (12-byte random IV, 16-byte GCM auth tag).
- `decrypt()` accepts both 4-part `v1:...` and legacy 3-part `iv:authTag:ciphertext` payloads, validates `iv.length === 12` and `authTag.length === 16`, rejects unknown versions (`version !== 'v1'`), and tries `ENCRYPTION_KEY` before falling back to optional `ENCRYPTION_KEY_PREVIOUS`.
- `envSchema` validates both `ENCRYPTION_KEY` and optional `ENCRYPTION_KEY_PREVIOUS` via `isValidEncryptionKey` (exact 32 UTF-8 bytes or 64 valid hex chars).
- If `ENCRYPTION_KEY_PREVIOUS` is configured and decryption fails under `ENCRYPTION_KEY`, `decrypt()` calls `parseEncryptionKey(env.ENCRYPTION_KEY_PREVIOUS)` and `decryptWithKey(previousKey, ...)`—any invalid previous key or auth/cipher failure throws cleanly without hiding errors.
- *Minor non-blocking observation:* `decrypt()` catches any error from `decryptWithKey(primaryKey, ...)` before attempting `ENCRYPTION_KEY_PREVIOUS`, rather than filtering strictly on OpenSSL auth failure; because `decryptWithKey` is deterministic and throws on `previousKey` too, no invalid payload or implementation error is hidden.

### 3.3 Credential Security, SSRF & Isolation (`service.ts`, `controller.ts`, `logger.ts`) — **VERIFIED SAFE**
- **No secret leakage:** `toProviderKeyDto` emits `key_masked` only (`4...4` for `>= 10` chars, `2...2` for `< 10` chars) and omits `key_encrypted` and raw `api_key`.
- **Replacement resets test status:** `updateWithPriority` sets `last_tested_at = null` and `last_test_status = null` whenever `keyEncrypted !== undefined`, while preserving `id` and `priority`.
- **Log redaction:** `apps/api/src/lib/logger.ts` redacts `api_key`, `*.api_key`, `key`, `*.key`, `key_encrypted`, `*.key_encrypted`, and `key_hash`, while keeping `key_masked` and `key_prefix` observable.
- **Cross-user 404 isolation:** All lookups, updates, tests, and deletions filter by `user_id`; missing or cross-user IDs return `404 NOT_FOUND`.
- **Hardcoded endpoints & SSRF safety:** `PROVIDER_TEST_ENDPOINTS` hardcodes `api.openai.com/v1/models`, `generativelanguage.googleapis.com/v1beta/models` (key in `x-goog-api-key` header, not query string), and `api.mistral.ai/v1/models`, uses `redirect: 'manual'` and `AbortSignal.timeout(5_000)`, and maps upstream HTTP errors/timeouts to fixed sanitized messages.

### 3.4 Scope & Regression Integrity — **VERIFIED CLEAN**
- `git status --short` confirms **no** Prisma schema edits, **no** new migrations, **no** Phase 4B modules (`api-keys`, `api-key-auth`), and **no** unintended changes to Phase 3 `auth`/`users` modules.
- `requireAuth` (`apps/api/src/middleware/auth.ts`) continues to reject `cp_...` tokens on `/api/v1/providers` (`401 UNAUTHORIZED`).

---

## 4. Missing Test Coverage (Non-Blocking Observations)

1. **Concurrent `DELETE` + `PATCH`/`POST` test:** `deleteByIdForUser` acquires the same `SELECT ... FOR UPDATE` user row lock as `createWithPriority` and `updateWithPriority` (verified by code inspection), but `provider-keys.integration.test.ts` tests concurrent `POST` + concurrent `PATCH` only and does not include a `Promise.all([DELETE, PATCH/POST])` test.
2. **Real `logger` singleton redaction test:** Test 7 in `provider-keys.integration.test.ts` validates Pino redaction behavior using a local `pino({ redact: ... })` instance rather than importing the exported `logger` singleton from `apps/api/src/lib/logger.ts` (though `logger.ts` was verified directly by inspection).
3. **OpenAI & Mistral test-endpoint URL assertions:** Test 5 in `provider-keys.integration.test.ts` asserts the `fetch` call details for `gemini`; `openai` and `mistral` endpoint URLs (`api.openai.com/v1/models`, `api.mistral.ai/v1/models`) are verified by inspection of `PROVIDER_TEST_ENDPOINTS`.

---

## 5. Defects Discovered

*None.* No security, concurrency, or regression defects were found in Phase 4A.

---

## 6. Final Recommendation

**Verdict: `APPROVED`**

Phase 4A satisfies all priority-concurrency, encryption/rotation, credential-isolation, SSRF-prevention, logging-redaction, and Phase 3 regression requirements. The codebase is ready to proceed to **Phase 4B (CostPiolet Keys & `apiKeyAuth` middleware)** upon owner authorization.
