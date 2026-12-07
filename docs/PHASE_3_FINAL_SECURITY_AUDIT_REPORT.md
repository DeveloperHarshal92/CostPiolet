# CostPiolet — Phase 3: Final Security & Correctness Audit Report

> **Date:** December 6, 2026  
> **Audit Type:** Strictly Read-Only Post-Implementation Security & Correctness Audit  
> **Scope:** Phase 3 Authentication System (`auth`, `users`, middleware, shared schemas, frontend auth client, secrets/logging, Prisma schema)  
> **Recommendation:** **NOT APPROVED** *(Pending 3 targeted, low-effort fixes prior to Phase 4)*

---

## 1. Executive Summary

A comprehensive, read-only security and correctness audit was performed on the implemented Phase 3 Authentication System across backend, frontend, shared contracts, Prisma database constraints, and secret/logging infrastructure.

Overall, the core cryptographic primitives (`bcrypt` cost 12 with 72-byte UTF-8 enforcement, `HS256` JWT pinning, AES-256-GCM encrypted OAuth/reauth state cookies, PKCE `S256`, `HttpOnly` + `SameSite=Lax` cookie attributes, and transactional `ON DELETE RESTRICT` account deletion) are solidly implemented. All 33 targeted backend Phase 3 tests and 5 frontend auth tests passed when executed.

However, **one HIGH severity correctness/security issue** and **three MEDIUM severity configuration/deployment issues** were identified by source-level inspection:
1. **[HIGH]** Under concurrent refresh requests carrying the same refresh token (e.g., multi-tab refresh when `navigator.locks` is unavailable, or direct concurrent API calls), the losing transaction in `rotateRefreshTokenAtomic()` revokes **all active tokens for `user_id` — including the brand-new replacement token just committed by the winning transaction**.
2. **[MEDIUM]** `secrets/encryption_key.txt.example` is 51 characters long, which passes `env.ts` (`min(32)`) at boot but throws a runtime error inside `getEncryptionKey()` (which requires exactly 32 UTF-8 bytes or 64 hex characters), breaking Google OAuth and reauth if developers follow `secrets/README.md` verbatim.
3. **[MEDIUM]** Cross-tab `navigator.locks` coordination silently falls back to uncoordinated requests in non-Secure-Context HTTP origins, exposing that exact concurrent refresh revocation bug.
4. **[MEDIUM]** `SameSite=Lax` cookies assume same-site frontend/API topology in production.

Fixing the top items takes small, localized patches before proceeding to Phase 4.

---

## 2. Audit Scope and Files Inspected

All findings below are grounded directly in line-level inspection of:
- **Backend Auth & Users:**
  - `apps/api/src/modules/auth/controller.ts` (L1–159)
  - `apps/api/src/modules/auth/service.ts` (L1–366)
  - `apps/api/src/modules/auth/repository.ts` (L1–142)
  - `apps/api/src/modules/auth/index.ts` (L1–45)
  - `apps/api/src/modules/users/controller.ts` (L1–90)
  - `apps/api/src/modules/users/service.ts` (L1–114)
  - `apps/api/src/modules/users/repository.ts` (L1–62)
  - `apps/api/src/modules/users/index.ts` (L1–41)
- **Libraries, Middleware & Config:**
  - `apps/api/src/lib/cookies.ts` (L1–101)
  - `apps/api/src/lib/jwt.ts` (L1–65)
  - `apps/api/src/lib/password.ts` (L1–35)
  - `apps/api/src/lib/encryption.ts` (L1–67)
  - `apps/api/src/lib/hashing.ts` (L1–22)
  - `apps/api/src/lib/logger.ts` (L1–42)
  - `apps/api/src/middleware/auth.ts` (L1–46)
  - `apps/api/src/middleware/rate-limit.ts` (L1–122)
  - `apps/api/src/middleware/error-handler.ts` (L1–42)
  - `apps/api/src/config/env.ts` (L1–85)
  - `apps/api/src/app.ts` (L1–42)
- **Database, Secrets & Frontend:**
  - `apps/api/prisma/schema.prisma` (L1–131)
  - `apps/api/prisma/migrations/20261104000000_init/migration.sql` (L1–162)
  - `apps/api/prisma/seed.ts` (L1–127)
  - `secrets/encryption_key.txt.example`, `docker-compose.yml`, `docker-compose.secrets.yml`
  - `apps/web/src/lib/api-client.ts` (L1–212), `apps/web/src/hooks/use-auth.ts`, `apps/web/src/stores/auth-store.ts`, `apps/web/vite.config.ts`
