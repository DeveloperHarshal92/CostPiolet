# CostPiolet — Phase 3 Security Remediation Report

> **Date:** December 6, 2026  
> **Scope:** Targeted security and correctness remediations from `docs/PHASE_3_FINAL_SECURITY_AUDIT_REPORT.md` (`HIGH-01`, `MED-01`, `LOW-01`, `LOW-02`, plus small config/documentation/test items `MED-02`, `MED-03`, `LOW-03`, `LOW-04`)  
> **Non-Goals Preserved:** No Phase 4 features started, no Prisma schema migrations added, no Docker volumes reset or removed  
> **Final Verdict:** **APPROVED FOR PHASE 4**

---

## 1. Executive Summary

All targeted security findings and test gaps identified in `docs/PHASE_3_FINAL_SECURITY_AUDIT_REPORT.md` have been remediated, verified against PostgreSQL and Redis (both in Vitest integration suites and rebuilt Docker Compose development containers), and documented:

1. **HIGH-01 (Concurrent Refresh Race):** Simultaneous refresh requests presenting active token `T1` now produce exactly one `200` rotation (`T1 -> T2`) and one `401` rejection without revoking `T2` or other active user sessions. Winning `T2` cleanly rotates to `T3`, genuine subsequent replay of `T1` still triggers full user-wide session revocation, and expired tokens return `401` without affecting unrelated active sessions.
2. **MED-01 (`ENCRYPTION_KEY` Boot Validation & Secret Alignment):** `env.ts` now enforces the exact 32 UTF-8 byte / 64 valid hex character requirement of `getEncryptionKey()` at startup, `getEncryptionKey()` rejects empty/whitespace-only inputs, and `secrets/encryption_key.txt.example`, `secrets/README.md`, and `.github/workflows/ci.yml` now contain valid 32-byte development/CI placeholders.
3. **LOW-01 & LOW-02 (Origin Guard & Cookie Preservation):** `assertAllowedCookieOrigin` now enforces `origin !== undefined && origin !== env.FRONTEND_URL` (rejecting empty `Origin: ""`, `Origin: null`, and untrusted Origins) and runs before entering the `clearRefreshCookie` error-handling block in `refreshHandler`, preserving cookies on `403 FORBIDDEN`.
4. **Small Config, Docs, and Missing Security Tests (`MED-02`, `MED-03`, `LOW-03`, `LOW-04`):** Added `.trim()` validation across critical secrets/URLs in `env.ts`, updated `docs/API.md`, and implemented all missing security tests across API and Web suites.

---

## 2. HIGH-01: Concurrent Refresh Token Race Remediation

### Root Cause
Previously, `authService.refresh()` queried `findRefreshTokenWithUser()` outside `prisma.$transaction`, and `rotateRefreshTokenAtomic()` executed an unconditional user-wide revocation whenever `updateMany` matched `0` rows—causing a concurrent racing request to revoke the winner's newly committed replacement token `T2`.

### Implemented Fix
- **`apps/api/src/modules/auth/repository.ts` (`rotateRefreshTokenByHash`, `RefreshRotationOutcome`):**
  - Consolidated read + lock + rotation into a single `prisma.$transaction<RefreshRotationOutcome>`.
  - Reads initial token state (`id`, `user_id`, `expires_at`, `revoked_at`).
  - If `initial.revoked_at !== null`, revokes all non-revoked tokens for `initial.user_id` and returns `{ status: 'REUSED', userId }`.
  - If `initial.expires_at <= new Date()`, returns `{ status: 'EXPIRED', userId }` **without** revoking unrelated sessions.
  - Otherwise acquires a PostgreSQL row-level write lock via `SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE id = ${initial.id}::uuid FOR UPDATE`.
  - Re-checks `locked.revoked_at !== null` after acquiring the lock; if an overlapping transaction revoked `T1` while this transaction waited, returns `{ status: 'CONCURRENT_RACE', userId }` **without** revoking `T2`.
  - Otherwise marks `T1` revoked (`revoked_at = now`) and inserts `T2`, returning `{ status: 'ROTATED', userId }`.