- **Tests:**
  - `apps/api/tests/auth.integration.test.ts`
  - `apps/api/tests/users.integration.test.ts`
  - `apps/api/tests/middleware.test.ts`, `jwt.test.ts`, `password.test.ts`, `cookies.test.ts`, `auth-schemas.test.ts`
  - `apps/web/tests/auth.test.tsx`

---

## 3. Categorized Security & Correctness Findings

### CRITICAL
*None identified.*

---

### HIGH

#### [HIGH-01] Concurrent Refresh Race Destroys the Winning Request's Newly Issued Refresh Token
- **Audit Area:** Refresh Token Concurrency & Reuse Detection (Area 2)
- **Evidence:**
  - `apps/api/src/modules/auth/service.ts` L187–224
  - `apps/api/src/modules/auth/repository.ts` L82–121 (specifically L99–109)
  - `apps/api/tests/auth.integration.test.ts` L153–167
- **Verified Behavior:**
  1. `authService.refresh()` queries `findRefreshTokenWithUser(tokenHash)` *outside* the rotation transaction (`service.ts:187`).
  2. When two concurrent requests arrive with the same active token `T1` (before `T1` is marked revoked), both pass `existingToken.revoked_at !== null` (`service.ts:193`) and both invoke `rotateRefreshTokenAtomic()`.
  3. Transaction A runs `tx.refreshToken.updateMany({ where: { id: T1.id, revoked_at: null, ... }, data: { revoked_at: now } })` (`count === 1`), inserts replacement token **`T2`**, and commits, returning `200` + `Set-Cookie: cp_refresh=T2`.
  4. Transaction B then executes `updateMany` for `T1.id`, receives `updated.count === 0` (`repository.ts:99`), and executes:
     ```ts
     await tx.refreshToken.updateMany({
       where: { user_id: input.userId, revoked_at: null },
       data: { revoked_at: now },
     });
     ```
  5. Because `T2` is already committed with `user_id = input.userId` and `revoked_at = null`, **Transaction B immediately revokes `T2` (and every other active session for the user)**.
  6. Note that `auth.integration.test.ts:153-167` only asserts `expect(statuses).toEqual([200, 401])` and **does not verify** whether the `200` winner's cookie still works afterward.
- **Impact:** Any concurrent refresh (non-Secure-Context browser without `navigator.locks`, slow `BroadcastChannel` delivery, or parallel API clients) causes the legitimate user's freshly issued session to be silently invalidated, logging out all devices.
- **Recommended Fix:** Distinguish *true replay of a revoked token* from a *tight concurrent race*: e.g., track `replaced_by_id` / a short grace window (or acquire a `SELECT ... FOR UPDATE` row lock on the `refresh_tokens` row inside the transaction and check if `revoked_at` was set > N seconds ago vs concurrent millisecond window, or accept a 1-time concurrent 401 without revoking the winner `T2` until a genuine subsequent replay arrives). Add an integration test asserting that the `200` winner's `cp_refresh` cookie remains usable after a `[200, 401]` race (or handles grace cleanly).

---

### MEDIUM

#### [MED-01] `ENCRYPTION_KEY` Boot Validation Allows Invalid Key Lengths; `.example` Secret File Is 51 Bytes
- **Audit Area:** Secrets & Logging (Area 5)
- **Evidence:**
  - `apps/api/src/config/env.ts` L60 (`ENCRYPTION_KEY: z.string().min(32, ...)`)
  - `apps/api/src/lib/encryption.ts` L9–27 (`buf.length === 32` or 64 hex chars)
  - `secrets/encryption_key.txt.example` L1 (51 characters: `dev_encryption_key_32_bytes_long_secret_for_aes_gcm`)
  - `.github/workflows/ci.yml` L33 (35 characters: `test_encryption_key_32_bytes_long!`)
- **Verified Behavior:**
  - `envSchema` accepts any string >= 32 chars at startup, whereas `getEncryptionKey()` rejects anything that is not **exactly 32 UTF-8 bytes** or **64 hex characters**.
  - On disk, local `secrets/encryption_key.txt` was verified to be 64 characters (which is why Docker smoke tests passed), whereas `secrets/encryption_key.txt.example` is **51 characters**. If a new developer copies `secrets/encryption_key.txt.example` per `secrets/README.md`, `GET /api/v1/auth/google`, `GET /api/v1/auth/google/callback`, and `DELETE /api/v1/users/me` (Google users) will fail at runtime with `ENCRYPTION_KEY must be exactly 32 bytes (got 51 bytes...)`.
- **Recommended Fix:** Update `secrets/encryption_key.txt.example` (and `.github/workflows/ci.yml`) to an exact 64-hex or 32-byte placeholder, and validate that exact 32-byte / 64-hex format in `env.ts` so invalid encryption keys fail fast at boot.

#### [MED-02] Cross-Tab `navigator.locks` Silently Bypasses in Non-Secure HTTP Contexts
- **Audit Area:** Refresh Token Concurrency (Area 2)
- **Evidence:**
  - `apps/web/src/lib/api-client.ts` L101–108 (`if (typeof navigator !== 'undefined' && navigator.locks?.request)`)
- **Verified Behavior:**
  - In browsers, `navigator.locks` is only exposed in Secure Contexts (`https://` or `http://localhost` / `127.0.0.1`). If accessed over plain HTTP on a LAN hostname/IP during local testing, `runWithCrossTabLock` executes `task()` directly without locking, exposing multi-tab concurrent refresh calls to `[HIGH-01]`.
  - Additionally, in `api-client.ts:125-131`, even when `navigator.locks` is available, if Tab 2 enters the lock in the microsecond before Tab 2 processes `BroadcastChannel.onmessage`, Tab 2 executes `performNetworkRefresh()`. Because Tab 1's `fetch` already committed `Set-Cookie: T2` to the shared browser cookie jar before releasing the lock, Tab 2 sends `T2` (not `T1`) and performs an extra (harmless) `T2 -> T3` rotation rather than failing.
- **Recommended Fix:** Resolving `[HIGH-01]` on the backend makes `navigator.locks` fallback safe; additionally document HTTPS / `localhost` requirement for full Web Locks coordination.

#### [MED-03] `SameSite=Lax` Cookies Assume Same-Site Frontend/API Origin Topology in Production
- **Audit Area:** Google Reauthentication Cookie & Refresh Cookie (Areas 1 & 3)
- **Evidence:**
  - `apps/api/src/lib/cookies.ts` L52–56 (`sameSite: 'lax'`)
  - `apps/api/src/app.ts` L20–25 (`cors({ origin: env.FRONTEND_URL, credentials: true })`)
- **Verified Behavior:**
  - Works in local dev (`localhost:5173` <-> `localhost:3000`, same site) and in Phase 10 single-domain Nginx reverse proxy (`ARCHITECTURE.md` §16.3 / `IMPLEMENTATION_PLAN.md` §10).
  - If deployed with frontend and API on *different* registrable domains (e.g., `cloudfront.net` vs `ec2.amazonaws.com`), browsers will withhold `cp_refresh` and `cp_google_reauth` on `POST /refresh`, `POST /logout`, and `DELETE /users/me` (`fetch` with `credentials: 'include'`) due to `SameSite=Lax`.
- **Recommended Fix:** Ensure Phase 10 Nginx/deployment serves Web and API under the same site (or document that cross-site deployment would require `SameSite=None; Secure` + CSRF token header).

---

### LOW

#### [LOW-01] `refreshHandler` Clears `cp_refresh` Cookie When Rejecting Untrusted `Origin` (`403 FORBIDDEN`)
- **Audit Area:** CSRF & Origin Validation (Area 3)
- **Evidence:** `apps/api/src/modules/auth/controller.ts` L64–82 (`assertAllowedCookieOrigin(req)` inside `try`, `clearRefreshCookie(res)` inside `catch`).
- **Verified Behavior:** An untrusted `Origin` triggers `403 FORBIDDEN` in `try`, which falls into `catch` and emits `Set-Cookie: cp_refresh=; ...` to clear the user's cookie. While `SameSite=Lax` prevents cross-site requests from attaching cookies, an untrusted same-site subdomain could clear the cookie via a `POST`.
- **Recommended Fix:** Check `assertAllowedCookieOrigin(req)` before entering the `clearRefreshCookie(res)` catch block (or skip clearing cookie on `403 FORBIDDEN`).