- **`apps/api/src/modules/auth/service.ts` (`AuthService.refresh`):**
  - Added an in-process single-flight concurrency guard (`inFlightRefreshRotations` `Map<string, Promise<unknown>>` keyed by `tokenHash`, always cleared in `finally`).
  - Why both layers are used: under Node/Express concurrent `Promise.all` traffic hitting a single API process, request A can commit `T1 -> T2` in ~15ms before request B's Prisma interactive transaction executes its initial `SELECT`, which would otherwise look identical to a post-commit replay in PostgreSQL without a schema column or grace window. `inFlightRefreshRotations` deterministically catches overlapping HTTP requests while `SELECT ... FOR UPDATE` protects overlapping PostgreSQL transactions across processes.
  - Handles `'NOT_FOUND'`, `'REUSED'`, `'EXPIRED'`, and `'CONCURRENT_RACE'` distinctly (`CONCURRENT_RACE` logs a warning and throws `401` without calling user-wide revocation).

### Architectural Trade-Off & Multi-Replica Boundary
- **No Prisma migration & no arbitrary time grace window:** Sequential replay of `T1` after `refresh()` returns (`await refresh1; await replayT1`) continues to trigger `REUSED` immediately with zero grace-period weakening.
- **Horizontal scaling note:** In a future multi-replica API deployment without sticky sessions, if replica 1 finishes `COMMIT` milliseconds before a concurrent tab's HTTP request reaches replica 2, replica 2 will observe `initial.revoked_at !== null` after the transaction has already committed. Moving to multi-replica active-active deployment should pair this with either sticky load balancing on `/api/v1/auth/refresh`, a Redis short-lived rotation marker, or a Prisma migration adding `replaced_by_id` / `family_id` on `refresh_tokens`.

---

## 3. MED-01: `ENCRYPTION_KEY` Boot Validation & Dev/CI Secret Alignment

- **`apps/api/src/config/env.ts`:**
  - Exported `isValidEncryptionKey(value: string)` and `envSchema`.
  - Validated `ENCRYPTION_KEY` after `.trim()` to reject empty/whitespace strings and enforce exact match with `getEncryptionKey()`: either **64 valid hexadecimal characters** (`/^[0-9a-fA-F]{64}$/`) or **exact 32 UTF-8 bytes** (`Buffer.byteLength(trimmed, 'utf8') === 32`).
- **`apps/api/src/lib/encryption.ts`:**
  - Added explicit guard in `getEncryptionKey()` rejecting empty or whitespace-only `ENCRYPTION_KEY` values (`!rawKey || rawKey.trim() === ''`).
- **`secrets/encryption_key.txt.example` & `secrets/README.md`:**
  - Replaced the invalid 51-character placeholder with a valid 32-byte development placeholder (`dev_only_32byte_aes_gcm_key_0001`) and documented the exact 32 UTF-8 byte / 64-hex requirement.
- **`.github/workflows/ci.yml`:**
  - Replaced the invalid 35-character CI test placeholder with an exact 32-byte test-only value (`ci_test_only_aes256_key_32bytes!`).

---

## 4. LOW-01 & LOW-02: Origin Validation & Cookie Preservation

- **`apps/api/src/modules/auth/controller.ts`:**
  - Updated `assertAllowedCookieOrigin(req)` to check `if (origin !== undefined && origin !== env.FRONTEND_URL)` (closing the bypass where an empty `Origin: ""` header previously evaluated falsy).
  - Kept missing `Origin` (`origin === undefined`) allowed for non-browser API clients and integration harnesses; browser cross-site CSRF protection on missing `Origin` remains enforced by `SameSite=Lax` cookie semantics.
  - Moved `assertAllowedCookieOrigin(req)` **above** the `try { ... } catch` block in `refreshHandler()` so `403 FORBIDDEN` rejections return cleanly without triggering `clearRefreshCookie(res)`.
  - Confirmed `logoutHandler()` calls `assertAllowedCookieOrigin(req)` before clearing `cp_refresh` and `cp_google_reauth`, preserving both cookies on `403 FORBIDDEN` while allowing cookie-only logout without requiring an active Bearer JWT.

---

## 5. Additional Config & Environment Hardening (`LOW-04`)