#### [LOW-02] `assertAllowedCookieOrigin` Ignores Empty `Origin: ""` and Lacks `Referer` Fallback
- **Audit Area:** CSRF & Origin Validation (Area 3)
- **Evidence:** `apps/api/src/modules/auth/controller.ts` L19–24 (`if (origin && origin !== env.FRONTEND_URL)`).
- **Verified Behavior:**
  - `Origin: null` is properly rejected (`"null"` is truthy and `!== env.FRONTEND_URL`).
  - However, `Origin: ""` (empty header) evaluates falsy in `if (origin && ...)`, bypassing validation.
  - Missing `Origin` is intentionally permitted so non-browser clients/tests work, relying on `SameSite=Lax` for cross-site browser protection; adding `if (origin !== undefined && origin !== env.FRONTEND_URL)` closes the empty-string header gap, and optional `Referer` origin verification when `Origin` is absent in browser `sec-fetch-site` contexts would harden legacy proxies.

#### [LOW-03] `POST /api/v1/auth/logout` Auth Contract Discrepancy (`API.md` §3.1)
- **Audit Area:** CSRF & Logout (Area 3)
- **Evidence:** `docs/API.md` §3.1 (`POST /auth/logout` lists `Auth: JWT`) vs `apps/api/src/modules/auth/index.ts` L34 (no `requireAuth` middleware; revokes by `cp_refresh` cookie).
- **Verified Behavior:** Cookie-based logout intentionally avoids blocking users whose 15m JWT already expired, and enforces `assertAllowedCookieOrigin(req)` + `SameSite=Lax`. `docs/API.md` §3.1 should be updated (or documented) to match `Cookie / Optional JWT` auth.

#### [LOW-04] Missing `.trim()` Check on `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and `JWT_SECRET` in `env.ts`
- **Audit Area:** Secrets & Logging (Area 5)
- **Evidence:** `apps/api/src/config/env.ts` L57, L62–63; `apps/api/src/modules/auth/service.ts` L105.
- **Verified Behavior:** `jwt.ts:13` properly validates `secret.trim().length < 32` at runtime, whereas `env.ts:57` allows 32 spaces at boot, and `service.ts:105` checks `!env.GOOGLE_CLIENT_ID` without `.trim()`.

---

### INFORMATIONAL

1. **Google Reauthentication Cookie (`cp_google_reauth`) Lifecycle (Area 1 — Verified):**
   - Created in `auth/service.ts:349-355` as AES-256-GCM encrypted JSON `{ userId, reauthenticatedAt, exp }` (10-minute TTL).
   - Set in `auth/controller.ts:143` via `cookies.ts:88-94` with `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/users`, `Max-Age=600000`, `Secure` in production.
   - Sent automatically on `DELETE /api/v1/users/me` (`Path=/api/v1/users` prefix match; `apiFetch` sets `credentials: 'include'`).
   - Verified strictly against `userId`, `exp <= now`, and `now - reauthenticatedAt <= 10m` in `users/service.ts:90-107`.
   - Cleared on both `logoutHandler` (`auth/controller.ts:93`) and `deleteMeHandler` (`users/controller.ts:81`).
   - *Tradeoff noted:* Stateless encrypted cookie cannot be server-side blocklisted prior to 10-minute expiry if stolen *together with* an active Bearer JWT before logout, though `DELETE /users/me` destroys the user row on first use anyway.

2. **Account Deletion Transactional Integrity (Area 4 — Verified Clean):**
   - Inspected all FKs in `migration.sql` L152–162: `refresh_tokens`, `provider_keys`, `api_keys` (`ON DELETE CASCADE`), `usage_logs.user_id` (`CASCADE`), `usage_logs.api_key_id` (`RESTRICT`), `cache_entries.api_key_id` (`RESTRICT`).
   - `usersRepository.deleteAccountCascadeTransactional()` (`users/repository.ts:39-61`) deletes `cache_entries` (by `api_key_id IN userApiKeyIds`), then `usage_logs` (by `user_id`), then `users` (cascading `api_keys`, `provider_keys`, `refresh_tokens`) inside a single `prisma.$transaction`. Zero orphan-record risk; concurrent Gateway inserts roll back cleanly under `RESTRICT`.

3. **Logging & Error Hygiene (Area 5 — Verified):**
   - `logger.ts:6-30` redacts `authorization`, `cookie`, `set-cookie`, `password*`, `*_hash`, `key_encrypted`, `access_token`, `refresh_token`, `id_token`, `client_secret`, and `prompt_text`. Note Pino wildcard `*` covers single nesting level only; `error-handler.ts:28-33` does not log `req.body` and hides stack traces in HTTP 500 responses.
   - `seed.ts:18-27` aborts in `NODE_ENV=production` and hashes dev demo password with `bcrypt` cost 12.