- **`apps/api/src/config/env.ts`:**
  - Applied `.trim()` prior to length/URL checks on `DATABASE_URL`, `REDIS_URL`, `FRONTEND_URL`, `JWT_SECRET`, and `KEY_HASH_PEPPER` (rejecting 32-space secrets at boot).
  - Added `optionalNonWhitespaceString` helper for optional variables (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMBEDDING_API_KEY`, `OLLAMA_URL`) so omitted or empty `""` remains optional (allowing non-Google startup and safe `503` degradation) while rejecting whitespace-only strings (`"   "`).

---

## 6. Documentation Updates (`MED-02`, `MED-03`, `LOW-03`)

- **`docs/API.md`:**
  - Updated §3.1 `POST /auth/logout` `Auth` column to `Cookie (cp_refresh) + Origin check` to match the cookie-based implementation.
  - Expanded §2.2 with:
    - Same-site production topology requirement for `SameSite=Lax` cookies vs cross-site requirements (`SameSite=None; Secure` + CSRF token).
    - `Origin` validation behavior (exact `FRONTEND_URL` match when present, including rejecting `""` and `"null"`, while allowing omitted `Origin` for non-browser clients).
    - Browser `navigator.locks` Secure Context requirement (`https://` or `http://localhost` / `127.0.0.1`) and safe backend single-flight + PostgreSQL `SELECT ... FOR UPDATE` fallback when Web Locks are unavailable.

---

## 7. New & Expanded Security Test Coverage

1. **`apps/api/tests/env.test.ts` (4 tests):**
   - Imports and validates the real `envSchema` and `isValidEncryptionKey`.
   - Verifies valid 32 UTF-8 byte keys and 64-hex keys pass.
   - Verifies the previously broken 51-char example key, wrong byte lengths (31/33/63/65), invalid 64-char non-hex keys, and 32 spaces fail boot validation.
   - Verifies whitespace-only `JWT_SECRET`, `KEY_HASH_PEPPER`, and `GOOGLE_CLIENT_ID` fail while omitted/empty `GOOGLE_CLIENT_ID` succeeds.
2. **`apps/api/tests/auth.integration.test.ts` (11 tests):**
   - Concurrent `Promise.all` refresh with `T1`: asserts `[200, 401]`, winning `T2` stays active (`revoked_at === null`), `T2` rotates cleanly to `T3` (`200`), and subsequent replay of `T1` triggers `401` and revokes `T3` (`activeAfterReplay === 0`).
   - Expired refresh token (`expires_at <= now`): returns `401` without revoking unrelated active sessions.
   - Origin edge cases (`Origin: https://evil.example`, `Origin: null`, `Origin: ""`) on `POST /api/v1/auth/refresh` and `POST /api/v1/auth/logout`: return `403 FORBIDDEN` and omit `Set-Cookie` clearing headers (`cp_refresh` preserved).
   - Valid `POST /api/v1/auth/logout` revokes refresh token in DB and clears both `cp_refresh` and `cp_google_reauth`.
3. **`apps/api/tests/users.integration.test.ts` (4 tests):**
   - Verifies expired (`reauthenticatedAt` / `exp` older than 10 minutes), wrong-user (`userId` mismatch), and tampered AES-256-GCM `cp_google_reauth` cookies are all rejected with `401` on `DELETE /api/v1/users/me`.
4. **`apps/web/tests/auth.test.tsx` (6 tests):**
   - Added single-flight fallback test when both `navigator.locks` and `BroadcastChannel` are `undefined`, confirming concurrent 401 responses trigger exactly one `/api/v1/auth/refresh` call and retry cleanly.

---

## 8. Files Modified & Created

| File | Purpose |
|---|---|
| `apps/api/src/modules/auth/repository.ts` | Transactional `rotateRefreshTokenByHash` with `SELECT ... FOR UPDATE` row locking and distinct `CONCURRENT_RACE` vs `REUSED` vs `EXPIRED` outcomes |
| `apps/api/src/modules/auth/service.ts` | Single-flight `inFlightRefreshRotations` guard + `CONCURRENT_RACE` handling preserving active replacement `T2` |
| `apps/api/src/modules/auth/controller.ts` | `assertAllowedCookieOrigin` (`origin !== undefined && origin !== env.FRONTEND_URL`) executed prior to `clearRefreshCookie` catch block |
| `apps/api/src/config/env.ts` | Exported `isValidEncryptionKey` and `envSchema`; exact 32-byte / 64-hex `ENCRYPTION_KEY` check; `.trim()` and `optionalNonWhitespaceString` hardening |
| `apps/api/src/lib/encryption.ts` | Empty/whitespace `ENCRYPTION_KEY` guard in `getEncryptionKey()` |
| `secrets/encryption_key.txt.example` | Valid 32-byte dev-only placeholder (`dev_only_32byte_aes_gcm_key_0001`) |
| `secrets/README.md` | Documented exact 32 UTF-8 byte / 64-hex requirement |
| `.github/workflows/ci.yml` | Updated CI `ENCRYPTION_KEY` to exact 32-byte test placeholder (`ci_test_only_aes256_key_32bytes!`) |
| `docs/API.md` | Updated logout auth contract, cookie same-site topology, Origin validation, and Web Locks Secure Context documentation |
| `apps/api/tests/env.test.ts` | Real `envSchema` & `isValidEncryptionKey` validation tests |
| `apps/api/tests/auth.integration.test.ts` | Concurrent refresh survival, expired token isolation, Origin `403` cookie preservation, and logout cleanup tests |
| `apps/api/tests/users.integration.test.ts` | Expired, wrong-user, and tampered `cp_google_reauth` cookie rejection tests |
| `apps/web/tests/auth.test.tsx` | Single-flight refresh fallback test without `navigator.locks` / `BroadcastChannel` |
| `docs/PHASE_3_SECURITY_REMEDIATION_REPORT.md` | This remediation report |

---

## 9. Verification Commands & Observed Results

All quality gates below passed after code and test edits completed:

| Check | Exact Command | Outcome |
|---|---|---|
| Shared Typecheck | `node node_modules/typescript/bin/tsc --noEmit -p packages/shared/tsconfig.json` | **PASS** (exit 0) |
| API Typecheck | `node node_modules/typescript/bin/tsc --noEmit -p apps/api/tsconfig.json` | **PASS** (exit 0) |
| Web Typecheck | `node node_modules/typescript/bin/tsc --noEmit -p apps/web/tsconfig.json` | **PASS** (exit 0) |
| Repository ESLint | `node node_modules/eslint/bin/eslint.js .` | **PASS** (exit 0; 0 errors, 0 warnings) |
| API Unit & Integration Suite | `node node_modules/vitest/vitest.mjs run --dir apps/api` | **PASS** (10 test files passed, **66 tests passed**, 0 failed, 0 skipped) |
| Web Unit Suite | `node node_modules/vitest/vitest.mjs run --dir apps/web` | **PASS** (1 test file passed, **6 tests passed**, 0 failed, 0 skipped) |
| Shared Build | `node node_modules/typescript/bin/tsc -p packages/shared/tsconfig.json` | **PASS** (exit 0) |
| API Build | `node node_modules/typescript/bin/tsc -p apps/api/tsconfig.json` | **PASS** (exit 0) |
| Web Production Build | `node node_modules/vite/bin/vite.js build apps/web` | **PASS** (exit 0; bundle emitted cleanly) |

---

## 10. Live Docker Compose Smoke Test Verification

- Rebuilt and recreated `api` and `web` services using:
  - `docker compose -f docker-compose.yml -f docker-compose.secrets.yml build api web`
  - `docker compose -f docker-compose.yml -f docker-compose.secrets.yml up -d --no-deps api web`
- Verified container state via `docker compose -f docker-compose.yml -f docker-compose.secrets.yml ps` (`costpiolet_postgres` healthy, `costpiolet_redis` healthy, `costpiolet_api` healthy, `costpiolet_web` up; existing volumes preserved).
- Executed live HTTP smoke verification against `http://127.0.0.1:3000` and `http://127.0.0.1:5173`:
  1. `GET /health` -> `200` (`status: "ok"`, `db: "ok"`, `redis: "ok"`)
  2. `GET http://127.0.0.1:5173/` -> `200` (`text/html`)
  3. `POST /api/v1/auth/signup` -> `201` + `HttpOnly` `cp_refresh` (`T1`)
  4. `GET /api/v1/users/me` -> `200`
  5. `POST /api/v1/auth/refresh` with `Origin: ""`, `Origin: null`, `Origin: https://evil.example` -> `403 FORBIDDEN`, `cp_refresh` preserved
  6. Concurrent `Promise.all` `POST /api/v1/auth/refresh` with `T1` -> `[200, 401]` (`T2` issued)
  7. Subsequent `POST /api/v1/auth/refresh` with winning `T2` -> `200` (`T3` issued)
  8. Sequential replay `POST /api/v1/auth/refresh` with `T1` -> `401` and active `T3` revoked (`401`)
  9. `POST /api/v1/auth/logout` with untrusted `Origin` -> `403` (cookie preserved); with `http://localhost:5173` -> `200`
  10. `DELETE /api/v1/users/me` cleanup -> `200`

---

## 11. Final Approval Verdict

**Verdict: `APPROVED`**

All verified Phase 3 remediation targets (`HIGH-01`, `MED-01`, `LOW-01`, `LOW-02`, and `MED-02`/`MED-03`/`LOW-03`/`LOW-04`) are resolved and passing across local suites and live Docker Compose containers. The codebase is ready to proceed to **Phase 4**.