---

## 4. Tests Actually Executed and Results

Executed in read-only audit mode against the current repository state:

| Suite | Exact Command | Outcome | Observed Counts |
|---|---|---|---|
| **Backend Phase 3 Unit & Integration** | `node node_modules/vitest/vitest.mjs run apps/api/tests/auth.integration.test.ts apps/api/tests/users.integration.test.ts apps/api/tests/middleware.test.ts apps/api/tests/jwt.test.ts apps/api/tests/password.test.ts apps/api/tests/cookies.test.ts apps/api/tests/auth-schemas.test.ts` | **PASS** | **7 test files passed, 33 tests passed, 0 failed, 0 skipped** (7.98s) |
| **Frontend Auth Unit** | `node node_modules/vitest/vitest.mjs run --dir apps/web` | **PASS** | **1 test file passed, 5 tests passed, 0 failed, 0 skipped** (1.88s) |

*(Note: `cookies.test.ts` covers parsing; cookie attribute verification is in `auth.integration.test.ts`. Local `secrets/encryption_key.txt` length verified read-only as 64 chars vs `.example` 51 chars.)*

---

## 5. Missing Test Coverage Identified

The following security/edge-case scenarios have **no automated tests** yet (and therefore remain unverified by CI):
1. **Winner Cookie Survival After Concurrent Refresh (`[HIGH-01]`):** `auth.integration.test.ts:153-167` tests that concurrent `Promise.all` refreshes return `[200, 401]`, but does **not** test calling `POST /api/v1/auth/refresh` again with the winning `200` cookie (which currently fails due to `[HIGH-01]`).
2. **Expired, Wrong-User, and Tampered `cp_google_reauth` Cookie:** `users.integration.test.ts:192-233` tests missing and valid `cp_google_reauth` cookies, but does not test expired (>10m), mismatched `userId`, or tampered ciphertext cookies, nor that `POST /auth/logout` clears `cp_google_reauth`.
3. **Origin Header Edge Cases on `/refresh` & `/logout`:** No tests verify `Origin: null`, `Origin: ""` (empty string), untrusted `Origin` on `POST /api/v1/auth/logout`, or preserving `cp_refresh` when `403 FORBIDDEN` rejects an untrusted `Origin` (`[LOW-01]`).
4. **Refresh Token Expiration (`expires_at <= now`):** No integration test verifies expired `refresh_tokens` DB rows return `401` without triggering user-wide session revocation.
5. **Lost Refresh Response Retry & Unavailable Browser APIs:** No automated test verifies `api-client.ts` fallback when `navigator.locks` and `BroadcastChannel` are both `undefined` in a multi-caller scenario, or malformed `ENCRYPTION_KEY` length failure at boot (`[MED-01]`).

---

## 6. Required Fixes Before Phase 4

1. **[HIGH-01]** Fix `rotateRefreshTokenAtomic` (`apps/api/src/modules/auth/repository.ts`) so legitimate concurrent refresh requests do not revoke the winning transaction's newly issued `T2` token (e.g., use `SELECT ... FOR UPDATE` inside `$transaction` with `replaced_by_id` / short race grace or check `revoked_at` age, and add a test proving the winning token survives).
2. **[MED-01]** Fix `secrets/encryption_key.txt.example` (and `.github/workflows/ci.yml`) to a valid 64-hex / 32-byte key format, and enforce exact 32-byte / 64-hex `ENCRYPTION_KEY` validation in `apps/api/src/config/env.ts` at startup.
3. **[LOW-01 / LOW-02]** In `apps/api/src/modules/auth/controller.ts`, enforce `assertAllowedCookieOrigin(req)` outside the `clearRefreshCookie(res)` catch block and check `origin !== undefined && origin !== env.FRONTEND_URL`, with integration tests for `/logout`, `Origin: null`, and `Origin: ""`.

---

## 7. Final Recommendation

**Verdict: `NOT APPROVED`**

Phase 3 has strong cryptographic foundations, clean modular boundaries, and solid baseline coverage, but should address **`[HIGH-01]`** (concurrent refresh revoking the winner's new token), **`[MED-01]`** (51-char `encryption_key.txt.example` + boot validation), and **`[LOW-01]/[LOW-02]`** (Origin guard & cookie clearing on 403), along with the missing security tests in Section 5, before authorization of Phase 4.
